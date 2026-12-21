import { after, before, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { closeDb, withAdmin, withUser, type Tx } from "../db"
import { access, type Access } from "../lib/server"
import { listingReview, type ListingPage } from "../lib/listing-review"
import { open, seal, scopeRoot, type Tokens } from "./protocol"
import { publishListing, replacement } from "./publish"
import { runJob } from "./sync"

const sku = "Lamp / 1?#UK"
const source = {
  title: "Desk lamp",
  description: "Ceramic base",
  condition: "USED_EXCELLENT",
  aspects: { Material: ["Ceramic"], Colour: ["Blue"] },
}
const improved = { title: "Blue ceramic desk lamp", description: "Blue ceramic base for desk use." }
const edit = { sku, before: source, after: improved }
const writable = {
  availability: {
    shipToLocationAvailability: {
      quantity: 7,
      availabilityDistributions: [{ merchantLocationKey: "main", quantity: 7 }],
    },
  },
  condition: source.condition,
  conditionDescription: "Unboxed",
  conditionDescriptors: [{ name: "Condition", values: ["Excellent"] }],
  packageWeightAndSize: { weight: { unit: "GRAM", value: 720 }, packageType: "PACKAGE_THICK_ENVELOPE" },
  product: {
    title: source.title,
    description: source.description,
    aspects: source.aspects,
    imageUrls: ["https://example.invalid/lamp.jpg"],
    brand: "Fixture",
    mpn: "ABC12",
    ean: ["5012345678900"],
  },
}
const remote = { ...writable, sku, locale: "en_GB", inventoryItemGroupKeys: [], groupIds: [] }
const expected = { ...writable, product: { ...writable.product, ...improved } }
const originalFetch = globalThis.fetch
const calls: { url: URL; method: string; init: RequestInit }[] = []

function mock(answer: (call: (typeof calls)[number]) => Response) {
  globalThis.fetch = async (input, init = {}) => {
    const call = { url: new URL(String(input)), method: init.method ?? "GET", init }
    calls.push(call)
    return answer(call)
  }
}

before(async () => {
  delete process.env.DATABASE_URL
  Object.assign(process.env, {
    DARKLABS_DEMO: "1",
    PGLITE_DIR: "memory://",
    EBAY_ENV: "sandbox",
    EBAY_RUNAME: "fixture",
    EBAY_CLIENT_ID: "fixture-app",
    EBAY_CLIENT_SECRET: "test-only",
    EBAY_TOKEN_KEY: Buffer.alloc(32, 27).toString("base64"),
  })
  await withAdmin(async (tx) => {
    await tx.query(
      `insert into "user"(id,name,email) select x,x,x||'@example.org' from unnest(array['op','owner','outside']) x`,
    )
    await tx.query("insert into agencies(id,name) values ('a','Agency')")
    await tx.query(
      "insert into clients(agency_id,id,name) values ('a','c','Seller'),('a','unrelated','Unrelated')",
    )
    await tx.query(`insert into memberships(agency_id,client_id,user_id,role)
      values ('a','c','op','operator'),('a','c','owner','owner'),('a','unrelated','outside','operator')`)
  })
})
beforeEach(() => {
  calls.length = 0
  mock(() => {
    throw new Error("Unexpected request")
  })
})
after(async () => {
  globalThis.fetch = originalFetch
  await closeDb()
})

const scope = (id: string) => ({ agency_id: "a", client_id: "c", store_id: id })
async function shop(
  id: string,
  options: {
    tokens?: Partial<Tokens>
    canPublish?: boolean
    env?: string
    boundTo?: string
    status?: string
  } = {},
) {
  await withAdmin(async (tx) => {
    const tokens = seal(scope(options.boundTo ?? id), {
      access: "access-" + id,
      refresh: "refresh-" + id,
      expires: Date.now() + 3600000,
      finance: true,
      analytics: true,
      publishing: true,
      ...options.tokens,
    })
    await tx.query(
      `insert into stores(agency_id,client_id,id,name,seller_id,can_publish,status,last_synced_at)
      values ('a','c',$1,$1,$2,$3,$4,now())`,
      [id, (options.env ?? "sandbox") + ":" + id, options.canPublish ?? true, options.status ?? "connected"],
    )
    await tx.query("insert into connections(agency_id,client_id,store_id,tokens) values ('a','c',$1,$2)", [
      id,
      tokens,
    ])
    await tx.query(
      `insert into listings(agency_id,client_id,store_id,sku,title,description,condition,aspects,stock)
      values ('a','c',$1,$2,$3,$4,$5,$6::jsonb,7)`,
      [id, sku, source.title, source.description, source.condition, JSON.stringify(source.aspects)],
    )
  })
}
function session<T>(store: string, fn: (tx: Tx, ctx: Access) => Promise<T>, user = "op") {
  return withUser(user, async (tx) =>
    fn(tx, await access(tx, { id: user, name: user, email: user + "@example.org" }, "a", "c", store)),
  )
}
const send = (id: string, copy = edit, user = "op") =>
  session(id, (tx, ctx) => publishListing(tx, ctx, copy), user)
const local = async (id: string) =>
  withAdmin(
    async (tx) => (await tx.query("select title,description from listings where store_id=$1", [id])).rows[0],
  )
const current = async (id: string) =>
  withAdmin(
    async (tx) =>
      (await tx.query("select tokens,updated_at::text as revision from connections where store_id=$1", [id]))
        .rows[0],
  )

test("inventory replacement retains every supported write field, strips read metadata and refuses unsupported variations", () => {
  assert.deepEqual(replacement(remote, edit), { lang: "en-GB", body: expected })
  assert.equal(remote.product.title, source.title)
  for (const changes of [
    { sku: "another" },
    { inventoryItemGroupKeys: ["variation"] },
    { groupIds: ["group"] },
    { unsupportedProperty: true },
    { locale: undefined },
    { locale: "en_GB\r\ninvalid" },
    { locale: "en" },
    { condition: "NEW" },
    { product: { ...remote.product, title: "Changed" } },
    { product: { ...remote.product, description: null } },
    { product: { ...remote.product, aspects: { Colour: ["red"] } } },
    { product: null },
  ])
    assert.throws(() => replacement({ ...remote, ...changes }, edit))
  assert.equal(calls.length, 0)
})

test("role, seller environment, grant and active import guards all precede network calls", async () => {
  await shop("safe")
  await shop("legacy", { tokens: { publishing: undefined } })
  await shop("readonly", { tokens: { publishing: false } })
  await shop("restricted", { canPublish: false })
  await shop("production", { env: "production" })
  await shop("reconnecting", { status: "reconnect" })
  await shop("swapped", { boundTo: "safe" })
  await shop("syncing")
  await withAdmin((tx) =>
    tx.query(
      "insert into sync_history(agency_id,client_id,store_id,kind,status) values ('a','c','syncing','listings','running')",
    ),
  )
  for (const id of ["legacy", "readonly", "restricted", "production", "reconnecting", "swapped", "syncing"])
    await assert.rejects(send(id))
  await assert.rejects(send("safe", edit, "owner"), /access/)
  await assert.rejects(send("safe", edit, "outside"), /access/)
  for (const key of ["", ".", "..", "unsafe\nvalue"])
    await assert.rejects(send("safe", { ...edit, sku: key }))
  assert.equal(calls.length, 0)
})

test("expired grant rotates in place and only its own encoded SKU receives the approved copy", async () => {
  await shop("renew", { tokens: { expires: Date.now() - 5000 } })
  await shop("untouched")
  const prior = await current("renew")
  mock(({ method }) =>
    method === "POST"
      ? Response.json({
          access_token: "fresh",
          refresh_token: "rotated",
          expires_in: 7200,
          scope: scopeRoot + "/sell.inventory",
        })
      : method === "GET"
        ? Response.json(remote)
        : new Response(null, { status: 204 }),
  )
  await session("renew", async (tx, ctx) => {
    await publishListing(tx, ctx, edit)
    const {
      rows: [permissions],
    } = await tx.query("select current_user as role,has_table_privilege('connections','SELECT') as can_read")
    assert.equal(permissions.role, "darklabs_member")
    assert.equal(permissions.can_read, false)
  })
  assert.deepEqual(
    calls.map((c) => c.method),
    ["POST", "GET", "PUT"],
  )
  const [grant, get, put] = calls
  assert.equal(grant.url.href, "https://api.sandbox.ebay.com/identity/v1/oauth2/token")
  assert.deepEqual(Object.fromEntries(grant.init.body as URLSearchParams), {
    grant_type: "refresh_token",
    refresh_token: "refresh-renew",
  })
  for (const call of [get, put]) {
    assert.equal(
      call.url.href,
      "https://api.sandbox.ebay.com/sell/inventory/v1/inventory_item/" + encodeURIComponent(sku),
    )
    assert.equal(call.init.redirect, "error")
    assert.equal(new Headers(call.init.headers).get("authorization"), "Bearer fresh")
  }
  assert.equal(new Headers(put.init.headers).get("content-language"), "en-GB")
  assert.equal(new Headers(put.init.headers).get("content-type"), "application/json")
  assert.deepEqual(JSON.parse(String(put.init.body)), expected)
  assert.deepEqual(await local("renew"), improved)
  assert.deepEqual(await local("untouched"), { title: source.title, description: source.description })
  const saved = await current("renew")
  assert.equal(saved.revision, prior.revision)
  assert.notEqual(saved.tokens, prior.tokens)
  const token = open(scope("renew"), saved.tokens)
  assert.equal(token.access, "fresh")
  assert.equal(token.refresh, "rotated")
  assert.equal(token.publishing, true)
  assert.ok(token.expires > Date.now() + 3600000)
})

test("refresh returning read-only inventory scope cannot authorize a publication", async () => {
  await shop("downgraded", { tokens: { expires: Date.now() - 5000 } })
  mock(({ method }) =>
    method === "POST"
      ? Response.json({
          access_token: "read-only",
          expires_in: 7200,
          scope: [scopeRoot + "/sell.inventory.readonly", scopeRoot + "/sell.fulfillment.readonly"].join(" "),
        })
      : method === "GET"
        ? Response.json(remote)
        : new Response(null, { status: 204 }),
  )
  await assert.rejects(send("downgraded"))
  assert.deepEqual(
    calls.map((c) => c.method),
    ["POST"],
  )
  assert.deepEqual(await local("downgraded"), { title: source.title, description: source.description })
})

test("background inventory refresh persists a reduced grant and still allows reading stock", async () => {
  const id = "worker-downgrade"
  await shop(id, { tokens: { expires: Date.now() - 5000 } })
  const prior = await current(id)
  mock(({ method }) =>
    method === "POST"
      ? Response.json({
          access_token: "worker-read-only",
          refresh_token: "worker-rotated",
          expires_in: 7200,
          scope: [
            scopeRoot + "/sell.inventory.readonly",
            scopeRoot + "/sell.analytics.readonly",
            scopeRoot + "/sell.finances",
          ].join(" "),
        })
      : Response.json({
          total: 1,
          inventoryItems: [{ ...remote, availability: { shipToLocationAvailability: { quantity: 13 } } }],
        }),
  )
  await runJob({ ...scope(id), kind: "listings", revision: prior.revision })
  const saved = await current(id)
  const grant = open(scope(id), saved.tokens)
  assert.equal(saved.revision, prior.revision)
  assert.equal(grant.publishing, false)
  assert.equal(grant.refresh, "worker-rotated")
  assert.equal(grant.access, "worker-read-only")
  assert.equal(grant.analytics, true)
  assert.equal(grant.finance, true)
  assert.equal(
    (await withAdmin((tx) => tx.query("select stock from listings where store_id=$1", [id]))).rows[0].stock,
    13,
  )
  await assert.rejects(send(id))
  assert.deepEqual(
    calls.map((c) => c.method),
    ["POST", "GET"],
  )
  assert.equal(new Headers(calls[1].init.headers).get("authorization"), "Bearer worker-read-only")
})

test("a stale product never receives PUT and a rejected write rolls back local changes", async () => {
  await shop("changed")
  mock(() => Response.json({ ...remote, product: { ...remote.product, description: "New content" } }))
  await assert.rejects(send("changed"), /changed/)
  assert.deepEqual(
    calls.map((c) => c.method),
    ["GET"],
  )
  mock(({ method }) =>
    method === "GET"
      ? Response.json(remote)
      : Response.json({ message: "private-upstream-body" }, { status: 403 }),
  )
  await assert.rejects(send("changed"), /permissions/)
  assert.deepEqual(
    calls.map((c) => c.method),
    ["GET", "GET", "PUT"],
  )
  assert.deepEqual(await local("changed"), { title: source.title, description: source.description })
})

test("unsafe proposed copy, missing approval and repeat publication are blocked by the real review workflow", async () => {
  await shop("approved")
  const storeId = "approved"
  const load = async () =>
    session(storeId, (tx, ctx) => listingReview(tx, ctx, new URLSearchParams()) as Promise<ListingPage>)
  const row = (await load()).rows[0]
  const ref = { listingId: row.id, hash: row.hash }
  const change = (operation: string, version: number, copy?: typeof improved, user = "op", confirm = true) =>
    session(
      storeId,
      (tx, ctx) =>
        listingReview(tx, ctx, {
          agencyId: "a",
          clientId: "c",
          storeId,
          operation,
          confirm,
          requestReview: true,
          entries: [{ ...ref, version, ...copy }],
        }),
      user,
    )
  for (const unsafe of [
    { ...improved, title: "line\nbreak" },
    { ...improved, description: "<p>HTML</p>" },
    { ...improved, title: "a".repeat(81) },
  ]) {
    await assert.rejects(change("save", 0, unsafe))
  }
  await change("save", 0, improved)
  await assert.rejects(change("publish", 2), /approved/)
  await change("approve", 2, undefined, "owner")
  await assert.rejects(change("publish", 3, undefined, "op", false), /Confirm/)
  assert.equal(calls.length, 0)
  mock(({ method }) => (method === "GET" ? Response.json(remote) : new Response(null, { status: 204 })))
  await change("publish", 3)
  assert.equal((await load()).rows[0].draft?.status, "published")
  await assert.rejects(change("publish", 3))
  assert.deepEqual(
    calls.map((c) => c.method),
    ["GET", "PUT"],
  )
})
