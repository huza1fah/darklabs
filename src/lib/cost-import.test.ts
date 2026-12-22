import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { POST as auth } from "../app/api/auth/[...all]/route"
import { POST } from "../app/api/platform/[action]/route"
import { closeDb, withAdmin, withStore } from "../db"
import { reconcile } from "../ebay/data"
import { orderProfit, expenseJoin } from "../reporting/profit"
import { encodeCsv } from "../reporting/period"
import { demoPassword } from "./server"
import { parseCosts, type CostPreview, type TitleTemplate } from "./cost-import"

const header = "SKU,Unit cost GBP\n"
test("cost CSV preserves exact identifiers and decimal amounts", () => {
  assert.deepEqual(
    parseCosts('\ufeff"SKU","Unit cost GBP"\r\n"09, ""Blue""",0.29\r\nA,0\r\na,9.1\r\nB,999999.99\r\n'),
    [
      { line: 2, sku: '09, "Blue"', cost: 29 },
      { line: 3, sku: "A", cost: 0 },
      { line: 4, sku: "a", cost: 910 },
      { line: 5, sku: "B", cost: 99999999 },
    ],
  )
  const rows = Array.from({ length: 500 }, (_, i) => i + ",1\n").join("")
  assert.equal(parseCosts(header + rows).length, 500)
  assert.throws(() => parseCosts(header + rows + "new,1"), /500/)
  assert.throws(() => parseCosts(header + "é".repeat(15_000)), /30 KB/)
})

test("cost CSV rejects malformed rows, duplicate SKUs, unsupported currency and imprecise prices", () => {
  for (const row of [
    "",
    "A,2\nA,3",
    'A,1\n"A",1',
    "A,2,3",
    '"A,1',
    '"A\nB",2',
    'A"X,1',
    ",0",
    " ,3",
    "A,",
    "A,=",
    "A,+4",
    "A,-1",
    "A,£4",
    "A,1e3",
    "A,0.001",
    "A,1000000",
    "A,1.200",
    "A,\t7",
    "A".repeat(257) + ",2",
  ])
    assert.throws(() => parseCosts(header + row))
  assert.throws(() => parseCosts("SKU,Unit cost USD\nA,1"))
})

const origin = "http://localhost:3000"
const scope = { agencyId: "darklabs", clientId: "form", storeId: "forma-uk" }
const cookies: Record<string, string> = {}
const db = (sql: string, args: unknown[] = []) => withAdmin((tx) => tx.query(sql, args))
const headers = (cookie: string) => ({ origin, cookie, "content-type": "application/json" })

async function post(body: object, status = 200, actor = "operator", action = "cost-import") {
  const request = new Request(origin + "/api/platform/" + action, {
    method: "POST",
    headers: headers(cookies[actor] ?? ""),
    body: JSON.stringify(body),
  })
  const res = await POST(request, { params: Promise.resolve({ action }) })
  const result = await res.json()
  assert.equal(res.status, status, result.error)
  return result
}

before(async () => {
  for (const key of [
    "DATABASE_URL",
    "BETTER_AUTH_SECRET",
    "DARKLABS_EBAY_DIR",
    "DARKLABS_EBAY_KEY",
    "SMTP_URL",
    "SMTP_FROM",
  ])
    delete process.env[key]
  Object.assign(process.env, { DARKLABS_DEMO: "1", PGLITE_DIR: "memory://", BETTER_AUTH_URL: origin })
  await post(scope, 401, "anonymous")
  for (const actor of ["admin", "operator", "owner", "viewer", "other"]) {
    const response = await auth(
      new Request(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: headers(""),
        body: JSON.stringify({ email: actor + "@darklabs.test", password: demoPassword }),
      }),
    )
    assert.equal(response.status, 200)
    cookies[actor] = response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";")[0])
      .join("; ")
  }
})
after(closeDb)

