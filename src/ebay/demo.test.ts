import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { GET, POST } from "../app/api/platform/[action]/route"
import { POST as auth } from "../app/api/auth/[...all]/route"
import { closeDb, withAdmin } from "../db"
import { demoPassword } from "../lib/server"
import type { Workspace } from "../lib/models"
import { connectSample } from "./demo"

// The demo's stand-in for eBay, through the real route handlers and row-level security.
const base = "http://localhost:3000"
const agency = { agencyId: "darklabs" }
const headers = (cookie = "") => ({ cookie, origin: base, "content-type": "application/json" })
const params = (action: string) => ({ params: Promise.resolve({ action }) })
const url = (action: string) => base + "/api/platform/" + action

async function post(action: string, cookie: string, body: object, status = 200) {
  const response = await POST(
    new Request(url(action), { method: "POST", headers: headers(cookie), body: JSON.stringify(body) }),
    params(action),
  )
  const result = await response.json()
  assert.equal(response.status, status, JSON.stringify(result))
  return result
}
async function workspace(cookie: string, query: Record<string, string> = {}): Promise<Workspace> {
  const request = new Request(url("workspace") + "?" + new URLSearchParams(query), {
    headers: headers(cookie),
  })
  return (await GET(request, params("workspace"))).json()
}
async function signIn(email: string) {
  const body = JSON.stringify({ email, password: demoPassword })
  const response = await auth(
    new Request(base + "/api/auth/sign-in/email", { method: "POST", headers: headers(), body }),
  )
  assert.equal(response.status, 200)
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ")
}
/** Invites an owner and accepts on their behalf. */
async function owner(admin: string, email: string, target: object, action = "invite") {
  const invitation = await post(action, admin, { ...agency, email, role: "owner", ...target })
  const token = new URL(invitation.url).searchParams.get("invite")
  await post("accept", "", { token, name: "New Owner", password: demoPassword })
  const cookie = await signIn(email)
  return { cookie, clientId: invitation.clientId as string, id: (await workspace(cookie)).user.id }
}
const orders = (storeId: string) =>
  withAdmin(
    async (tx) =>
      (
        await tx.query<{ id: string; total: number; ordered_at: Date }>(
          "select id,total,ordered_at from orders where store_id=$1 order by id",
          [storeId],
        )
      ).rows,
  )

let admin = ""
before(async () => {
  for (const name of [
    "DATABASE_URL",
    "DARKLABS_EBAY_DIR",
    "DARKLABS_EBAY_KEY",
    "SMTP_URL",
    "SMTP_FROM",
    "BETTER_AUTH_SECRET",
  ])
    delete process.env[name]
  Object.assign(process.env, { DARKLABS_DEMO: "1", PGLITE_DIR: "memory://", BETTER_AUTH_URL: base })
  await workspace("")
  admin = await signIn("admin@darklabs.test")
})
after(closeDb)

test("only the owner of a business can connect its store, even to sample orders", async () => {
  const form = { ...agency, clientId: "form", storeId: "forma-uk" }
  for (const role of ["admin", "operator", "viewer", "other"])
    await post("demo-connect", await signIn(role + "@darklabs.test"), form, 403)
  const sam = await signIn("owner@darklabs.test")
  // Another client's store reads as missing, so the reply doesn't reveal that it exists.
  await post("demo-connect", sam, { ...form, storeId: "north-uk" }, 404)
  await post("demo-connect", sam, { ...form, clientId: "north", storeId: "north-uk" }, 403)
  await post("demo-connect", sam, { ...form, agencyId: "harbour" }, 404)
  await post("demo-connect", "", form, 401)
})

