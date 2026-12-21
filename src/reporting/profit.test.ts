import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { closeDb, withAdmin, withStore, withUser } from "../db"
import { reconcile, saveOrders } from "../ebay/data"
import { access } from "../lib/server"
import { read } from "../lib/read"
import { breakEven, hundredths, trendSeries } from "../components/profit"
import { getDashboard } from "./dashboard"
import { saveOrderExpenses } from "./profit"
import { exportCsv } from "./export"

const ids = { agencyId: "agency", clientId: "shop", storeId: "uk" }
const ctx = { ...ids, staff: true }
const scope = { ...ids, start: "2026-06-01", end: "2026-06-01" }
const entry = { ...ids, orderId: "order", shipping: 200, packaging: 50, advertising: 47, version: 0 }
const store = { agency_id: ids.agencyId, client_id: ids.clientId, store_id: ids.storeId }
const save = (form: unknown, user = "operator") => withUser(user, (tx) => saveOrderExpenses(tx, ctx, form))

before(async () => {
  delete process.env.DATABASE_URL
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  await withAdmin(async (tx) => {
    await tx.query(`insert into "user" (id,name,email) select x,x,x||'@example.org'
      from unnest(array['admin','operator','owner','viewer','other']) as x`)
    await tx.query("insert into agencies(id,name) values ('agency','Local')")
    await tx.query(
      "insert into clients(agency_id,id,name) values ('agency','shop','Shop'),('agency','other','Other')",
    )
    await tx.query(`insert into memberships(agency_id,client_id,user_id,role) values
      ('agency',null,'admin','admin'),('agency','shop','operator','operator'),
      ('agency','shop','owner','owner'),('agency','shop','viewer','viewer'),
      ('agency','other','other','operator')`)
    await tx.query(
      "insert into stores(agency_id,client_id,id,name,status,last_synced_at) values ('agency','shop','uk','UK','connected',now())",
    )
    await tx.query(`insert into orders(agency_id,client_id,store_id,id,order_ref,ordered_at,status,total,refund,fee,cost,reconciled_at)
      select 'agency','shop','uk',ref,ref,'2026-06-01',state,1001,130,75,500,now()
      from (values ('order','shipped'),('void','cancelled'),('late','unpaid')) as o(ref,state)`)
    await tx.query(`insert into order_items(agency_id,client_id,store_id,order_id,sku,title,quantity,amount) values
      ('agency','shop','uk','order','A','First',1,300),('agency','shop','uk','order','B','Second',2,600)`)
    await tx.query(`insert into costs(agency_id,client_id,store_id,sku,unit_cost) values
      ('agency','shop','uk','A',150),('agency','shop','uk','B',175)`)
    await tx.query(`insert into finance_transactions(agency_id,client_id,store_id,transaction_id,order_ref,kind,amount,fee,occurred_at)
      values ('agency','shop','uk','sale','order','SALE',1001,75,now()),
             ('agency','shop','uk','refund','order','REFUND',-130,0,now())`)
  })
})
after(closeDb)

async function orders(profit: string) {
  return withUser("owner", async (tx) => {
    const actor = await access(
      tx,
      { id: "owner", name: "owner", email: "owner@example.org" },
      ids.agencyId,
      ids.clientId,
      ids.storeId,
    )
    return (await read("orders", new URLSearchParams({ ...scope, profit }), tx, actor)).json()
  })
}

test("daily margin uses daily sales, rescales across zero and keeps undefined margins unavailable", () => {
  const daily = [
    { sales: 10000, profit: 2500 },
    { sales: 100, profit: -75 },
    { sales: 0, profit: 0 },
    { sales: 100, profit: null },
  ]
  const pounds = trendSeries(daily, "profit")
  assert.equal(pounds.format(pounds.points[0]), "£25.00")
  assert.equal(pounds.span, 2575)
  const margin = trendSeries(daily, "margin")
  assert.deepEqual(margin.points, [25, -75, null, null])
  assert.equal(margin.format(margin.points[1]), "-75.0%")
  assert.equal(margin.format(margin.points[2]), "N/A")
  assert.equal(margin.format(margin.points[3]), "N/A")
  assert.equal(margin.baseline, 25)
  assert.equal(margin.span, 100)
  assert.equal(trendSeries(daily.slice(2), "margin").empty, true)
  assert.equal(trendSeries([{ sales: 1, profit: 0 }], "margin").baseline, 50)
})

test("decimal input and break-even price retain penny precision and reject invalid amounts", () => {
  assert.equal(hundredths("10.01"), 1001)
  assert.equal(hundredths("0"), 0)
  assert.equal(hundredths("21474836.47"), 2147483647)
  for (const v of ["", "-1", "21474836.48", "1.001", "1e4", "1,2"]) assert.equal(hundredths(v), null)
  assert.equal(breakEven([800, 100, 30], 1000), 1034)
  assert.equal(breakEven([875], 1250), 1000)
  assert.equal(breakEven([0], 0), 0)
  assert.equal(breakEven([1], 10000), null)
  assert.equal(breakEven([-1], 100), null)
})

