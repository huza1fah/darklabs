import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { GET, POST } from "../app/api/platform/[action]/route"
import { POST as auth } from "../app/api/auth/[...all]/route"
import { closeDb, withAdmin } from "../db"
import { percentageChange, shiftDate } from "../reporting/period"
import type { Dashboard, Product, Totals } from "../reporting/types"
import { dateBefore, today, type Persona, type Workspace } from "./models"
import { demoPassword } from "./server"
import { signals } from "./action-task"

function dashboard(
  overrides: Partial<Totals> = {},
  previousSales = 10_000,
  items: Partial<Product>[] = [],
): Dashboard {
  const totals: Totals = {
    sales: 10_000,
    orders: 2,
    refunds: 0,
    profit: null,
    fees: null,
    costs: null,
    shipping: 0,
    packaging: 0,
    advertising: 0,
    expensesRecorded: 0,
    aov: 5000,
    attention: 0,
    reconciled: 0,
    costed: 0,
    withFees: 0,
    lastSyncedAt: new Date().toISOString(),
    ...overrides,
  }
  const previous = { ...totals, sales: previousSales }
  const change = {
    sales: percentageChange(totals.sales, previousSales),
    orders: null,
    refunds: null,
    profit: null,
    fees: null,
    costs: null,
    aov: null,
  }
  const perStore = [{ ...totals, previous, change, id: "shop", clientId: "client", name: "Shop" }]
  const products = items.map((item, i) => ({
    clientId: "client",
    storeId: "shop",
    sku: String(i),
    title: "Product " + i,
    sales: 0,
    units: 0,
    orders: 0,
    stock: null,
    price: null,
    unitCost: 0,
    allocatedSales: 0,
    profit: null,
    expensesRecorded: 0,
    ...item,
  }))
  return { totals, previous, change, daily: [], perStore, perClient: [], products }
}

test("alerts use unrounded 25% sales and 10% refund cutoffs and require a positive baseline", () => {
  const exact = signals(dashboard({ sales: 7_500, refunds: 750 }))
  assert.deepEqual(exact.map((i) => i.rule).sort(), ["refunds", "sales"])
  assert.ok(exact.every((i) => i.priority === "high"))
  assert.match(exact.find((i) => i.rule === "sales")!.title, /25\.0%/)
  assert.match(exact.find((i) => i.rule === "refunds")!.title, /10\.0%/)
  assert.deepEqual(signals(dashboard({ sales: 7_501, refunds: 750 })), [])
  assert.deepEqual(signals(dashboard({ sales: 0, refunds: 1 }, 0)), [])
  assert.deepEqual(signals(dashboard({ sales: 5000 }, 0)), [])
  assert.equal(signals(dashboard({ sales: 0 }))[0].rule, "sales")
})

test("partial imports cannot produce a sales drop before the final day is covered", () => {
  const d = dashboard({ sales: 0, lastSyncedAt: null })
  d.daily = [
    {
      date: "2026-09-01",
      sales: 0,
      profit: null,
      orders: 0,
      refunds: 0,
      aov: null,
      previousSales: 10000,
      previousOrders: 1,
      previousProfit: null,
      previousAov: 10000,
      byClient: {},
      byStore: {},
    },
  ]
  assert.deepEqual(signals(d), [])
  d.perStore[0].lastSyncedAt = "2026-08-31T23:59:59Z"
  assert.deepEqual(signals(d), [])
  d.perStore[0].lastSyncedAt = "2026-09-01T11:00:00Z"
  assert.equal(signals(d)[0].rule, "sales")
})

