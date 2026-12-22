import assert from "node:assert/strict"
import test from "node:test"
import type { Dashboard, Product, Segment, Totals } from "@/reporting/types"
import {
  cover,
  freshness,
  headline,
  knownUntil,
  margin,
  matters,
  movement,
  onboarding,
  spending,
  updated,
} from "./insight"
import type { Client, Store, Task, Workspace } from "./models"

const none = { sales: null, orders: null, profit: null, refunds: null, fees: null, costs: null, aov: null }
const totals = (t: Partial<Totals> = {}): Totals => ({
  sales: 0,
  orders: 0,
  profit: 0,
  refunds: 0,
  fees: 0,
  costs: 0,
  aov: null,
  attention: 0,
  reconciled: 0,
  costed: 0,
  withFees: 0,
  lastSyncedAt: null,
  ...t,
})
const segment = (id: string, name: string, now: Partial<Totals>, before: Partial<Totals> = {}): Segment => ({
  ...totals(now),
  id,
  name,
  previous: totals(before),
  change: none,
})
const dashboard = (d: Partial<Dashboard> = {}): Dashboard => ({
  totals: totals(),
  previous: totals(),
  change: none,
  daily: [],
  perClient: [],
  perStore: [{ ...segment("s", "Store", {}), clientId: "a" }],
  products: [],
  ...d,
})
const store = (s: Partial<Store> = {}): Store => ({
  id: "s",
  client_id: "a",
  name: "Alder UK",
  status: "connected",
  progress: 100,
  last_synced_at: "2026-03-10T09:00:00.000Z",
  ...s,
})
const product = (p: Partial<Product> = {}): Product => ({
  sku: "A1",
  title: "Oak shelf",
  clientId: "a",
  storeId: "s",
  sales: 30000,
  units: 30,
  orders: 28,
  stock: 10,
  price: 1000,
  unitCost: 400,
  ...p,
})
const client: Client = {
  id: "a",
  name: "Alder",
  contact_email: null,
  avatar_color: "#0d9488",
  business_confirmed: true,
}
const workspace = (w: Partial<Workspace> = {}): Workspace => ({
  user: { id: "u", name: "Alex Morgan", email: "alex@example.org" },
  role: "admin",
  agency: {
    id: "one",
    name: "Agency",
    logo_url: null,
    brand_color: "#6455e9",
    branding: {},
    domain: null,
    domain_verified: false,
  },
  agencies: [],
  clients: [client],
  stores: [store()],
  tasks: [],
  reports: [],
  notes: [],
  people: [],
  invitations: [],
  demo: false,
  ebay: true,
  ebaySetup: false,
  financeConfigured: true,
  internalClients: true,
  portalOnly: false,
  canInvite: true,
  dashboard: dashboard(),
  feeds: [],
  ...w,
})
const task = (t: Partial<Task> = {}): Task => ({
  id: "t",
  client_id: "a",
  title: "Check stock",
  description: null,
  internal: false,
  priority: "medium",
  due_date: null,
  status: "todo",
  assignee_id: null,
  ...t,
})
const names = new Map([
  ["a", "Alder"],
  ["b", "Birch"],
])

test("the headline states the change, its size and who moved most", () => {
  const up = headline(
    dashboard({
      totals: totals({ sales: 120000, orders: 30 }),
      previous: totals({ sales: 100000, orders: 25 }),
      change: { ...none, sales: 20 },
      perClient: [
        segment("a", "Alder", { sales: 90000 }, { sales: 60000 }),
        segment("b", "Birch", { sales: 30000 }, { sales: 40000 }),
      ],
    }),
    { days: 30, names },
  )
  assert.equal(up.title, "Sales are up 20.0%")
  assert.equal(
    up.detail,
    "£1,200 from 30 orders, against £1,000 in the previous 30 days. Alder grew most, by £300.",
  )
  const down = headline(
    dashboard({
      totals: totals({ sales: 50000, orders: 1 }),
      previous: totals({ sales: 100000, orders: 25 }),
      change: { ...none, sales: -50 },
    }),
    { days: 1, names, owner: true },
  )
  assert.equal(down.title, "Your sales are down 50.0%")
  assert.equal(down.detail, "£500 from 1 order, against £1,000 in the day before.")
})

test("the headline does not invent a trend without something to compare", () => {
  const first = headline(dashboard({ totals: totals({ sales: 5000, orders: 2 }) }), { days: 7, names })
  assert.equal(first.title, "£50 in sales")
  assert.match(first.detail, /Nothing to compare with yet/)
  assert.equal(headline(dashboard(), { days: 7, names }).title, "No sales in this period")
  assert.equal(headline(dashboard({ perStore: [] }), { days: 7, names }).title, "No stores connected yet")
})

test("figures are known until the last connected store expired, and only once every store has", () => {
  const expired = store({ status: "reconnect" })
  assert.equal(knownUntil([]), null)
  assert.equal(knownUntil([store()]), null)
  assert.equal(knownUntil([expired, store({ id: "t" })]), null)
  assert.equal(knownUntil([expired]), "2026-03-10")
  assert.equal(
    knownUntil([expired, store({ id: "t", status: "reconnect", last_synced_at: "2026-03-12T01:00:00Z" })]),
    "2026-03-12",
  )
  assert.equal(knownUntil([store({ status: "reconnect", last_synced_at: null })]), null)
})

