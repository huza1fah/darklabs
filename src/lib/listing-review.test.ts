import { test, after, before } from "node:test"
import assert from "node:assert/strict"
import { GET, POST } from "@/app/api/platform/[action]/route"
import { POST as signIn } from "@/app/api/auth/[...all]/route"
import { closeDb, withAdmin, withUser } from "@/db"
import { access, demoPassword, lockMemberships } from "./server"
import { listingReview, type ListingPage, type ListingRow } from "./listing-review"
import { localSuggestion, listingQuality } from "./listing-copy"
import { generateCopy, suggestListing } from "./listing-suggest"
import type { User } from "./models"

const origin = "http://localhost:3000"
const scope = { agencyId: "darklabs", clientId: "form", storeId: "forma-uk" }
const actors: Record<string, { user: User; cookie: string }> = {}
const db = (sql: string, ...args: unknown[]) => withAdmin((tx) => tx.query(sql, args))
const headers = (key: string) => ({
  origin,
  cookie: actors[key]?.cookie || "",
  "content-type": "application/json",
})
const reference = (r: ListingRow) => ({ listingId: r.id, hash: r.hash, version: r.draft?.version ?? 0 })
const draft = (r: ListingRow) => ({
  ...reference(r),
  title: r.title + " edited",
  description: "Product information for " + r.title,
})

async function read(
  actor = "operator",
  filters: Record<string, string> = {},
  status = 200,
): Promise<ListingPage> {
  const action = "listing-review"
  const url = origin + "/api/platform/" + action + "?" + new URLSearchParams({ ...scope, ...filters })
  const res = await GET(new Request(url, { headers: headers(actor) }), {
    params: Promise.resolve({ action }),
  })
  const result = await res.json()
  assert.equal(res.status, status, result.error)
  return result
}
async function write(actor: string, form: object, status = 200, action = "listing-review") {
  const request = new Request(origin + "/api/platform/" + action, {
    method: "POST",
    headers: headers(actor),
    body: JSON.stringify({ ...scope, ...form }),
  })
  const res = await POST(request, { params: Promise.resolve({ action }) })
  const result = await res.json()
  assert.equal(res.status, status, result.error)
  return result
}
async function row(id: string, actor = "operator") {
  const result = (await read(actor)).rows.find((r) => r.id === id)
  assert.ok(result)
  return result
}
before(async () => {
  for (const k of [
    "DATABASE_URL",
    "BETTER_AUTH_SECRET",
    "DARKLABS_EBAY_DIR",
    "DARKLABS_EBAY_KEY",
    "SMTP_URL",
    "SMTP_FROM",
    "OPENAI_API_KEY",
    "OPENAI_MODEL",
  ])
    delete process.env[k]
  Object.assign(process.env, { DARKLABS_DEMO: "1", PGLITE_DIR: "memory://", BETTER_AUTH_URL: origin })
  await read("anonymous", {}, 401)
  for (const key of ["operator", "admin", "owner", "viewer", "other"]) {
    const res = await signIn(
      new Request(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: headers(key),
        body: JSON.stringify({ email: key + "@darklabs.test", password: demoPassword }),
      }),
    )
    assert.equal(res.status, 200)
    actors[key] = {
      user: (await res.json()).user,
      cookie: res.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; "),
    }
  }
})
after(closeDb)

test("quality measures imported facts, distinguishes null specifics and never invents features", () => {
  const partial = { title: "Travel mug", description: null, condition: null, aspects: null }
  const checks = listingQuality(partial)
  assert.equal(checks.score, 15)
  assert.deepEqual(checks.missing, [])
  const item = { ...partial, aspects: { Brand: ["Acme"], Color: ["Blue"], Size: ["  "] }, condition: "NEW" }
  assert.deepEqual(listingQuality(item).missing, ["Type", "Size"])
  const result = localSuggestion(item)
  assert.equal(result.title, "Travel mug Acme Blue")
  assert.match(result.description, /Brand: Acme/)
  assert.doesNotMatch(result.description, /steel|waterproof/i)
  assert.equal(
    listingQuality({
      ...item,
      title: "Acme travel mug with printed blue pattern",
      description: "d".repeat(85),
      aspects: { ...item.aspects, Type: ["Mug"] },
    }).score,
    100,
  )
})

test("edits waiting on somebody are counted for the people who can act on them, and for nobody else", async () => {
  const waiting = async (actor: string) => {
    const url = origin + "/api/platform/workspace?agencyId=" + (actor === "other" ? "harbour" : "darklabs")
    const res = await GET(new Request(url, { headers: headers(actor) }), {
      params: Promise.resolve({ action: "workspace" }),
    })
    return (await res.json()).edits
  }
  const form = { client_id: "form", pending: 1, approved: 1 }
  const north = { client_id: "north", pending: 1, approved: 0 }
  assert.deepEqual(await waiting("admin"), [form, north])
  assert.deepEqual(await waiting("owner"), [form])
  assert.deepEqual(await waiting("viewer"), [])
  assert.deepEqual(await waiting("other"), [])
})

