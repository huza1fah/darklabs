import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { closeDb, withAdmin, withStore, withUser } from "../db"
import { access } from "../lib/server"
import { saveOrders } from "./data"
import { normaliseOrder } from "./normalise"
import { accountHealth, fetchHealth, saveHealth, type HealthPage } from "./health"
import { scopeRoot } from "./protocol"

const original = globalThis.fetch
const store = { agency_id: "a", client_id: "c", store_id: "s" }
const ids = { agencyId: "a", clientId: "c", storeId: "s" }
const actors = ["operator", "owner", "viewer", "other"]
const today = new Date().toISOString().slice(0, 10)
const manual = {
  ...ids,
  operation: "record",
  kind: "return",
  reference: "A123",
  occurred: "2026-01-01",
  due: "2026-01-02",
}
before(async () => {
  delete process.env.DATABASE_URL
  Object.assign(process.env, {
    PGLITE_DIR: "memory://",
    DARKLABS_DEMO: "1",
    EBAY_ENV: "sandbox",
    EBAY_CLIENT_ID: "fixture",
    EBAY_CLIENT_SECRET: "test-value",
    EBAY_RUNAME: "fixture",
    EBAY_TOKEN_KEY: Buffer.alloc(32, 12).toString("base64"),
  })
  globalThis.fetch = async () => {
    throw new Error("Unexpected request")
  }
  await withAdmin(async (tx) => {
    for (const id of actors)
      await tx.query('insert into "user"(id,name,email) values ($1,$1,$2)', [id, id + "@example.org"])
    await tx.query("insert into agencies(id,name) values ('a','Agency')")
    await tx.query("insert into clients(agency_id,id,name) values ('a','c','Local'),('a','other','Other')")
    await tx.query(`insert into memberships(agency_id,client_id,user_id,role)
      values ('a','c','operator','operator'),('a','c','owner','owner'),('a','c','viewer','viewer'),
      ('a','other','other','operator')`)
    await tx.query(`insert into stores(agency_id,client_id,id,name,seller_id,status)
      values ('a','c','s','Example','sandbox:seller_123','connected'),('a','other','alt','Other','sandbox:other','connected')`)
  })
})
after(async () => {
  globalThis.fetch = original
  await closeDb()
})

const actor = (id: string) => ({ id, name: id, email: id + "@example.org" })
const write = (form: Record<string, unknown>, user = "operator") =>
  withUser(user, async (tx) => accountHealth(tx, await access(tx, actor(user), "a", "c", "s"), form))
const read = (queue: string, history = "open", user = "owner") =>
  withUser(
    user,
    async (tx) =>
      accountHealth(
        tx,
        await access(tx, actor(user), "a"),
        new URLSearchParams({ queue, history }),
      ) as Promise<HealthPage>,
  )
const save = (batch: Awaited<ReturnType<typeof fetchHealth>>) =>
  withStore("a", "c", "s", (tx) => saveHealth(tx, store, batch))