test("staff expenses balance across order, product, store, trend and exports, and survive a re-import", async () => {
  const original = await withUser("owner", (tx) => getDashboard(tx, scope))
  assert.equal(original.totals.profit, 296)
  assert.equal(original.totals.expensesRecorded, 0)
  assert.equal((await orders("unrecorded")).orders[0].shipping, null)
  await save({ ...entry, shipping: 0, packaging: 0, advertising: 0 })
  assert.equal((await orders("unrecorded")).total, 0)
  const confirmed = (await orders("all")).orders[0]
  assert.equal(confirmed.version, 1)
  assert.equal(confirmed.shipping, 0)
  assert.equal(confirmed.profit, 296)
  await assert.rejects(save(entry), /order changed/)
  await save({ ...entry, version: 1 }, "admin")
  await assert.rejects(save({ ...entry, version: 1, shipping: 5 }), /order changed/)
  const loss = await orders("loss")
  assert.equal(loss.total, 1)
  assert.equal(loss.orders[0].version, 2)
  assert.equal(loss.orders[0].profit, -1)
  const report = await withUser("owner", (tx) => getDashboard(tx, scope))
  for (const row of [report.totals, report.perClient[0], report.perStore[0], report.daily[0]]) {
    assert.equal(row.profit, -1)
    assert.equal(row.orders, 1)
  }
  assert.equal(report.totals.expensesRecorded, 1)
  assert.equal(report.totals.advertising, 47)
  assert.equal(
    report.products.reduce((n, p) => n + p.allocatedSales, 0),
    1001,
  )
  assert.deepEqual(
    report.products.map((p) => [p.sku, p.profit]),
    [
      ["B", -17],
      ["A", 16],
    ],
  )
  const csv = await withUser("owner", (tx) => exportCsv(tx, scope, "orders"))
  assert.match(csv, /-0\.01,.*?,2,0\.5,0\.47/)
  const log = await withAdmin((tx) =>
    tx.query("select actor_id,operation from audit_log where entity='order_expenses' order by id"),
  )
  assert.deepEqual(log.rows, [
    { actor_id: "operator", operation: "INSERT" },
    { actor_id: "admin", operation: "UPDATE" },
  ])
  for (const user of ["viewer", "other"]) {
    assert.equal((await withUser(user, (tx) => tx.query("select * from order_expenses"))).rowCount, 0)
  }
  assert.equal(
    (await withUser("owner", (tx) => tx.query("update order_expenses set shipping=0"))).rowCount,
    0,
  )
  await assert.rejects(
    withStore("agency", "shop", "uk", (tx) => tx.query("update order_expenses set shipping=0")),
    /permission denied/,
  )
  await withStore("agency", "shop", "uk", (tx) =>
    saveOrders(tx, store, [
      {
        order_ref: "order",
        ordered_at: "2026-06-01T00:00:00Z",
        status: "shipped",
        total: 1001,
        refund: 130,
        import_hash: "changed",
        needs_attention: false,
        items: [
          { sku: "A", title: "First", quantity: 1, amount: 300 },
          { sku: "B", title: "Second", quantity: 2, amount: 600 },
        ],
      },
    ]),
  )
  assert.equal((await orders("pending")).orders[0].profit, null)
  const pending = await withUser("admin", (tx) => getDashboard(tx, scope))
  assert.equal(pending.totals.profit, null)
  assert.ok(pending.products.every((p) => p.profit === null))
  await withStore("agency", "shop", "uk", (tx) => reconcile(tx, store))
  const reimported = (await orders("loss")).orders[0]
  assert.equal(reimported.profit, -1)
  assert.equal(reimported.version, 2)
  assert.equal(reimported.shipping, 200)
})

test("invalid expense values, unauthorised, unpaid and cancelled writes fail", async () => {
  await assert.rejects(
    withUser("owner", (tx) => saveOrderExpenses(tx, { ...ctx, staff: false }, entry)),
    /access/,
  )
  for (const user of ["viewer", "owner", "other"]) await assert.rejects(save(entry, user))
  for (const shipping of [-1, 1.1, 2147483648, "0", null]) await assert.rejects(save({ ...entry, shipping }))
  for (const orderId of ["void", "late", "missing"])
    await assert.rejects(save({ ...entry, orderId }), /unavailable/)
  await assert.rejects(save({ ...entry, clientId: "other" }), /access/)
  await assert.rejects(save({ ...entry, storeId: "other" }), /access/)
})

