import { strict as assert } from "node:assert"
import { generateKeyPairSync, randomBytes, sign, verify } from "node:crypto"
import { test } from "node:test"
import { PgBoss } from "pg-boss"
import { fromPglite } from "pg-boss/dist/adapters/pglite.js"
import { authDatabase, closeDb, initDb, withAdmin, withStore } from "../db"
import { reconcile, saveFinance } from "./data"
import { ebayDeletion, finishEbay, startEbay } from "./index"
import { financeHeaders, hash, open, seal } from "./protocol"
import { normaliseOrder, pennies } from "./normalise"
import { dueJobs, runJob, type Job } from "./sync"
import { configureQueues, dispatch, pollAndRecord } from "./queue"

const order = {
  orderId: "100",
  creationDate: "2026-01-10T00:00:00Z",
  orderFulfillmentStatus: "FULFILLED",
  orderPaymentStatus: "PAID",
  buyer: { email: "never-persist@example.test" },
  pricingSummary: { total: { currency: "GBP", value: "19.99" } },
  lineItems: [
    { sku: "P1", title: "Product", quantity: 2, lineItemCost: { currency: "GBP", value: "19.99" } },
  ],
}

test("eBay import rejects unsupported money and strips buyer identities", () => {
  assert.equal(pennies({ currency: "GBP", value: "18.10" }), 1810)
  assert.throws(() => pennies({ currency: "GBP", value: "18.101" }))
  assert.throws(() => pennies({ currency: "EUR", value: "18.10" }))
  assert.doesNotMatch(JSON.stringify(normaliseOrder(order)), /buyer|never-persist/)
  const item = {
    ...order.lineItems[0],
    refunds: [{ amount: { currency: "GBP", value: "3.90" }, refundDate: order.creationDate }],
  }
  assert.equal(normaliseOrder({ ...order, lineItems: [item] }).refund, 390)
})