test("unknown stock, explicit free costs and unreconciled profits produce no false alerts", () => {
  const clean = dashboard({}, 10_000, [
    { stock: null, profit: null, unitCost: 0 },
    { stock: 6, profit: 0 },
    { storeId: "elsewhere", stock: 0, unitCost: null, profit: -1 },
  ])
  assert.deepEqual(signals(clean), [])
  const missing = signals(
    dashboard({}, 10_000, [{ stock: 5, unitCost: null, sku: "", title: "Unsold item" }]),
  )
  assert.deepEqual(missing.map((i) => i.rule).sort(), ["costs", "stock"])
  assert.ok(missing.every((i) => i.priority === "medium" && i.clientId === "client" && i.storeId === "shop"))
  assert.match(missing.find((i) => i.rule === "costs")!.detail, /SKU/)
  assert.equal(signals(dashboard({ profit: -1, reconciled: 2 }))[0].rule, "loss")
})

test("each store gets one alert per rule with the most urgent examples first", () => {
  const data = dashboard(
    { profit: 1000 },
    10_000,
    Array.from({ length: 6 }, (_, i) => ({
      sku: "P" + i,
      stock: 5 - i,
      profit: -(i + 1) * 100,
      unitCost: null,
    })),
  )
  data.perStore.push({ ...data.perStore[0], id: "second", name: "Another shop" })
  data.products.push({
    ...data.products[0],
    storeId: "second",
    sku: "OTHER",
    stock: 4,
    unitCost: 12,
    profit: 1,
  })
  const alerts = signals(data)
  assert.equal(alerts.length, 4)
  assert.equal(new Set(alerts.map((i) => i.key)).size, 4)
  const loss = alerts.find((i) => i.rule === "loss")!
  const stock = alerts.find((i) => i.key === "stock/shop")!
  for (const item of [stock, loss]) {
    assert.equal(item.priority, "high")
    assert.equal(item.examples.length, 4)
    assert.match(item.examples[0], /^P5/)
  }
  const other = alerts.find((i) => i.storeId === "second")!
  assert.equal(other.priority, "medium")
  assert.equal(other.examples.length, 1)
  assert.match(other.examples[0], /^OTHER/)
  assert.deepEqual(
    alerts.map((i) => i.priority),
    ["high", "high", "medium", "medium"],
  )
})

const origin = "http://localhost:3000"
const scope = {
  agencyId: "darklabs",
  clientId: "form",
  storeId: "forma-uk",
  start: dateBefore(30),
  end: today(),
}
const cookies = {} as Record<Persona, string>
const headers = (actor?: Persona) => ({
  origin,
  cookie: actor ? cookies[actor] : "",
  "content-type": "application/json",
})
const db = (sql: string) => withAdmin((tx) => tx.query(sql))

async function workspace(actor: Persona, query: Record<string, string> = {}): Promise<Workspace> {
  const req = new Request(origin + "/api/platform/workspace?" + new URLSearchParams(query), {
    headers: headers(actor),
  })
  const res = await GET(req, { params: Promise.resolve({ action: "workspace" }) })
  assert.equal(res.status, 200)
  return res.json()
}
async function request(actor: Persona | undefined, body: object, expected = 200, action = "action-task") {
  const req = new Request(origin + "/api/platform/" + action, {
    method: "POST",
    headers: headers(actor),
    body: JSON.stringify(body),
  })
  const res = await POST(req, { params: Promise.resolve({ action }) })
  const json = await res.json()
  assert.equal(res.status, expected, json.error)
  return json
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
  await request(undefined, scope, 401)
  for (const actor of ["admin", "operator", "owner", "viewer", "other"] as const) {
    const res = await auth(
      new Request(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ email: actor + "@darklabs.test", password: demoPassword }),
      }),
    )
    assert.equal(res.status, 200)
    cookies[actor] = res.headers
      .getSetCookie()
      .map((h) => h.split(";")[0])
      .join("; ")
  }
  await db("update listings set stock=0 where sku='FS-LM-01'")
})
after(closeDb)