test("both stages enforce staff, agency, client and store boundaries and check every product", async () => {
  const request = { ...scope, csv: header + "FS-CK-04,19.95", operation: "preview" }
  const { token } = await post(request)
  for (const operation of ["preview", "confirm"]) {
    for (const actor of ["other", "owner", "viewer"]) {
      await post({ ...request, operation, token, role: "admin" }, 403, actor)
    }
    await post({ ...request, operation, token, clientId: "north" }, 403)
    await post({ ...request, operation, token, storeId: "north-uk" }, 403)
    await post({ ...request, operation, token, agencyId: "harbour" }, 403, "admin")
  }
  await post({ ...request, clientId: "orbit", storeId: "orbit-uk" }, 403)
  await post({ ...request, storeId: "" }, 400)
  await post({ ...request, csv: request.csv + "\nNC-PK-22,5" }, 400)
  await post({ ...request, csv: request.csv + "\nFS-CK-04,5" }, 400)
  await post({ ...request, csv: header + "a".repeat(30_000) }, 413)
  await post({ ...request, operation: "confirm" }, 400)
  await post({ ...request, operation: "confirm", token }, 409, "admin")
  await post({ ...request, operation: "confirm", token, csv: request.csv + " " }, 409)
  await post({ ...request, operation: "confirm", token: "1000000000000." + "x".repeat(43) }, 409)
})

test("a staff member who loses edit access for one store cannot confirm a previous preview", async () => {
  const body = { ...scope, operation: "preview", csv: header + "FS-CK-04,10.00" }
  const { token } = await post(body)
  const changeRole = (role: string) =>
    db(
      "update memberships set role=$1 where client_id='form' and user_id=(select id from \"user\" where email='operator@darklabs.test')",
      [role],
    )
  await changeRole("owner")
  try {
    await post(body, 403)
    await post({ ...body, operation: "confirm", token }, 403)
    await post({ ...body, clientId: "north", storeId: "north-uk", csv: header + "NC-HT-06,17.00" })
  } finally {
    await changeRole("operator")
  }
})

test("a reviewed batch writes only changed SKUs, audits the actor and reconciles order history atomically", async () => {
  await db("delete from listings where sku='FS-LM-01'")
  await db(
    "insert into listings(agency_id,client_id,store_id,sku,title) values('darklabs','form','forma-uk','new','New')",
  )
  await db(
    "insert into listings(agency_id,client_id,store_id,sku,title) values('darklabs','north','north-uk','new','Other')",
  )
  const csv = header + "FS-LM-01,30.29\nnew,0\nFS-TR-08,21.90\nFS-MR-20,40"
  const request = { ...scope, operation: "preview", csv }
  const preview: CostPreview = await post(request)
  assert.equal(preview.changed, 3)
  assert.deepEqual(
    preview.rows.map((row) => row.current),
    [3750, null, 2190, 4690],
  )
  const costs = async () =>
    (await db("select sku, unit_cost from costs where store_id='forma-uk' order by sku")).rows
  const before = await costs()
  assert.equal(before.find((r) => r.sku === "FS-LM-01").unit_cost, 3750)
  assert.ok(!before.some((r) => r.sku === "new"))
  const confirm = { ...request, operation: "confirm", token: preview.token }
  await post({ ...scope, sku: "FS-LM-01", cost: 3800 }, 200, "admin", "cost")
  await post(confirm, 409)
  assert.ok(!(await costs()).some((r) => r.sku === "new"))
  await post({ ...scope, sku: "FS-LM-01", cost: 3750 }, 200, "admin", "cost")
  await post(confirm, 409)
  const updated = { ...confirm, token: (await post(request)).token }
  assert.deepEqual(await post(updated), { ok: true, changed: 3 })
  await post(updated, 409)
  assert.equal((await post(request)).changed, 0)
  const entries = await db("select store_id,unit_cost from costs where sku='new'")
  assert.deepEqual(entries.rows, [{ store_id: "forma-uk", unit_cost: 0 }])
  const audits = await db(
    "select a.operation from audit_log a join \"user\" u on a.actor_id=u.id where u.email='operator@darklabs.test' and a.entity='costs' order by a.operation",
  )
  assert.deepEqual(
    audits.rows.map((r) => r.operation),
    ["INSERT", "UPDATE", "UPDATE"],
  )
  const history = await db(
    "select o.cost,i.quantity,i.sku from orders o join order_items i on i.order_id=o.id where i.sku in ('FS-LM-01','FS-MR-20') and o.status not in ('cancelled','unpaid')",
  )
  assert.ok(history.rowCount > 0)
  assert.ok(history.rows.every((r) => r.cost === r.quantity * (r.sku === "FS-LM-01" ? 3029 : 4000)))
})