test("owner consent, queue isolation, finance coverage, retries and seller deletion", async (t) => {
  // An isolated PostgreSQL engine and mocked network. Never operate on a configured database.
  const previous = { ...process.env }
  const originalFetch = globalThis.fetch
  delete process.env.DATABASE_URL
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  await initDb()
  t.after(async () => {
    globalThis.fetch = originalFetch
    await closeDb()
    for (const k of Object.keys(process.env)) if (!(k in previous)) delete process.env[k]
    Object.assign(process.env, previous)
  })
  const signing = generateKeyPairSync("ed25519")
  const notification = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  const endpoint = "https://portal.example.test/api/ebay/deletion"
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://unused.invalid",
    EBAY_ENV: "sandbox",
    EBAY_CLIENT_ID: "example",
    EBAY_CLIENT_SECRET: "example",
    EBAY_RUNAME: "demo-ru",
    EBAY_TOKEN_KEY: randomBytes(32).toString("base64"),
    EBAY_SIGNING_KEY_JWE: "sample-jwe",
    EBAY_SIGNING_PRIVATE_KEY: signing.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    EBAY_DELETION_TOKEN: "a".repeat(40),
    EBAY_DELETION_URL: endpoint,
  })
  const url = new URL("https://apiz.sandbox.ebay.com/sell/finances/v1/transaction?limit=1")
  const headers = financeHeaders(url)
  const input = [
    '"x-ebay-signature-key": sample-jwe',
    '"@method": GET',
    '"@path": /sell/finances/v1/transaction',
    '"@authority": apiz.sandbox.ebay.com',
    '"@signature-params": ' + headers["Signature-Input"].slice(5),
  ].join("\n")
  assert.ok(
    verify(
      null,
      Buffer.from(input),
      signing.publicKey,
      Buffer.from(headers.Signature.slice(6, -1), "base64"),
    ),
  )

  let throttle = false,
    refund = false,
    revoked = false
  let calls = 0,
    refreshCount = 0,
    keyCalls = 0
  let inconsistent = false,
    denyAccess = false
  globalThis.fetch = async (raw, init) => {
    calls++
    const target = new URL(String(raw))
    assert.match(target.host, /^apiz?\.sandbox\.ebay\.com$/)
    if (target.pathname.endsWith("/token")) {
      if ((init?.body as URLSearchParams)?.get("grant_type") === "refresh_token") refreshCount++
      if (revoked) return Response.json({ error: "invalid_grant" }, { status: 400 })
      return Response.json({ access_token: "access", refresh_token: "secret-grant", expires_in: 7200 })
    }
    if (target.pathname.endsWith("/user")) return Response.json({ userId: "seller1", username: "Store A" })
    if (target.pathname.endsWith("/public_key/k1")) {
      keyCalls++
      return Response.json({
        key: notification.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
      })
    }
    if (target.pathname.endsWith("/order")) {
      if (revoked || denyAccess) return new Response(null, { status: 401 })
      if (throttle) return new Response(null, { status: 429, headers: { "Retry-After": "3600" } })
      const row = refund
        ? {
            ...order,
            orderPaymentStatus: "PARTIALLY_REFUNDED",
            paymentSummary: {
              refunds: [{ refundStatus: "REFUNDED", amount: { currency: "GBP", value: "3.00" } }],
            },
          }
        : order
      return Response.json({ total: 1, orders: [row] })
    }
    if (target.pathname.endsWith("/inventory_item")) {
      assert.equal(new Headers(init?.headers).get("Accept-Language"), "en-GB")
      const offset = target.searchParams.get("offset")
      assert.ok(offset === "0" || offset === "2")
      return Response.json({
        total: inconsistent && offset === "2" ? 2 : 3,
        ...(offset === "0"
          ? { next: "https://api.sandbox.ebay.com/sell/inventory/v1/inventory_item?offset=2" }
          : {}),
        inventoryItems: (offset === "0" ? ["P0", "P1"] : ["P2"]).map((sku) => ({
          sku,
          availability: { shipToLocationAvailability: { quantity: 3 } },
        })),
      })
    }
    assert.ok(new Headers(init?.headers).get("Signature"))
    const sale = {
      transactionId: "sale1",
      orderId: "100",
      transactionType: "SALE",
      transactionDate: order.creationDate,
      amount: { currency: "GBP", value: "17.99" },
      totalFeeAmount: { currency: "GBP", value: "2.00" },
      bookingEntry: "CREDIT",
    }
    const entries = [sale]
    if (refund)
      entries.push({
        ...sale,
        transactionId: "refund1",
        transactionType: "REFUND",
        amount: { currency: "GBP", value: "2.70" },
        totalFeeAmount: { currency: "GBP", value: "0.30" },
        bookingEntry: "DEBIT",
      })
    return Response.json({ total: entries.length, transactions: entries })
  }
  const db = (sql: string, params: unknown[] = []) => withAdmin((tx) => tx.query(sql, params))
  await db("INSERT INTO agencies(id,name) VALUES ('a','Agency')")
  await db(
    "INSERT INTO clients(id,name,agency_id,business_confirmed) VALUES ('c','Client','a',true),('b','Other','a',true)",
  )
  await db(
    `INSERT INTO "user" (id,name,email) VALUES ('u','Owner','u@example.test'),('v','Viewer','v@example.test')`,
  )
  await db(
    `INSERT INTO memberships(agency_id,client_id,user_id,role) VALUES ('a','c','u','owner'),('a','c','v','viewer')`,
  )
  await assert.rejects(startEbay("v", "c"), /owner/)
  await assert.rejects(startEbay("u", "b"), /owner/)
  const older = new URL(await startEbay("u", "c")).searchParams
  older.set("code", "stale")
  const params = new URL(await startEbay("u", "c")).searchParams
  await assert.rejects(finishEbay("u", older), /expired/)
  params.set("code", "grant-code")
  await assert.rejects(finishEbay("v", params), /expired/)
  assert.equal(calls, 0)
  const { storeId } = await finishEbay("u", params)
  await assert.rejects(finishEbay("u", params), /expired/)
  const duplicate = new URL(await startEbay("u", "c")).searchParams
  duplicate.set("code", "another-code")
  await assert.rejects(finishEbay("u", duplicate), /already/)
  const engine = await authDatabase()
  assert.equal(engine.kind, "embedded")
  const boss = new PgBoss({ db: fromPglite(engine.db), backend: "pglite", supervise: false, schedule: false })
  await boss.start()
  const { queue } = await configureQueues(boss, "sandbox")
  await assert.rejects(pollAndRecord(boss, queue, "sandbox", AbortSignal.abort()))
  assert.equal((await db("SELECT * FROM worker_heartbeat")).rowCount, 0)
  await pollAndRecord(boss, queue, "sandbox")
  assert.equal((await db("SELECT * FROM worker_heartbeat WHERE environment='sandbox'")).rowCount, 1)
  await dispatch(boss, queue)
  const jobs = (await boss.fetch<Job>(queue, { batchSize: 10 })).map((row) => row.data)
  await boss.stop()
  assert.equal(jobs.length, new Set(jobs.map((job) => job.kind)).size)
  assert.doesNotMatch(JSON.stringify(jobs), /secret-grant|access|tokens/)
  const orders = jobs.find((j) => j.kind === "orders")!
  const finance = jobs.find((j) => j.kind === "finance")!
  const listings = jobs.find((j) => j.kind === "listings")!
  assert.equal(orders.store_id, storeId)
  const encrypted = (await db("SELECT tokens FROM connections")).rows[0].tokens
  assert.doesNotMatch(encrypted, /secret-grant/)
  assert.equal(open(orders, encrypted).refresh, "secret-grant")
  assert.throws(() => open(orders, encrypted + ".extra"))
  assert.throws(() => open({ ...orders, store_id: "other" }, encrypted))
  assert.throws(() => open({ ...orders, client_id: "b" }, seal(orders, open(orders, encrypted))))
  const before = calls
  await assert.rejects(runJob(orders, AbortSignal.abort()))
  await runJob({ ...orders, revision: "2000-01-01T00:00:00Z" })
  await runJob({ ...orders, client_id: "b" })
  assert.equal(calls, before)
  await runJob(listings)
  assert.equal((await db("SELECT id FROM listings")).rows.length, 3)
  inconsistent = true
  await runJob(listings)
  assert.equal((await db("SELECT * FROM sync_history WHERE kind='listings' AND status='failed'")).rowCount, 1)
  assert.equal((await db("SELECT id FROM listings")).rows.length, 3)
  inconsistent = false
  await db("UPDATE sync_history SET retry_at=now()-interval '1 minute' WHERE kind='listings'")
  const expired = seal(orders, { ...open(orders, encrypted), expires: 0 })
  await db("UPDATE connections SET tokens=$1", [expired])
  await Promise.all([runJob(orders), runJob(listings)])
  assert.equal(refreshCount, 1, "concurrent feeds should share a single refresh")
  await db(
    "INSERT INTO sync_history(agency_id,client_id,store_id,kind,status) VALUES('a','c',$1,'orders','running')",
    [storeId],
  )
  const busyCalls = calls
  await runJob(orders)
  assert.equal(calls, busyCalls, "a running feed must hold an exclusive lease")
  await db("UPDATE sync_history SET started_at=now()-interval '31 minutes' WHERE status='running'")
  await runJob(orders)
  await runJob(orders)
  await runJob(finance)
  await runJob(finance)
  assert.equal((await db("SELECT id FROM order_items")).rows.length, 1)
  assert.equal((await db("SELECT id FROM finance_transactions")).rows.length, 1)
  const current = async () => (await db("SELECT * FROM orders")).rows[0]
  assert.equal((await current()).reconciled_at, null)
  assert.equal((await current()).fee, 200)
  await db("INSERT INTO costs (agency_id,client_id,store_id,sku,unit_cost) VALUES ('a','c',$1,'P1',300)", [
    storeId,
  ])
  await runJob({ ...orders, kind: "reconcile" })
  assert.equal((await current()).cost, 600)
  assert.ok((await current()).reconciled_at)
  await db("UPDATE costs SET unit_cost=320 WHERE sku='P1'")
  await withStore("a", "c", storeId, (tx) => reconcile(tx, orders, "P2"))
  assert.equal((await current()).cost, 600)
  await withStore("a", "c", storeId, (tx) => reconcile(tx, orders, "P1"))
  assert.equal((await current()).cost, 640)
  await runJob(orders)
  assert.ok((await current()).reconciled_at)
  refund = true
  await runJob(orders)
  assert.equal((await current()).reconciled_at, null)
  await runJob(finance)
  assert.equal((await current()).refund, 300)
  assert.equal((await current()).fee, 170)
  assert.ok((await current()).reconciled_at)
  await withStore("a", "c", storeId, (tx) =>
    saveFinance(tx, orders, [
      {
        transaction_id: "sale1",
        kind: "SALE",
        order_ref: "reassigned",
        amount: 1999,
        fee: 200,
        occurred_at: order.creationDate,
      },
    ]),
  )
  assert.equal((await current()).reconciled_at, null, "corrected postings invalidate the original order")
  await runJob(finance)
  assert.ok((await current()).reconciled_at)
  throttle = true
  await runJob(orders)
  assert.ok(!(await dueJobs(Date.now() + 30 * 60_000)).some((j) => j.kind === "orders"))
  const retryCalls = calls
  await runJob(orders)
  assert.equal(calls, retryCalls, "an already queued replay respects the latest retry deadline")
  await db("UPDATE sync_history SET retry_at=now()-interval '1 minute' WHERE kind='orders'")
  throttle = false
  denyAccess = true
  await runJob(orders)
  assert.equal((await db("SELECT status FROM stores")).rows[0].status, "connected")
  await db("UPDATE sync_history SET retry_at=now()-interval '1 minute' WHERE kind='orders'")
  denyAccess = false
  revoked = true
  await runJob(orders)
  assert.equal((await db("SELECT status FROM stores")).rows[0].status, "reconnect")
  assert.equal((await dueJobs()).length, 0)
  revoked = false
  const savedJwe = process.env.EBAY_SIGNING_KEY_JWE!
  delete process.env.EBAY_SIGNING_KEY_JWE
  const unsigned = new URL(await startEbay("u", "c", storeId)).searchParams
  assert.ok(!unsigned.get("scope")?.includes("sell.finances"))
  unsigned.set("code", "without-finance")
  process.env.EBAY_SIGNING_KEY_JWE = savedJwe
  await finishEbay("u", unsigned)
  const priorConsent = (await dueJobs()).find((j) => j.kind === "finance")!
  const noFinance = open(priorConsent, (await db("select tokens from connections")).rows[0].tokens)
  assert.equal(noFinance.finance, false, "keys enabled during approval cannot change requested scopes")
  assert.equal(noFinance.analytics, false)
  assert.equal(noFinance.publishing, false)
  await db("update connections set tokens=$1", [seal(priorConsent, { ...noFinance, expires: 0 })])
  const beforeFinance = calls
  delete process.env.EBAY_SIGNING_KEY_JWE
  const due = await dueJobs()
  assert.ok(!due.some((j) => j.kind === "finance"))
  assert.ok(due.some((j) => j.kind === "orders") && due.some((j) => j.kind === "listings"))
  await runJob(priorConsent)
  assert.equal(calls, beforeFinance, "missing signing keys must not refresh access")
  process.env.EBAY_SIGNING_KEY_JWE = savedJwe
  await runJob(priorConsent)
  await runJob(priorConsent)
  assert.equal(calls, beforeFinance, "refresh cannot add missing finance scope")
  const paused = await db(
    "select retry_at from sync_history where kind='finance' and status='consent_required'",
  )
  assert.equal(paused.rowCount, 1)
  assert.equal(paused.rows[0].retry_at, null)
  assert.ok(!(await dueJobs(Date.now() + 7 * 86400000)).some((j) => j.kind === "finance"))
  assert.ok((await dueJobs()).some((j) => j.kind === "orders"))
  const again = new URL(await startEbay("u", "c", storeId, { analytics: true, publishing: true }))
    .searchParams
  assert.ok(again.get("scope")?.includes("sell.analytics.readonly"))
  assert.ok(again.get("scope")?.includes("sell.inventory"))
  assert.ok(!again.get("scope")?.includes("sell.inventory.readonly"))
  assert.ok(again.get("scope")?.includes("sell.finances"))
  again.set("code", "new-grant")
  await finishEbay("u", again)
  assert.deepEqual((await db("select can_analyse,can_publish from stores where id=$1", [storeId])).rows[0], {
    can_analyse: true,
    can_publish: true,
  })
  assert.ok((await dueJobs()).some((j) => j.kind === "finance" && j.revision !== priorConsent.revision))
  const afterConsent = calls
  await runJob(orders)
  assert.equal(calls, afterConsent, "a stale queued job must not touch the new grant")
  const resumed = (await dueJobs()).find((j) => j.kind === "orders")!
  assert.notEqual(resumed.revision, orders.revision)
  const stop = new AbortController()
  const mock = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    stop.abort()
    assert.equal(init?.signal?.aborted, true)
    return mock(input, init)
  }
  await runJob(resumed, stop.signal)
  globalThis.fetch = mock
  const interrupted = (
    await db(
      "SELECT status,error,retry_at FROM sync_history WHERE kind='orders' ORDER BY started_at DESC LIMIT 1",
    )
  ).rows[0]
  assert.equal(interrupted.status, "failed")
  assert.match(interrupted.error, /interrupted/)
  assert.ok(interrupted.retry_at)
  const challenge = await ebayDeletion(new Request(endpoint + "?challenge_code=code"))
  assert.deepEqual(await challenge.json(), { challengeResponse: hash("code" + "a".repeat(40) + endpoint) })
  const body = JSON.stringify({
    metadata: { topic: "MARKETPLACE_ACCOUNT_DELETION" },
    notification: { notificationId: "signed-event-001", data: { userId: "seller1" } },
  })
  const signature = sign("sha256", Buffer.from(body), notification.privateKey).toString("base64")
  const encoded = Buffer.from(JSON.stringify({ kid: "k1", digest: "SHA256", signature })).toString("base64")
  const post = (payload: string) =>
    ebayDeletion(
      new Request(endpoint, { method: "POST", body: payload, headers: { "x-ebay-signature": encoded } }),
    )
  assert.equal((await post("invalid")).status, 400)
  assert.equal((await post("x".repeat(65_537))).status, 413)
  assert.equal(keyCalls, 0)
  const invalid = await Promise.all([post(body + " "), post(body + "  ")])
  assert.deepEqual(
    invalid.map((r) => r.status),
    [412, 412],
  )
  assert.equal(keyCalls, 1)
  assert.equal((await db("SELECT * FROM ebay_deletion_receipts")).rowCount, 0)
  assert.equal((await db("SELECT id FROM stores")).rows.length, 1)
  assert.equal((await post(body)).status, 204)
  await db(
    "INSERT INTO stores(agency_id,client_id,name,seller_id) VALUES('a','c','Later connection','sandbox:seller1')",
  )
  assert.equal((await post(body)).status, 204)
  assert.equal((await db("SELECT * FROM stores")).rowCount, 1, "replays must not erase a later connection")
  assert.equal((await db("SELECT * FROM ebay_deletion_receipts")).rowCount, 1)
  assert.equal((await db("SELECT id FROM orders")).rows.length, 0)
  assert.equal((await db("SELECT id FROM connections")).rows.length, 0)
  assert.equal((await db("SELECT id FROM clients")).rows.length, 2)
})