test("a first import shows progress, stays inside eBay's window and leaves profit incomplete", async () => {
  const { cookie, clientId, id } = await owner(
    admin,
    "willow@example.org",
    { name: "Willow Workshop" },
    "client",
  )
  const scope = { ...agency, clientId }
  await assert.rejects(connectSample(id, scope, 0), { status: 403 })
  await post("confirm", cookie, { ...scope, name: "Willow Workshop" })
  const others = await workspace(admin)
  const { storeId, imported } = await connectSample(id, scope, 0)
  const [started] = (await workspace(cookie, scope)).stores
  assert.equal(started.status, "importing")
  assert.equal(started.last_synced_at, null)
  await assert.rejects(connectSample(id, { ...scope, storeId }, 0), { status: 409 })
  await imported
  const done = await workspace(cookie, scope)
  assert.equal(done.stores.length, 1)
  assert.deepEqual([done.stores[0].status, done.stores[0].progress], ["connected", 100])
  const { totals } = done.dashboard!
  assert.ok(totals.orders > 50)
  assert.equal(totals.withFees, totals.orders)
  assert.equal(totals.costed, 0)
  assert.equal(totals.costs, null)
  assert.equal(totals.profit, null)
  const saved = await orders(storeId)
  assert.ok(saved.every((o) => +new Date(o.ordered_at) > Date.now() - 89.01 * 86400000))

  // Once staff add every cost, the same orders have a profit.
  for (const { sku } of (await workspace(admin, scope)).dashboard!.products)
    await post("cost", admin, { ...scope, storeId, sku, cost: 500 })
  const priced = (await workspace(cookie, scope)).dashboard!.totals
  assert.equal(priced.orders, totals.orders)
  assert.equal(priced.sales, totals.sales)
  assert.notEqual(priced.profit, null)

  const after = await workspace(admin)
  for (const { id, name, status } of others.stores)
    assert.deepEqual(
      after.stores.filter((s) => s.id === id).map((s) => [s.name, s.status]),
      [[name, status]],
    )
})

test("reconnecting adds what was missed and leaves the store and its history in place", async () => {
  const { cookie, id } = await owner(admin, "orbit@example.org", { clientId: "orbit" })
  const scope = { ...agency, clientId: "orbit" }
  const [store] = (await workspace(cookie, scope)).stores
  assert.equal(store.status, "reconnect")
  const before = await orders(store.id)
  const { storeId, imported } = await connectSample(id, { ...scope, storeId: store.id }, 0)
  assert.equal(storeId, store.id)
  await imported
  const stores = (await workspace(cookie, scope)).stores
  assert.deepEqual(
    stores.map((s) => [s.id, s.status]),
    [[store.id, "connected"]],
  )
  const now = await orders(store.id)
  const kept = new Map(now.map((o) => [o.id, o.total]))
  for (const o of before) assert.equal(kept.get(o.id), o.total)
  const known = new Set(before.map((o) => o.id))
  for (const o of now)
    if (!known.has(o.id)) assert.ok(+new Date(o.ordered_at) > +new Date(store.last_synced_at!))
})

test("the seller level is read only while its owner allows it", async () => {
  const { cookie, clientId, id } = await owner(admin, "fern@example.org", { name: "Fern & Fold" }, "client")
  const scope = { ...agency, clientId }
  await post("confirm", cookie, { ...scope, name: "Fern & Fold" })
  const levels = (storeId: string) =>
    withAdmin(
      async (tx) =>
        (
          await tx.query<{ allowed: boolean; feed: string; state: string; level: string | null }>(
            `select s.can_analyse allowed,h.feed,h.state,h.profile->>'level' as level
             from stores s left join health_snapshots h on h.store_id=s.id and h.feed<>'feedback'
             where s.id=$1 order by h.feed`,
            [storeId],
          )
        ).rows,
    )
  const first = await connectSample(id, { ...scope, analytics: true }, 0)
  await first.imported
  assert.deepEqual(await levels(first.storeId), [
    { allowed: true, feed: "current", state: "ok", level: "ABOVE_STANDARD" },
    { allowed: true, feed: "projected", state: "ok", level: "TOP_RATED" },
  ])
  await (
    await connectSample(id, { ...scope, storeId: first.storeId }, 0)
  ).imported
  assert.deepEqual(await levels(first.storeId), [
    { allowed: false, feed: "current", state: "consent", level: null },
    { allowed: false, feed: "projected", state: "consent", level: null },
  ])
})

test("a live installation has no sample connection", async () => {
  process.env.DARKLABS_DEMO = "0"
  try {
    await assert.rejects(connectSample("anyone", { ...agency, clientId: "form" }, 0), { status: 404 })
  } finally {
    process.env.DARKLABS_DEMO = "1"
  }
})