test("a reconciliation overflow rolls back the entire import and its audits", async () => {
  await db("update order_items set quantity=30 where sku='NC-PK-22'")
  const body = {
    ...scope,
    clientId: "north",
    storeId: "north-uk",
    csv: header + "NC-PK-22,999999.99\nNC-JK-03,2.00",
  }
  const { token } = await post({ ...body, operation: "preview" }, 200, "admin")
  const snapshot = async () =>
    (
      await db(
        "select sku,unit_cost,(select count(*) from audit_log) as logs from costs order by sku,store_id",
      )
    ).rows
  const before = await snapshot()
  await post({ ...body, operation: "confirm", token }, 400, "admin")
  assert.deepEqual(await snapshot(), before)
})

const titleHeader = "Title,Unit cost GBP\n"
const itemTitle = 'Café, "Blue" · 2'
const titleCsv = (v: string, price: string) =>
  encodeCsv([
    ["Title", "Unit cost GBP"],
    [v, price],
  ])

test("title matching requires opt-in and preserves exact UTF-8 text without spreadsheet formulas", () => {
  const title = " " + itemTitle + " "
  assert.deepEqual(parseCosts(titleCsv(title, "0.09"), "title"), [{ line: 2, title, cost: 9 }])
  assert.throws(() => parseCosts(titleCsv(title, "1.00")))
  assert.throws(() => parseCosts(header + "X,1", "title"))
  assert.throws(() => parseCosts(titleHeader + "A,1\nA,2", "title"))
  assert.equal(parseCosts(titleHeader + "X".repeat(256) + ",1", "title").length, 1)
  for (const value of ["X".repeat(257), "", "=sum(A1:A4)", "  @dangerous", "'=B2", "＋test", "' -2"]) {
    assert.throws(() => parseCosts(titleHeader + value + ",1", "title"))
  }
})

