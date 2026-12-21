import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { closeDb, withAdmin, withUser } from "../db"
import { seedData } from "./seed"
import { getDashboard } from "./dashboard"
import { assistant } from "./assistant"
import { exportCsv } from "./export"
import { dateKey, encodeCsv, percentageChange, period, shiftDate } from "./period"

const end = dateKey(new Date())
const scope = { agencyId: "darklabs", start: shiftDate(end, -29), end }
const users = { admin: "a", operator: "b", owner: "c", viewer: "d", other: "e" }

before(async () => {
  // Always use an ephemeral database, even on a configured deployment host.
  delete process.env.DATABASE_URL
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  await withAdmin(async (tx) => {
    for (const [key, id] of Object.entries(users)) {
      await tx.query('insert into "user" (id,name,email) values ($1,$2,$3)', [
        id,
        key,
        key + "@darklabs.test",
      ])
    }
    await seedData(tx, users)
  })
})
after(closeDb)

test("calendar boundaries, percentage denominators and spreadsheet safety", () => {
  assert.equal(period("2024-03-01", "2024-03-01").previousEnd, "2024-02-29")
  assert.throws(() => period("2023-02-29", "2023-02-29"))
  assert.throws(() => period("2024-12-20", "2024-12-01"))
  assert.throws(() => period("2024-01-01", "2025-01-01"))
  assert.equal(percentageChange(30, 0), null)
  assert.equal(percentageChange(0, 30), -100)
  assert.equal(percentageChange(null, 30), null)
  assert.equal(encodeCsv([[" =A2", 'a"b', -45, null]]), '\ufeff"\' =A2","a""b",-45,\r\n')
})

test("daily, store, product and client totals agree with reconciled order balances", async () => {
  const d = await withUser(users.admin, (tx) => getDashboard(tx, scope))
  assert.equal(d.perClient.length, 3)
  assert.equal(d.perStore.length, 3)
  assert.equal(d.totals.orders, 1500)
  assert.equal(d.totals.reconciled, 1500)
  assert.equal(d.totals.sales, 7926043)
  assert.equal(d.totals.profit, 2588849)
  assert.equal(d.change.sales, 13.7)
  assert.equal(d.daily.length, 30)
  for (const parts of [d.daily, d.perClient, d.perStore, d.products]) {
    assert.equal(
      parts.reduce((n, item) => n + item.sales, 0),
      d.totals.sales,
    )
  }
  const form = await withUser(users.owner, (tx) => getDashboard(tx, { ...scope, clientId: "form" }))
  assert.equal(form.totals.sales, d.perClient[0].sales)
  assert.ok(form.products.every((p) => p.clientId === "form"))
  assert.ok(form.daily.every((day) => Object.keys(day.byClient).length === 1))
  const old = await withUser(users.admin, (tx) => getDashboard(tx, { ...scope, start: shiftDate(end, -89) }))
  assert.equal(old.totals.fees, null)
  assert.equal(old.totals.costs, null)
  assert.equal(old.totals.profit, null)
  assert.equal(old.change.profit, null)
})

test("assigned operators, owners and report-only viewers stay inside their grants", async () => {
  const operator = await withUser(users.operator, (tx) => getDashboard(tx, scope))
  assert.deepEqual(
    operator.perClient.map((c) => c.id),
    ["form", "north"],
  )
  const other = await withUser(users.other, (tx) => getDashboard(tx, { ...scope, agencyId: "harbour" }))
  assert.deepEqual(
    other.perClient.map((c) => c.id),
    ["sail"],
  )
  await assert.rejects(
    withUser(users.operator, (tx) => getDashboard(tx, { ...scope, storeId: "orbit-uk" })),
    /unavailable/,
  )
  await assert.rejects(
    withUser(users.viewer, (tx) => exportCsv(tx, { ...scope, clientId: "form" })),
    /unavailable/,
  )
  await assert.rejects(
    withUser(users.owner, (tx) => assistant(tx, { ...scope, clientId: "north" }, "draft")),
    /unavailable/,
  )
  await assert.rejects(
    withUser(users.admin, (tx) => exportCsv(tx, { ...scope, agencyId: "harbour", clientId: "sail" })),
    /unavailable/,
  )
  const tasks = await withUser(users.owner, (tx) => assistant(tx, scope, "tasks"))
  assert.match(tasks, /Confirm cushion stock/)
  assert.doesNotMatch(tasks, /Publish weekly|Orbit|North/)
  const staff = await withUser(users.operator, (tx) => assistant(tx, scope, "tasks"))
  assert.match(staff, /Publish weekly/)
  assert.doesNotMatch(staff, /Orbit/)
  const preview = await withUser(users.owner, (tx) => assistant(tx, scope, "draft"))
  assert.match(preview, /£37,449\.75/)
  assert.doesNotMatch(preview, /Orbit|North|dispatch capacity/)
  const old = await withUser(users.owner, (tx) =>
    assistant(tx, { ...scope, start: shiftDate(end, -119) }, "performance"),
  )
  assert.match(old, /pending reconciliation/)
})