test("staff drafts are private, store scoped, atomic and protected from lost updates", async () => {
  await read("viewer", {}, 403)
  await read("other", {}, 403)
  const [a, b] = (await read()).rows.filter((r) => !r.draft)
  const form = { operation: "save", entries: [draft(a), draft(b)] }
  await write("owner", form, 403)
  await write("viewer", form, 403)
  await write("other", form, 403)
  await write("operator", { ...form, clientId: "north", storeId: "north-uk" }, 403)
  await write("operator", { ...form, entries: [draft(a), draft(a)] }, 400)
  await write("operator", { ...form, entries: [draft(a), { ...draft(b), title: "x".repeat(81) }] }, 400)
  await write("operator", { ...form, entries: [draft(a), { ...draft(b), description: "<script>" }] }, 400)
  await write("operator", { ...form, entries: [draft(a), { ...draft(b), version: 2 }] }, 409)
  assert.equal((await row(a.id)).draft, null)
  await write("operator", form)
  await write("operator", form, 409)
  assert.equal((await row(a.id, "owner")).draft, null)
  const rows = await Promise.all([row(a.id), row(b.id)])
  assert.equal(rows[1].draft?.status, "draft")
  await write("operator", { operation: "submit", entries: rows.map(reference) })
  const pending = [await row(a.id), await row(b.id)]
  const review = { operation: "approve", entries: pending.map(reference) }
  for (const actor of ["operator", "admin", "viewer", "other"]) await write(actor, review, 403)
  await write("owner", { ...review, entries: [draft(pending[0])] }, 400)
  await assert.rejects(
    withUser(actors.admin.user.id, (tx) =>
      tx.query("update listing_drafts set status='approved' where id=$1", [a.id]),
    ),
    { code: "42501" },
  )
  await assert.rejects(
    withUser(actors.owner.user.id, (tx) =>
      tx.query("update listing_drafts set status='approved',title='replaced' where id=$1", [a.id]),
    ),
    { code: "42501" },
  )
  await write("owner", { operation: "reject", entries: [reference(pending[0])] }, 400)
  await write("owner", { operation: "reject", entries: [reference(pending[0])], feedback: "Check material" })
  assert.equal((await row(a.id)).draft?.feedback, "Check material")
  await write("owner", { operation: "approve", entries: [reference(pending[1])] })
  const approved = await row(b.id)
  assert.equal(approved.draft?.status, "approved")
  const exportForm = { operation: "export", entries: [reference(approved)] }
  assert.match((await write("operator", exportForm)).csv, /Approved title/)
  await write("owner", exportForm, 403)
  await write("operator", { ...exportForm, operation: "publish", confirm: true }, 409)
  await db("update listings set condition='USED' where id=$1", b.id)
  const stale = await row(b.id)
  assert.ok(stale.stale)
  await write("operator", { operation: "export", entries: [reference(stale)] }, 409)
  await write("operator", { operation: "save", entries: [draft(stale)] })
  const replaced = await row(b.id)
  assert.equal(replaced.draft?.status, "draft")
  assert.equal(replaced.draft?.reviewedAt, null)
})

test("explicit owner membership allows an admin decision and one confirmed publication of exactly the reviewed revision", async () => {
  const item = (await read()).rows.find((r) => !r.draft)!
  await write("operator", { operation: "save", requestReview: true, entries: [draft(item)] })
  const pending = await row(item.id)
  const approve = { operation: "approve", entries: [reference(pending)] }
  await write("admin", approve, 403)
  await db(
    "insert into memberships(agency_id,client_id,user_id,role) values('darklabs','form',$1,'owner')",
    actors.admin.user.id,
  )
  await write("admin", approve)
  const approval = await row(item.id)
  assert.equal(approval.draft?.status, "approved")
  const form = { ...scope, operation: "publish", entries: [reference(approval)], confirm: true }
  await write("owner", form, 403)
  await write("operator", { ...form, confirm: false }, 400)
  await db("update stores set can_publish=true where id=$1", scope.storeId)
  const user = actors.operator.user
  let sent = 0
  const publish = (fail = false) =>
    withUser(user.id, async (tx) => {
      await lockMemberships(tx, scope.agencyId)
      const ctx = await access(tx, user, scope.agencyId, scope.clientId, scope.storeId)
      return listingReview(tx, ctx, form, async (_tx, _ctx, entry) => {
        assert.equal(entry.before.title, item.title)
        assert.equal(entry.sku, item.sku)
        assert.equal(entry.after.title, draft(item).title)
        assert.equal(entry.after.description, draft(item).description)
        if (fail) throw new Error("rejected by test provider")
        ++sent
      })
    })
  await assert.rejects(publish(true), /test provider/)
  assert.equal((await row(item.id)).draft?.status, "approved")
  await publish()
  await assert.rejects(publish(), /changed/)
  assert.equal(sent, 1)
  assert.equal((await row(item.id)).draft?.status, "published")
  assert.ok(
    (
      await db(
        "select 1 from audit_log where entity='listing_drafts' and entity_id=$1 and actor_id=$2",
        item.id,
        user.id,
      )
    ).rowCount,
  )
  await db("delete from memberships where role='owner' and user_id=$1", actors.admin.user.id)
})