test("title imports are confined to exact no-SKU lines and deduct only those unit costs", async () => {
  const target = { ...scope, mode: "title" }
  const add = async (
    order: string,
    title: string,
    sku: string | null = null,
    store = "forma-uk",
    quantity = 1,
  ) => {
    await db(
      `insert into orders(id,agency_id,client_id,store_id,order_ref,ordered_at,status,total)
      select $1,agency_id,client_id,id,$1,now()-interval '90 days','paid',10000 from stores where id=$2`,
      [order, store],
    )
    await db(
      `insert into order_items(agency_id,client_id,store_id,order_id,title,sku,quantity,amount)
      select agency_id,client_id,store_id,id,$2,$3,$4,10000 from orders where id=$1`,
      [order, title, sku, quantity],
    )
    await db(
      `insert into finance_transactions(agency_id,client_id,store_id,transaction_id,order_ref,kind,amount,fee,occurred_at)
      select agency_id,client_id,store_id,id,order_ref,'SALE',10000,200,ordered_at from orders where id=$1`,
      [order],
    )
  }
  await add("tc-historic", itemTitle, null, "forma-uk", 2)
  await add("tc-mixed", itemTitle)
  await db(
    `insert into order_items(agency_id,client_id,store_id,order_id,title,sku,quantity,amount)
      values('darklabs','form','forma-uk','tc-mixed',$1,'FS-CK-04',1,500)`,
    [itemTitle],
  )
  await add("tc-sku", itemTitle, "FS-CK-04")
  await add("tc-only", "Only with SKU", "FS-CK-04")
  await add("tc-variation", itemTitle + " ")
  await add("tc-empty", itemTitle, "")
  await add("tc-store", itemTitle, null, "north-uk")
  await add("tc-tenant", itemTitle, null, "sail-uk")
  await add("tc-unsafe", " =A1")
  const template = { ...target, operation: "template" }
  for (const role of ["owner", "viewer", "other"]) await post(template, 403, role)
  const page: TitleTemplate = await post(template)
  assert.ok(page.csv.startsWith("\uFEFF"))
  assert.equal(page.count, 2)
  assert.equal(page.skipped, 1)
  assert.doesNotMatch(page.csv, /A1|Only with SKU/)
  assert.equal(page.next, null)
  const request = { ...target, operation: "preview", csv: titleCsv(itemTitle, "12.50") }
  for (const mode of [undefined, "sku", "guess"]) await post({ ...request, mode }, 400)
  for (const name of [itemTitle.toLowerCase(), itemTitle.normalize("NFD"), "Only with SKU"]) {
    await post({ ...request, csv: titleCsv(name, "12.50") }, 400)
  }
  const preview: CostPreview = await post(request)
  assert.deepEqual(preview.rows, [{ line: 2, title: itemTitle, current: null, cost: 1250, matches: 2 }])
  const confirm = { ...request, operation: "confirm", token: preview.token }
  await post({ ...confirm, clientId: "north", storeId: "north-uk" }, 409)
  await post({ ...confirm, mode: "sku", csv: header + "FS-CK-04,12.50" }, 409)
  await post(confirm, 403, "owner")
  await post(confirm, 403, "other")
  assert.deepEqual(await post(confirm), { ok: true, changed: 1 })
  await post(confirm, 409)
  const lineCosts = async () =>
    (
      await db(
        `select o.id,o.cost,${orderProfit} profit from orders o ${expenseJoin} where o.id like 'tc-%' and o.cost is not null order by o.id`,
      )
    ).rows
  assert.deepEqual(await lineCosts(), [
    { id: "tc-historic", cost: 2500, profit: 7300 },
    { id: "tc-mixed", cost: 3270, profit: 6530 },
  ])
  assert.equal(
    (
      await db(
        "select 1 from audit_log where entity='title_costs' and operation='INSERT' and agency_id='darklabs'",
      )
    ).rowCount,
    1,
  )
  const saved: TitleTemplate = await post(template)
  assert.ok(saved.csv.includes('"12.50"'))
  const edit = { ...request, csv: titleCsv(itemTitle, "0") }
  const stale = await post(edit)
  await add("tc-future", itemTitle)
  await post({ ...edit, operation: "confirm", token: stale.token }, 409)
  await withStore("darklabs", "form", "forma-uk", (tx) =>
    reconcile(tx, { agency_id: "darklabs", client_id: "form", store_id: "forma-uk" }, undefined, [itemTitle]),
  )
  assert.equal((await lineCosts()).find((r) => r.id === "tc-future").cost, 1250)
  await post({ ...edit, operation: "confirm", token: (await post(edit)).token })
  assert.equal((await lineCosts()).find((r) => r.id === "tc-mixed").cost, 2020)
})

test("title templates paginate by UTF-8 bytes and reserve space for valid costs", async () => {
  await db(`insert into orders(id,agency_id,client_id,store_id,order_ref,ordered_at,status,total)
      values('many','darklabs','orbit','orbit-uk','many',now(),'paid',10000)`)
  await db(`insert into order_items(agency_id,client_id,store_id,order_id,title,quantity,amount)
    select 'darklabs','orbit','orbit-uk','many',repeat('é',45)||i,1,10 from generate_series(1,530) i`)
  const all = new Set<string>()
  let offset: number | null = 0
  do {
    const page: TitleTemplate = await post(
      { ...scope, clientId: "orbit", storeId: "orbit-uk", operation: "template", mode: "title", offset },
      200,
      "admin",
    )
    assert.ok(page.count <= 500 && page.count > 0)
    const filled = page.csv.replaceAll(',""\r\n', ',"999999.99"\r\n')
    assert.ok(Buffer.byteLength(filled) <= 30_000)
    for (const row of parseCosts(filled, "title")) {
      assert.ok("title" in row)
      all.add(row.title)
    }
    if (page.next !== null) assert.ok(page.next > offset)
    offset = page.next
  } while (offset !== null)
  assert.equal(all.size, 530)
})