test("uses the earliest remaining eBay ship-by time and separates refunds, flags and confirmed cases", async () => {
  const money = { value: "4.00", currency: "GBP" }
  const line = (hours: number, done = false) => ({
    title: "Lamp",
    lineItemCost: money,
    quantity: 1,
    lineItemFulfillmentStatus: done ? "FULFILLED" : "NOT_STARTED",
    lineItemFulfillmentInstructions: { shipByDate: new Date(Date.now() + hours * 3600000).toISOString() },
  })
  const base = {
    orderId: "late",
    creationDate: new Date(Date.now() - 86400000).toISOString(),
    orderPaymentStatus: "PAID",
    orderFulfillmentStatus: "IN_PROGRESS",
    pricingSummary: { total: money },
    lineItems: [line(-2, true), line(3), line(-1)],
  }
  const late = normaliseOrder(base)
  assert.equal(late.ship_by, base.lineItems[2].lineItemFulfillmentInstructions.shipByDate)
  await withStore("a", "c", "s", (tx) =>
    saveOrders(tx, store, [
      late,
      normaliseOrder({ ...base, orderId: "soon", lineItems: [line(-2, true), line(3)] }),
      normaliseOrder({ ...base, orderId: "done", orderFulfillmentStatus: "FULFILLED" }),
      normaliseOrder({
        ...base,
        orderId: "no-date",
        lineItems: [{ title: "No date", quantity: 1, lineItemCost: money }],
      }),
      normaliseOrder({ ...base, orderId: "refund", orderPaymentStatus: "FULLY_REFUNDED" }),
      normaliseOrder({ ...base, orderId: "check", cancelStatus: { cancelState: "CANCEL_REQUESTED" } }),
      normaliseOrder({ ...base, orderId: "cancelled", cancelStatus: { cancelState: "CANCELED" } }),
    ]),
  )
  const r = await read("dispatch")
  assert.equal(r.orders.late, 1)
  assert.equal(r.orders.soon, 1)
  assert.equal(r.orders.undated, 1)
  assert.equal(r.orders.dispatch, 3)
  assert.deepEqual(
    r.rows.map((x) => x.reference),
    ["late", "soon", "no-date"],
  )
  assert.equal((await read("refund")).rows[0].refund, 400)
  assert.equal((await read("review")).rows[0].reference, "check")
  assert.equal(r.cases.returns, 0)
  assert.equal(r.cases.disputes, 0)
  await withStore("a", "c", "s", (tx) =>
    saveOrders(tx, store, [normaliseOrder({ ...base, orderFulfillmentStatus: "FULFILLED" })]),
  )
  assert.equal((await read("dispatch")).orders.late, 0)
})

test("case tracking restricts writes to assigned staff and catches stale reviews", async () => {
  await assert.rejects(read("feedback", "open", "viewer"), /access/)
  await assert.rejects(write(manual, "owner"), /access/)
  await assert.rejects(write({ ...manual, storeId: "alt" }), /access/)
  await assert.rejects(write({ ...manual, reference: "buyer@example.org" }))
  await assert.rejects(write({ ...manual, due: "2025-01-01" }), /deadline/)
  await write(manual)
  await assert.rejects(write(manual), /already exists/)
  await write({ ...manual, kind: "dispute", reference: "D-2" })
  const r = await read("return")
  assert.equal(r.cases.returns, 1)
  assert.equal(r.cases.disputes, 1)
  assert.equal(r.cases.overdue, 2)
  assert.equal((await read("return", "open", "other")).rows.length, 0)
  const form = { ...ids, operation: "review", id: r.rows[0].id, version: r.rows[0].version, resolved: true }
  await write(form)
  await assert.rejects(write(form), /changed/)
  assert.equal((await read("return")).rows.length, 0)
  const closed = await read("return", "closed")
  assert.equal(closed.rows.length, 1)
  await write({ ...form, version: closed.rows[0].version, resolved: false })
  assert.equal((await read("return")).rows.length, 1)
  assert.equal(
    (await withUser("owner", (tx) => tx.query("update health_events set resolved_at=now()"))).rowCount,
    0,
  )
  assert.equal(
    (await withStore("a", "c", "s", (tx) => tx.query("select * from health_events where kind='return'")))
      .rowCount,
    0,
  )
  assert.ok(
    (
      await withAdmin((tx) =>
        tx.query("select id from audit_log where entity='health_events' and actor_id='operator'"),
      )
    ).rowCount >= 4,
  )
})