test("only identify a decline for stocked, synced listings with comparable exact SKU data", async () => {
  const id = "review-inventory"
  await db(
    "insert into listings(id,agency_id,client_id,store_id,sku,title,stock) values($1,'darklabs','form','forma-uk','ZZTEST','Quality test',8)",
    id,
  )
  const add = async (ref: string, date: string, quantity: number, sku: string | null) => {
    await db(
      `with o as (insert into orders(agency_id,client_id,store_id,order_ref,ordered_at,status,total)
      values('darklabs','form','forma-uk',$1,$2,'shipped',100) returning id)
      insert into order_items(agency_id,client_id,store_id,order_id,sku,title,quantity,amount)
      select 'darklabs','form','forma-uk',id,$3,'Quality test',$4,100 from o`,
      ref,
      date,
      sku,
      quantity,
    )
  }
  const signals = () =>
    read("operator", { start: "2001-03-08", end: "2001-03-14", q: "ZZTEST", filter: "underperforming" })
  await add("prev", "2001-03-02", 4, "ZZTEST")
  await add("current", "2001-03-08", 2, "ZZTEST")
  assert.equal((await signals()).matched, 1)
  await db("update listings set stock=0 where id=$1", id)
  assert.equal((await signals()).matched, 0)
  await db("update listings set stock=1 where id=$1", id)
  await db("update stores set last_synced_at='2001-03-13' where id='forma-uk'")
  assert.equal((await signals()).matched, 0)
  await db("update stores set last_synced_at=now() where id='forma-uk'")
  await add("unknown", "2001-03-08", 1, null)
  assert.equal((await signals()).matched, 0)
})

test("suggestions require staff and a scoped listing, with a local path that never contacts OpenAI", async (t) => {
  const [item] = (await read()).rows
  const form = { operation: "local", listingId: item.id }
  const spy = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("unexpected network")
  })
  await write("owner", form, 403, "listing-suggest")
  await write("other", form, 403, "listing-suggest")
  await write("operator", { ...form, listingId: "foreign" }, 403, "listing-suggest")
  await write("operator", { ...form, operation: "ai" }, 409, "listing-suggest")
  assert.deepEqual(await write("operator", form, 200, "listing-suggest"), localSuggestion(item))
  assert.equal(spy.mock.callCount(), 0)
})

test("AI prompt uses only public product phrases, no seller description, identifiers or arbitrary aspects, and rejects ungrounded output", async (t) => {
  const item = {
    title: "Mug",
    description: "seller-private-notes",
    condition: null,
    aspects: { Brand: ["Example"], Colour: ["Blue"], Warehouse: ["internal"], Model: ["email@example.test"] },
  }
  let invented = false
  let sent = ""
  t.mock.method(globalThis, "fetch", async (_url: URL, params: RequestInit) => {
    sent = String(params.body)
    const text = JSON.stringify({
      title: [1, 0],
      description: [0, invented ? 44 : 2],
    })
    return Response.json({
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text }] }],
    })
  })
  assert.deepEqual(await generateCopy(item), { title: "Example Mug", description: "Mug\n\nColour: Blue" })
  assert.doesNotMatch(sent, /seller-private|internal|email@example/)
  assert.equal(JSON.parse(sent).store, false)
  assert.doesNotMatch(JSON.stringify(JSON.parse(sent).text.format), /Example|Blue|Mug/)
  invented = true
  await assert.rejects(generateCopy(item), /No verified AI/)
  await assert.rejects(generateCopy({ ...item, title: "sales@example.test" }), /plain product title/)
  await assert.rejects(
    generateCopy({ ...item, sku: "internal-code", title: "internal-code" }),
    /plain product title/,
  )
})

test("AI quota commits across requests before a provider call, even if generation fails", async (t) => {
  const [item] = (await read()).rows
  await db(
    "update listings set title='Mug',aspects=$2::jsonb where id=$1",
    item.id,
    JSON.stringify({ Colour: ["Blue"] }),
  )
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 503 }))
  // Keep the already-open embedded database. Exercise the configured path with a stubbed HTTP transport only.
  Object.assign(process.env, {
    DARKLABS_DEMO: "0",
    OPENAI_API_KEY: "test-only-placeholder",
    OPENAI_MODEL: "stub",
  })
  try {
    const request = () =>
      suggestListing(actors.operator.user, { ...scope, operation: "ai", listingId: item.id })
    await assert.rejects(request(), /No verified AI/)
    const usage = await db("select requests from listing_generation_limits where agency_id='darklabs'")
    assert.equal(usage.rows[0].requests, 1)
    await db("update listing_generation_limits set requests=60 where agency_id='darklabs'")
    await assert.rejects(request(), /Hourly AI limit/)
    assert.equal(mock.mock.callCount(), 1)
  } finally {
    process.env.DARKLABS_DEMO = "1"
    delete process.env.OPENAI_API_KEY
    delete process.env.OPENAI_MODEL
  }
})