test("freshness names a store that has fallen behind instead of averaging it away", () => {
  const now = Date.parse("2026-03-10T12:00:00Z")
  const at = (name: string, minutes: number) => ({
    name,
    lastSyncedAt: new Date(now - minutes * 60000).toISOString(),
  })
  assert.equal(updated([{ name: "A", lastSyncedAt: null }], now), "Waiting for the first import")
  assert.equal(updated([at("A", 2), at("B", 9)], now), "Updated 9 min ago")
  assert.equal(
    updated([at("A", 2), at("Birch UK", 4000)], now),
    "Updated 2 min ago, except Birch UK, which stopped 2 days ago",
  )
  assert.equal(
    updated([at("A", 2), at("B", 4000), at("C", 9000)], now),
    "Updated 2 min ago, except 2 stores that have stopped",
  )
  assert.equal(freshness("orders", null, now), 0)
  assert.equal(freshness("orders", at("A", 3).lastSyncedAt, now), 1)
  assert.equal(freshness("orders", at("A", 60).lastSyncedAt, now), 0)
})

test("missing fees or costs count as unknown and never as profit", () => {
  const whole = totals({ sales: 10000, refunds: 500, fees: 1000, costs: 5000, profit: 3500, orders: 10 })
  assert.deepEqual(spending(whole), {
    profit: 3500,
    costs: 5000,
    fees: 1000,
    refunds: 500,
    unknown: 0,
    complete: 0,
  })
  const missing = totals({ sales: 5000, refunds: 100, fees: 600, costs: null, profit: null, orders: 5 })
  assert.equal(spending(missing, [missing]).unknown, 4300)
  const both = totals({ sales: 15000, refunds: 600, fees: 1600, costs: null, profit: null, orders: 15 })
  const part = spending(both, [whole, missing])
  assert.equal(part.complete, 1)
  assert.equal(part.profit, 3500)
  assert.equal(part.unknown, 4300)
  assert.equal(part.profit + part.costs + part.fees + part.refunds + part.unknown, both.sales)
})

test("stock cover and margin stay blank when an input is missing", () => {
  assert.equal(cover(product(), 30), 10)
  assert.equal(cover(product({ stock: null }), 30), null)
  assert.equal(cover(product({ units: 0 }), 30), null)
  assert.equal(margin(product()), 0.6)
  assert.equal(margin(product({ unitCost: null })), null)
})

test("the queue puts lost connections first and words them for whoever can act", () => {
  const when = { today: "2026-03-10", days: 30 }
  const data = workspace({
    stores: [store({ status: "reconnect" })],
    tasks: [
      task({ id: "late", title: "Late", due_date: "2026-03-08" }),
      task({ id: "later", due_date: "2026-03-20" }),
      task({ id: "done", due_date: "2026-03-01", status: "done" }),
    ],
    reports: [
      {
        id: "r",
        client_id: "a",
        title: "March",
        body: "",
        published: false,
        period_start: "2026-03-01",
        period_end: "2026-03-07",
        created_at: "2026-03-08",
      },
    ],
    dashboard: dashboard({ totals: totals({ attention: 2, orders: 9 }), products: [product({ stock: 2 })] }),
  })
  const staff = matters(data, when)
  assert.deepEqual(
    staff.map((m) => m.id),
    ["store-s", "task-late", "orders", "stock-sA1", "report-r"],
  )
  assert.equal(staff[0].title, "Alder UK is disconnected")
  assert.equal(staff[1].detail, "2 days overdue")
  const owner = matters({ ...data, role: "owner", reports: [] }, when)
  assert.equal(owner[0].title, "Reconnect Alder UK")
  assert.deepEqual(matters({ ...data, role: "viewer" }, when), [])
})

test("setup progress follows the furthest step that is proven", () => {
  const fresh = { ...client, business_confirmed: false }
  const start = workspace({ clients: [fresh], stores: [] })
  assert.equal(onboarding(start, fresh).label, "Not invited yet")
  assert.equal(onboarding({ ...start, role: "operator" }, fresh).label, "No login yet")
  const invited = {
    ...start,
    invitations: [
      { id: "i", email: "o@example.org", client_id: "a", role: "owner" as const, expires_at: "2026-04-01" },
    ],
  }
  assert.equal(onboarding(invited, fresh).label, "Invitation sent")
  assert.equal(onboarding({ ...start, clients: [client] }, client).label, "Ready to connect eBay")
  const importing = workspace({
    stores: [store({ status: "importing", progress: 41, last_synced_at: null })],
  })
  assert.equal(onboarding(importing, client).label, "Importing history, 41%")
  assert.deepEqual(onboarding(workspace(), client), {
    done: 5,
    total: 5,
    label: "Live",
    complete: true,
    progress: undefined,
  })
})

test("a change in sales splits exactly into order volume and basket size", () => {
  const change = movement({
    totals: totals({ sales: 15000, orders: 12 }),
    previous: totals({ sales: 10000, orders: 10 }),
  })
  assert.deepEqual(change, { change: 5000, orders: 2, volume: 2000, basket: 3000 })
  assert.equal(movement({ totals: totals({ orders: 3 }), previous: totals() }), null)
})