test("order export covers more than one keyset page with no boundaries lost or repeated", async () => {
  const csv = await withUser(users.admin, (tx) => exportCsv(tx, scope, "orders"))
  const rows = csv.trim().split("\r\n").slice(1)
  assert.equal(rows.length, 1500)
  assert.equal(new Set(rows.map((line) => line.split(",")[2])).size, 1500)
  const summary = await withUser(users.operator, (tx) => exportCsv(tx, scope, "summary"))
  assert.match(summary, /Forma Studio/)
  assert.doesNotMatch(summary, /Orbit|Sail/)
  const products = await withUser(users.owner, (tx) => exportCsv(tx, scope, "products"))
  assert.match(products, /FS-LM-01/)
  assert.doesNotMatch(products, /Orbit|North|Sail/)
})

test("second store, exact date boundaries, excluded orders, late refund and real zero costs", async () => {
  const local = { ...scope, agencyId: "harbour", clientId: "sail", storeId: "sail-two" }
  await withAdmin(async (tx) => {
    await tx.query(`insert into stores (agency_id,client_id,id,name,status,last_synced_at)
      values ('harbour','sail','sail-two','Outlet','connected',now())`)
    await tx.query(
      `insert into orders
      (agency_id,client_id,store_id,order_ref,ordered_at,status,total,refund,fee,cost,reconciled_at,needs_attention)
      select 'harbour','sail','sail-two',ref,ts,status,1000,0,0,0,now(),status='unpaid' from (values
        ('A',$1::timestamptz,'shipped'), ('B',$2::timestamptz,'shipped'),
        ('C',$2::timestamptz-interval '1 microsecond','shipped'),
        ('D',$1::timestamptz,'cancelled'),('E',$1::timestamptz,'unpaid')
      ) f(ref,ts,status)`,
      [scope.start + "T00:00:00Z", shiftDate(end, 1) + "T00:00:00Z"],
    )
  })
  const initial = await withUser(users.other, (tx) => getDashboard(tx, local))
  assert.equal(initial.totals.orders, 2)
  assert.equal(initial.totals.attention, 1)
  assert.equal(initial.totals.profit, 2000)
  await withAdmin((tx) =>
    tx.query(`update orders set refund=650, reconciled_at=null
    where store_id='sail-two' and order_ref='A'`),
  )
  const pending = await withUser(users.other, (tx) => getDashboard(tx, local))
  assert.equal(pending.totals.refunds, 650)
  assert.equal(pending.totals.profit, null)
  await withAdmin((tx) =>
    tx.query(`update orders set reconciled_at=now()
    where store_id='sail-two' and order_ref='A'`),
  )
  const final = await withUser(users.other, (tx) => getDashboard(tx, local))
  assert.equal(final.totals.profit, 1350)
  const combined = await withUser(users.other, (tx) => getDashboard(tx, { ...local, storeId: undefined }))
  assert.equal(combined.perStore.length, 2)
  assert.equal(combined.perClient.length, 1)
  assert.equal(combined.totals.orders, 17)
  assert.equal(combined.perClient[0].sales, combined.perStore[0].sales + combined.perStore[1].sales)
})