test("zero item values use quantities and incomplete line costs never fabricate SKU profit", async () => {
  const period = { ...scope, start: "2026-06-02", end: "2026-06-02" }
  await withAdmin(async (tx) => {
    await tx.query(`insert into orders(agency_id,client_id,store_id,id,order_ref,ordered_at,status,total,refund,fee,cost,reconciled_at)
        values ('agency','shop','uk','free','free','2026-06-02','refunded',101,101,5,500,now())`)
    await tx.query(`insert into order_items(agency_id,client_id,store_id,order_id,sku,title,quantity,amount) values
      ('agency','shop','uk','free','A','First',1,0),('agency','shop','uk','free','B','Second',2,0)`)
  })
  const d = await withUser("owner", (tx) => getDashboard(tx, period))
  assert.equal(d.totals.profit, -505)
  assert.equal(d.previous.orders, 1)
  assert.deepEqual(
    d.products.map((p) => [p.sku, p.allocatedSales, p.profit]),
    [
      ["B", 67, -353],
      ["A", 34, -152],
    ],
  )
  await withAdmin((tx) => tx.query("update order_items set sku=null where order_id='free' and sku='A'"))
  const unknown = await withUser("owner", (tx) => getDashboard(tx, period))
  assert.equal(unknown.totals.profit, -505)
  assert.ok(unknown.products.every((p) => p.profit == null))
})

test("title costs apply only to exact, store-local matches without a SKU", async () => {
  const period = { ...scope, storeId: "mixed", start: "2026-06-03", end: "2026-06-03" }
  const mixed = { ...store, store_id: "mixed" }
  await withAdmin(async (tx) => {
    await tx.query(`insert into stores(agency_id,client_id,id,name,status,last_synced_at)
      values ('agency','shop','mixed','Mixed','connected',now()),
             ('agency','shop','elsewhere','Elsewhere','connected',now())`)
    await tx.query(`insert into orders(agency_id,client_id,store_id,id,order_ref,ordered_at,status,total)
      values ('agency','shop','mixed','combo','combo','2026-06-03','shipped',1000),
             ('agency','shop','mixed','unmapped','unmapped','2026-06-04','shipped',300),
             ('agency','shop','elsewhere','alt','alt','2026-06-03','shipped',500)`)
    await tx.query(`insert into order_items(agency_id,client_id,store_id,order_id,sku,title,quantity,amount)
      values ('agency','shop','mixed','combo','A','Lamp',1,300),
             ('agency','shop','mixed','combo','B','Lamp',1,300),
             ('agency','shop','mixed','combo',null,'Lamp',1,200),
             ('agency','shop','mixed','combo',null,'Lamp',1,200),
             ('agency','shop','mixed','unmapped','C','Lamp',1,100),
             ('agency','shop','mixed','unmapped',null,'lamp',1,100),
             ('agency','shop','mixed','unmapped',null,'Lamp ',1,100),
             ('agency','shop','elsewhere','alt',null,'Lamp',1,500)`)
    await tx.query(`insert into costs(agency_id,client_id,store_id,sku,unit_cost)
      values ('agency','shop','mixed','A',100),('agency','shop','mixed','B',200)`)
    await tx.query(`insert into title_costs(agency_id,client_id,store_id,title,unit_cost)
      values ('agency','shop','elsewhere','Lamp',0)`)
    await tx.query(`insert into finance_transactions(agency_id,client_id,store_id,transaction_id,order_ref,kind,amount,fee,occurred_at)
      values ('agency','shop','mixed','sale1','combo','SALE',1000,100,now()),
             ('agency','shop','mixed','sale2','unmapped','SALE',300,10,now()),
             ('agency','shop','elsewhere','sale3','alt','SALE',500,50,now())`)
  })
  const before = await withUser("owner", (tx) => getDashboard(tx, period))
  assert.equal(before.products.find((p) => !p.sku)?.unitCost, null)
  await withUser("operator", (tx) =>
    tx.query(`insert into title_costs(agency_id,client_id,store_id,title,unit_cost)
    values ('agency','shop','mixed','Lamp',125)`),
  )
  await withStore("agency", "shop", "mixed", (tx) => reconcile(tx, mixed))
  const report = await withUser("owner", (tx) => getDashboard(tx, period))
  assert.equal(report.totals.costs, 550)
  assert.equal(report.totals.profit, 350)
  assert.deepEqual(
    report.products.map((p) => [p.sku, p.title, p.units, p.unitCost, p.profit]),
    [
      ["", "Lamp", 2, 125, 110],
      ["A", "Lamp", 1, 100, 170],
      ["B", "Lamp", 1, 200, 70],
    ],
  )
  const unmatched = await withUser("owner", (tx) =>
    getDashboard(tx, { ...period, start: "2026-06-04", end: "2026-06-04" }),
  )
  assert.equal(unmatched.totals.costs, null)
  assert.equal(unmatched.products.length, 3)
  assert.ok(unmatched.products.every((p) => p.unitCost === null && p.profit === null))
  await withStore("agency", "shop", "elsewhere", (tx) => reconcile(tx, { ...store, store_id: "elsewhere" }))
  const other = await withUser("owner", (tx) => getDashboard(tx, { ...period, storeId: "elsewhere" }))
  assert.equal(other.products[0].unitCost, 0)
  assert.equal(other.products[0].profit, 450)
})