test("feedback and analytics synchronize independently and keep only whitelisted data", async () => {
  const seller = { access: "seller-only", analytics: true }
  let scenario = "initial"
  const requests: URL[] = []
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input)),
      headers = new Headers(init?.headers)
    requests.push(url)
    if (url.pathname === "/commerce/identity/v1/user") {
      assert.equal(url.origin, "https://apiz.sandbox.ebay.com")
      assert.equal(headers.get("authorization"), "Bearer seller-only")
      return Response.json({
        userId: scenario === "mismatch" ? "other" : "seller_123",
        username: "verified-name",
      })
    }
    assert.equal(url.origin, "https://api.sandbox.ebay.com")
    if (url.pathname.includes("/oauth2/token")) {
      assert.equal((init?.body as URLSearchParams).get("scope"), scopeRoot + "/commerce.feedback.readonly")
      assert.equal((init?.body as URLSearchParams).get("grant_type"), "client_credentials")
      if (scenario === "blocked") return Response.json({ message: "secret-body" }, { status: 403 })
      return Response.json({ access_token: "app-only", expires_in: 7200 })
    }
    if (url.pathname === "/commerce/feedback/v1/feedback") {
      assert.equal(headers.get("authorization"), "Bearer app-only")
      assert.equal(url.searchParams.get("user_id"), "verified-name")
      assert.equal(url.searchParams.get("feedback_type"), "FEEDBACK_RECEIVED")
      assert.equal(url.searchParams.get("filter"), "commentType:NEGATIVE,period:30,role:BUYER")
      const offset = Number(url.searchParams.get("offset"))
      const common = {
        commentType: "NEGATIVE",
        feedbackComment: { commentText: "PII-text", state: "ENTERED" },
        providerUserDetail: { userId: "buyer-alias", role: "BUYER" },
      }
      const entries =
        scenario === "empty"
          ? []
          : offset === 0
            ? [
                { ...common, feedbackId: "f1" },
                { ...common, feedbackId: "hidden", feedbackState: "HIDDEN" },
              ]
            : [
                {
                  ...common,
                  feedbackId: scenario === "duplicate" ? "f1" : "f2",
                  feedbackEnteredDate: today + "T00:00:00.000Z",
                },
              ]
      return Response.json({
        feedbackEntries: entries,
        pagination: { offset, count: entries.length, limit: 2 },
      })
    }
    assert.equal(headers.get("authorization"), "Bearer seller-only")
    assert.ok(url.pathname.startsWith("/sell/analytics/v1/seller_standards_profile/PROGRAM_UK/"))
    if (url.pathname.endsWith("PROJECTED")) return Response.json({ message: "secret-body" }, { status: 429 })
    return Response.json({
      standardsLevel: "BELOW_STANDARD",
      privateData: "PII-text",
      metrics: [
        {
          metricKey: "LATE_SHIPMENT",
          name: "Late shipments",
          value: { numerator: 3, denominator: 16 },
          level: "BELOW_STANDARD",
        },
      ],
    })
  }
  const initial = await fetchHealth(store, { ...seller, analytics: false })
  assert.equal(requests.length, 4)
  assert.equal(initial.current.state, "consent")
  assert.equal(initial.feedback.state, "ok")
  assert.doesNotMatch(JSON.stringify(initial), /PII-text|buyer-alias|app-only|hidden/)
  await save(initial)
  const feedback = await read("feedback")
  assert.equal(feedback.cases.feedback, 2)
  assert.equal(feedback.rows.find((x) => x.reference === "f1")?.first_seen_only, true)
  const id = feedback.rows[0].id
  await write({ ...ids, operation: "review", id, version: feedback.rows[0].version, resolved: true })
  await save(initial)
  assert.equal((await read("feedback")).cases.feedback, 1)
  scenario = "blocked"
  await save(await fetchHealth(store, seller))
  const page = await read("feedback")
  assert.equal(page.snapshots.find((s) => s.feed === "feedback")?.state, "permissions")
  assert.equal(page.snapshots.find((s) => s.feed === "projected")?.state, "limited")
  assert.equal(page.snapshots.find((s) => s.feed === "current")?.profile?.metrics[0].value, "3 / 16")
  assert.equal(page.cases.feedback, 1)
  assert.doesNotMatch(JSON.stringify(page), /secret-body|seller-only|buyer-alias|PII-text/)
  assert.equal((await read("feedback", "open", "other")).snapshots.length, 0)
  scenario = "duplicate"
  const partial = await fetchHealth(store, seller)
  assert.equal(partial.feedback.state, "unavailable")
  await save(partial)
  assert.equal((await read("feedback")).cases.feedback, 1)
  await write({ ...ids, operation: "record", kind: "feedback", reference: "manual123", occurred: today })
  scenario = "empty"
  await save(await fetchHealth(store, seller))
  const remaining = await read("feedback")
  assert.deepEqual(
    remaining.rows.map((x) => x.reference),
    ["manual123"],
  )
  assert.equal((await read("feedback", "closed")).rows.length, 2)
  scenario = "mismatch"
  const count = requests.length
  assert.equal((await fetchHealth(store, { ...seller, analytics: false })).feedback.state, "permissions")
  assert.equal(requests.length, count + 1, "Unexpected identity must stop before any feedback lookup")
  await assert.rejects(fetchHealth(store, seller, AbortSignal.abort()), /abort/i)
})