test("API checks current evidence, date range, assignee access and tenant boundaries", async () => {
  const { user: admin, actions, people } = await workspace("admin", scope)
  const key = actions.find((i) => i.rule === "stock")!.key
  const body = { ...scope, key, assignee: admin.id }
  for (const actor of ["viewer", "owner", "other"] as const) {
    await request(actor, { ...body, role: "admin" }, 403)
  }
  const operator = people.find((m) => m.role === "operator")!
  const owner = people.find((m) => m.role === "owner")!
  const partner = await workspace("other")
  for (const assignee of [owner.user_id, partner.user.id, "missing"]) {
    await request("admin", { ...body, assignee }, 400)
  }
  const orbit = {
    ...body,
    clientId: "orbit",
    storeId: "orbit-uk",
    key: "stock/orbit-uk",
    assignee: operator.user_id,
  }
  await request("operator", orbit, 403)
  await request("admin", orbit, 400)
  await request("operator", { ...body, storeId: "north-uk" }, 403)
  await request("admin", { ...body, agencyId: "harbour" }, 403)
  await request("operator", { ...body, key: "stock/north-uk" }, 409)
  await request("admin", { ...body, start: "2026-02-30" }, 400)
  await request("admin", { ...body, start: dateBefore(367) }, 400)
  await db("update listings set stock=6 where sku='FS-LM-01'")
  await request("operator", body, 409)
  assert.ok(!(await workspace("admin", scope)).tasks.some((t) => t.action_key === key))
})

test("action tasks are server-generated, internal and deduplicated across staff and periods until done", async () => {
  await db("update listings set stock=0 where sku='FS-LM-01'")
  const admin = await workspace("admin", scope)
  const operator = await workspace("operator", scope)
  const alert = operator.actions.find((i) => i.rule === "stock")!
  const body = {
    ...scope,
    key: alert.key,
    assignee: operator.user.id,
    internal: false,
    title: "forged",
    description: "forged",
    priority: "low",
    due: "2000-01-01",
  }
  const [first, second] = await Promise.all([
    request("admin", body),
    request("operator", { ...body, start: dateBefore(7) }),
  ])
  assert.deepEqual([first.created, second.created].sort(), [false, true])
  const active = async () =>
    (await workspace("operator", scope)).tasks.filter((t) => t.action_key === body.key && t.status !== "done")
  const tasks = await active()
  assert.equal(tasks.length, 1)
  const task = tasks[0]
  assert.equal(task.assignee_id, operator.user.id)
  assert.equal(task.priority, "high")
  assert.equal(task.due_date, shiftDate(today(), 1))
  assert.equal(task.internal, true)
  assert.ok(task.title.includes(alert.recommendation))
  assert.ok(task.description?.includes("FS-LM-01"))
  assert.doesNotMatch(task.description!, /forged/)
  for (const actor of ["owner", "viewer"] as const) {
    const data = await workspace(actor, { agencyId: scope.agencyId, clientId: scope.clientId })
    assert.deepEqual(data.actions, [])
    assert.ok(!data.tasks.some((t) => t.id === task.id))
  }
  const partner = await workspace("other")
  assert.ok(!partner.tasks.some((t) => t.id === task.id))
  assert.ok(!partner.actions.some((a) => a.key === alert.key))
  await request("operator", { ...scope, id: task.id, status: "in_progress" }, 200, "task-status")
  const repeated = await request("admin", { ...body, assignee: admin.user.id })
  assert.equal(repeated.created, false)
  assert.equal((await active())[0].assignee_id, operator.user.id)
  await request("admin", { ...scope, id: task.id, status: "done" }, 200, "task-status")
  await db("update listings set stock=5 where sku='FS-LM-01'")
  assert.equal((await request("operator", { ...body, assignee: admin.user.id })).created, true)
  const [next] = await active()
  assert.notEqual(next.id, task.id)
  assert.equal(next.assignee_id, admin.user.id)
  assert.equal(next.priority, "medium")
  assert.equal(next.due_date, shiftDate(today(), 3))
})
