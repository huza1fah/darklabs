import { after, before, test } from "node:test"
import { randomBytes } from "node:crypto"
import { resolve } from "node:path"
import assert from "node:assert/strict"
import { GET, POST } from "../app/api/platform/[action]/route"
import { POST as auth } from "../app/api/auth/[...all]/route"
import { closeDb, withAdmin } from "../db"
import { demoPassword } from "../lib/server"
import { deliver, invitationMode } from "../lib/invites"
import { generateWeeklyDrafts } from "./weekly"
import nodemailer from "nodemailer"
import { dateBefore, today, type Persona, type Workspace } from "../lib/models"

// Exercise actual route handlers, signed sessions and PostgreSQL RLS locally.
// No listening sockets, sent mail, configured database or external services.
const base = "http://localhost:3000"
const cookies = {} as Record<Persona, string>
const primary = { agencyId: "darklabs" }
const form = { ...primary, clientId: "form" }
const north = { ...primary, clientId: "north" }
const api = (action: string) => base + "/api/platform/" + action
const params = (action: string) => ({ params: Promise.resolve({ action }) })
const headers = (cookie: string) => ({ cookie, origin: base, "content-type": "application/json" })

function get(action: string, cookie: string, query: Record<string, string> = {}) {
  const request = new Request(api(action) + "?" + new URLSearchParams(query), { headers: headers(cookie) })
  return GET(request, params(action))
}

function post(action: string, cookie: string, body: object, origin = base) {
  const request = new Request(api(action), {
    method: "POST",
    headers: { ...headers(cookie), origin },
    body: JSON.stringify(body),
  })
  return POST(request, params(action))
}

async function expectStatus(request: Promise<Response>, status = 200) {
  const response = await request
  if (response.status !== status) {
    assert.fail(`Expected HTTP ${status}, got ${response.status}. ${(await response.text()).slice(0, 160)}`)
  }
  return response
}

async function workspace(cookie: string, query: Record<string, string> = {}): Promise<Workspace> {
  const response = await expectStatus(get("workspace", cookie, query))
  assert.match(response.headers.get("cache-control") ?? "", /no-store/)
  return response.json()
}

async function signIn(email: string, password = demoPassword) {
  const response = await expectStatus(
    auth(
      new Request(base + "/api/auth/sign-in/email", {
        method: "POST",
        headers: headers(""),
        body: JSON.stringify({ email, password }),
      }),
    ),
  )
  const cookies = response.headers.getSetCookie()
  assert.ok(cookies.some((cookie) => /httponly/i.test(cookie)))
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ")
}

before(async () => {
  delete process.env.DATABASE_URL
  delete process.env.DARKLABS_EBAY_DIR
  delete process.env.DARKLABS_EBAY_KEY
  delete process.env.SMTP_URL
  delete process.env.SMTP_FROM
  delete process.env.BETTER_AUTH_SECRET
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  process.env.BETTER_AUTH_URL = base
  await expectStatus(get("workspace", ""), 401)
  for (const role of ["admin", "operator", "owner", "viewer", "other"] as const) {
    cookies[role] = await signIn(role + "@darklabs.test")
  }
})
after(closeDb)

test("request validation rejects ambiguous scopes, malformed fields and mismatched store consent", async () => {
  const { admin, owner, operator } = cookies
  const session = await (await expectStatus(get("session", ""))).json()
  assert.equal(session.recovery, false)
  await expectStatus(get("workspace", admin, { clientId: "form\0x" }), 400)
  const duplicate = new Request(api("workspace") + "?clientId=form&clientId=north", {
    headers: headers(admin),
  })
  await expectStatus(GET(duplicate, params("workspace")), 400)
  await expectStatus(post("note", admin, { ...form, internal: false, body: "invalid\0text" }), 400)
  await expectStatus(post("cost", operator, { ...form, storeId: "forma-uk", sku: "unknown", cost: 100 }), 400)
  await expectStatus(post("connect", owner, { ...form, storeId: "north-uk" }), 403)
  await expectStatus(post("connect", owner, { ...form, agencyId: "harbour" }), 403)
  await expectStatus(post("connect", operator, form), 403)
  const invalid = new Request(api("note"), {
    method: "POST",
    headers: { ...headers(admin), "content-type": "application/json-invalid" },
    body: "{}",
  })
  await expectStatus(POST(invalid, params("note")), 415)
})

test("CSV streams multiple pages in one snapshot and cancellation releases the transaction", async () => {
  const response = await expectStatus(get("export", cookies.admin, { kind: "orders" }))
  assert.equal(response.headers.get("x-content-type-options"), "nosniff")
  const reader = response.body!.getReader()
  const chunks: Uint8Array[] = []
  for (;;) {
    const page = await reader.read()
    if (page.done) break
    chunks.push(page.value)
  }
  assert.ok(chunks.length > 1)
  const text = Buffer.concat(chunks).toString("utf8")
  assert.equal(text.split("\ufeff").length, 2)
  assert.equal(text.trim().split("\r\n").length, 1501)
  const aborted = await expectStatus(get("export", cookies.operator, { kind: "orders" }))
  await aborted.body!.cancel()
  assert.equal((await workspace(cookies.admin)).clients.length, 3)
  const empty = await expectStatus(
    get("export", cookies.admin, { kind: "orders", start: "2001-04-05", end: "2001-04-05" }),
  )
  assert.equal((await empty.text()).trim().split("\r\n").length, 1)
})

test("session, assigned workspace and store boundaries apply to every read path", async () => {
  const { admin, operator, owner, viewer, other } = cookies
  const agency = await workspace(admin)
  assert.equal(agency.clients.length, 3)
  assert.equal(agency.dashboard?.totals.orders, 1500)
  assert.deepEqual(
    (await workspace(operator)).clients.map((c) => c.id),
    ["form", "north"],
  )
  assert.equal((await workspace(owner)).dashboard?.totals.sales, agency.dashboard?.perClient[0].sales)
  assert.equal((await workspace(other)).agency.id, "harbour")
  await expectStatus(get("workspace", other, primary), 403)
  await expectStatus(get("workspace", operator, { clientId: "orbit" }), 403)
  await expectStatus(get("workspace", owner, north), 403)
  await expectStatus(get("workspace", admin, { ...form, storeId: "north-uk" }), 403)
  await expectStatus(get("workspace", admin, { start: "2026-04-31" }), 400)
  for (const action of ["orders", "assistant", "export"]) {
    await expectStatus(get(action, viewer, form), 403)
    await expectStatus(get(action, owner, { ...form, storeId: "north-uk" }), 403)
    await expectStatus(get(action, admin, { agencyId: "harbour" }), 403)
  }
  const reportOnly = await workspace(viewer)
  assert.equal(reportOnly.dashboard, null)
  assert.equal(reportOnly.reports.length, 1)
  assert.ok(reportOnly.reports.every((r) => r.published && r.client_id === "form"))
  assert.equal(reportOnly.notes.length + reportOnly.tasks.length + reportOnly.people.length, 0)
  const orders = await (await expectStatus(get("orders", owner, { q: "table lamp" }))).json()
  assert.ok(orders.total > 20)
  assert.equal(orders.orders.length, 20)
  assert.equal(orders.orders[0].client_id, "form")
  assert.ok(orders.orders[0].items[0].title.includes("table lamp"))
  const csv = await expectStatus(get("export", operator, { kind: "products" }))
  assert.match(csv.headers.get("content-type") ?? "", /text\/csv/)
  assert.doesNotMatch(await csv.text(), /Orbit Supply|Sail Outfitters/)
  const summary = await (await expectStatus(get("assistant", owner, { tool: "draft" }))).json()
  assert.match(summary.text, /Forma Studio/)
  assert.doesNotMatch(summary.text, /North & Co\.|Orbit Supply/)
})

test("writes use the signed-in actor and reject unauthorised assignments or origins", async () => {
  const { admin, operator, owner, viewer } = cookies
  const task = { ...form, title: "Confirm new lead times", priority: "high", internal: false, due: today() }
  await expectStatus(post("task", "", task), 401)
  await expectStatus(post("task", admin, task, "https://unrelated.example"), 403)
  for (const cookie of [owner, viewer]) {
    await expectStatus(post("task", cookie, { ...task, role: "admin" }), 403)
    await expectStatus(post("invite", cookie, { ...form, role: "admin", email: "new@example.org" }), 403)
  }
  await expectStatus(post("task", operator, { ...task, clientId: "orbit" }), 403)
  await expectStatus(post("task", admin, { ...task, assignee: (await workspace(owner)).user.id }), 400)
  await expectStatus(post("task", operator, { ...task, assignee: (await workspace(admin)).user.id }))
  await expectStatus(post("note", operator, { ...form, body: "Internal planning memo", internal: true }))
  await expectStatus(post("note", operator, { ...form, body: "Lead times updated", internal: false }))
  const client = await workspace(owner)
  const id = client.tasks.find((t) => t.title === task.title)?.id
  assert.ok(id)
  assert.ok(client.notes.some((n) => n.body === "Lead times updated"))
  assert.ok(client.notes.every((n) => !n.internal))
  assert.ok(client.tasks.every((t) => !t.internal))
  await expectStatus(post("task-status", owner, { ...form, id, status: "done" }), 403)
  await expectStatus(post("task-status", operator, { ...north, id, status: "done" }), 404)
  await expectStatus(post("task-status", operator, { ...form, id, status: "done" }))
  assert.equal((await workspace(owner)).tasks.find((t) => t.id === id)?.status, "done")
  await expectStatus(post("brand", operator, { ...primary }), 403)
  await expectStatus(post("cost", operator, { ...form, storeId: "north-uk", sku: "FS-LM-01", cost: 1 }), 403)
})

test("draft reports remain private until publication and are immutable while published", async () => {
  const { admin, operator, owner, viewer } = cookies
  const report = {
    ...form,
    title: "Dispatch review",
    body: "Dispatch was on time.",
    start: dateBefore(7),
    end: today(),
  }
  await expectStatus(post("report", owner, report), 403)
  await expectStatus(post("report", operator, report))
  const id = (await workspace(admin, form)).reports.find((r) => r.title === report.title)?.id
  assert.ok(id)
  assert.ok(!(await workspace(viewer)).reports.some((r) => r.id === id))
  await expectStatus(post("publish", viewer, { ...form, id, published: true }), 403)
  await expectStatus(post("publish", admin, { ...north, id, published: true }), 404)
  await expectStatus(post("publish", admin, { ...form, id, published: true }))
  assert.equal((await workspace(viewer)).reports.find((r) => r.id === id)?.body, report.body)
  await expectStatus(post("report", operator, { ...report, id, body: "Changed" }), 404)
  await expectStatus(post("publish", admin, { ...form, id, published: false }))
  assert.ok(!(await workspace(owner)).reports.some((r) => r.id === id))
})

test("an authorised unit cost correction immediately reconciles only affected products", async () => {
  const { admin, operator, owner } = cookies
  const before = (await workspace(admin, primary)).dashboard!
  const product = before.products.find((p) => p.storeId === "north-uk" && p.sku === "NC-PK-22")
  assert.ok(product && product.unitCost !== null && product.units > 0)
  assert.ok(before.totals.profit !== null)
  const edit = { ...north, storeId: product.storeId, sku: product.sku, cost: product.unitCost + 100 }
  await expectStatus(post("cost", owner, edit), 403)
  await expectStatus(post("cost", operator, { ...edit, cost: -1 }), 400)
  await expectStatus(post("cost", operator, edit))
  const after = (await workspace(admin, primary)).dashboard!
  assert.equal(after.totals.sales, before.totals.sales)
  assert.equal(after.totals.reconciled, before.totals.reconciled)
  assert.equal(after.totals.profit, before.totals.profit - product.units * 100)
  const outside = (d: typeof before) => d.perStore.filter((s) => s.id !== product.storeId)
  assert.deepEqual(outside(after), outside(before))
  await expectStatus(post("cost", admin, { ...edit, cost: product.unitCost }))
  assert.equal((await workspace(admin, primary)).dashboard!.totals.profit, before.totals.profit)
})

test("failed client creation rolls back and an accepted invite cannot upgrade or replay", async () => {
  const { admin } = cookies
  const original = await workspace(admin)
  await expectStatus(
    post("client", admin, { ...primary, name: "Rollback Co", email: original.user.email }),
    409,
  )
  assert.equal((await workspace(admin)).clients.length, original.clients.length)
  const email = "contact@birch.example"
  const link = await (await expectStatus(post("client", admin, { ...primary, name: "Birch", email }))).json()
  assert.equal(link.sent, false)
  const token = new URL(link.url).searchParams.get("invite")!
  const details = await (await expectStatus(get("invitation", "", { token }))).json()
  assert.equal(details.email, email)
  assert.equal(details.role, "owner")
  assert.equal(details.existing, false)
  const signup = { token, name: "Casey Park", password: "Test-account-123", role: "admin", clientId: "orbit" }
  await expectStatus(post("accept", "", { ...signup, password: "x" }), 400)
  await expectStatus(post("accept", "", signup))
  await expectStatus(post("accept", "", signup), 410)
  await expectStatus(get("invitation", "", { token }), 410)
  const cookie = await signIn(email, signup.password)
  const client = await workspace(cookie)
  assert.equal(client.clientId, link.clientId)
  assert.equal(client.role, "owner")
  assert.equal(client.clients.length, 1)
  assert.equal(client.stores.length, 0)
  assert.equal(client.dashboard?.totals.profit, null)
  assert.equal(client.clients[0].business_confirmed, false)
  await expectStatus(post("confirm", cookie, { ...primary, clientId: link.clientId, name: "Birch Home" }))
  assert.equal((await workspace(cookie)).clients[0].business_confirmed, true)
  await expectStatus(post("connect", cookie, { ...primary, clientId: link.clientId }), 409)
  const membership = (await workspace(admin)).people.find((m) => m.user_id === client.user.id)
  assert.ok(membership)
  await expectStatus(post("remove", admin, { ...primary, id: membership.id }))
  await expectStatus(get("workspace", cookie), 403)
})

test("invitations require the existing identity, honour expiry and invalidate replacements", async () => {
  const { admin, operator, owner } = cookies
  async function invite(email: string) {
    const link = await (await expectStatus(post("invite", admin, { ...north, role: "owner", email }))).json()
    return new URL(link.url).searchParams.get("invite")!
  }
  const token = await invite("owner@darklabs.test")
  await expectStatus(post("accept", "", { token }), 403)
  await expectStatus(post("accept", operator, { token }), 403)
  await expectStatus(post("accept", owner, { token }))
  assert.equal((await workspace(owner, north)).clientId, "north")
  const address = "future@oak.example"
  const first = await invite(address)
  const second = await invite(address)
  await expectStatus(get("invitation", "", { token: first }), 410)
  const pending = (await workspace(admin)).invitations.find((i) => i.email === address)
  assert.ok(pending)
  await expectStatus(post("revoke", operator, { ...primary, id: pending.id }), 403)
  await expectStatus(post("revoke", admin, { ...primary, id: pending.id }))
  await expectStatus(get("invitation", "", { token: second }), 410)
  const expired = await invite(address)
  await withAdmin((tx) =>
    tx.query("update invitations set expires_at=now()-interval '1 day' where email=$1", [address]),
  )
  await expectStatus(get("invitation", "", { token: expired }), 410)
})

test("mixed legacy grants keep report-only clients out of operator totals and store metadata", async () => {
  const actor = (await workspace(cookies.operator)).user.id
  const {
    rows: [membership],
  } = await withAdmin((tx) =>
    tx.query(
      "insert into memberships(agency_id,client_id,user_id,role) values('darklabs','orbit',$1,'viewer') returning id",
      [actor],
    ),
  )
  try {
    const data = await workspace(cookies.operator, form)
    assert.equal(data.clients.find((c) => c.id === "orbit")?.contact_email, null)
    assert.ok(data.stores.every((s) => s.client_id !== "orbit"))
    assert.ok(data.dashboard?.perClient.every((c) => c.id === "form"))
    const limited = await workspace(cookies.operator, { ...primary, clientId: "orbit" })
    assert.equal(limited.role, "viewer")
    assert.equal(limited.dashboard, null)
    await expectStatus(get("export", cookies.operator, { ...primary, clientId: "orbit" }), 403)
    await expectStatus(
      post("note", cookies.operator, { ...primary, clientId: "orbit", body: "Test", internal: true }),
      403,
    )
  } finally {
    await withAdmin((tx) => tx.query("delete from memberships where id=$1", [membership.id]))
  }
})

test("removing an administrator invalidates their outstanding invitations and unassigns active tasks", async () => {
  const primaryAdmin = cookies.admin
  const email = "temp-admin@example.org"
  const created = await (
    await expectStatus(post("invite", primaryAdmin, { ...primary, email, role: "admin" }))
  ).json()
  const token = new URL(created.url).searchParams.get("invite")!
  await expectStatus(post("accept", "", { token, name: "Temporary Admin", password: demoPassword }))
  const temp = await signIn(email)
  const identity = (await workspace(temp)).user
  const member = (await workspace(primaryAdmin)).people.find((m) => m.user_id === identity.id)!
  await expectStatus(post("remove", temp, { ...primary, id: member.id }), 404)
  const pending = await (
    await expectStatus(post("invite", temp, { ...form, email: "future@example.org", role: "viewer" }))
  ).json()
  const pendingToken = new URL(pending.url).searchParams.get("invite")!
  await expectStatus(
    post("task", temp, {
      ...form,
      title: "Handover",
      assignee: identity.id,
      internal: true,
      priority: "low",
    }),
  )
  await expectStatus(post("remove", primaryAdmin, { ...primary, id: member.id }))
  await expectStatus(get("invitation", "", { token: pendingToken }), 410)
  await expectStatus(post("accept", "", { token: pendingToken }), 410)
  await expectStatus(get("workspace", temp), 403)
  assert.equal((await workspace(primaryAdmin)).tasks.find((t) => t.title === "Handover")!.assignee_id, null)
})

test("production invitations require SMTP and never return a mailbox token, even if delivery fails", async (t) => {
  const prod = { NODE_ENV: "production" } as const
  assert.throws(() => invitationMode(prod, false), /Configure SMTP/)
  assert.equal(invitationMode({ ...prod, DARKLABS_STAGE: "staging" }, false), "manual")
  const smtp = { SMTP_URL: "smtps://smtp.example.org:465", SMTP_FROM: "notify@example.org" }
  assert.equal(invitationMode({ ...prod, ...smtp }, false), "smtp")
  const ctx = { ...primary, agency: (await workspace(cookies.admin)).agency }
  const email = "recipient@example.org",
    clientId = "form"
  const link = { url: base + "/?invite=secret-test-token", email, clientId, mode: "smtp" } as const
  let queued = false
  const sender = {
    close() {},
    async sendMail({ text }: { text: string }) {
      queued = text.includes(link.url)
      return { accepted: [email] }
    },
  }
  t.mock.method(console, "warn", () => {})
  t.mock.method(nodemailer, "createTransport", () => sender)
  Object.assign(process.env, smtp)
  try {
    assert.deepEqual(await deliver(link, ctx), { email, clientId, sent: true })
    assert.equal(queued, true)
    sender.sendMail = async () => {
      throw new Error("SMTP unavailable")
    }
    assert.deepEqual(await deliver(link, ctx), { email, clientId, sent: false })
  } finally {
    delete process.env.SMTP_URL
    delete process.env.SMTP_FROM
  }
})

test("branding and feature limits belong to the agency and sign-out ends access", async () => {
  const { admin, owner, other } = cookies
  const currentPartner = await workspace(other)
  const settings = {
    ...primary,
    name: "Updated agency",
    color: "#164358",
    logo: "",
    branding: {
      support: "support@example.org",
      legal: "https://example.org/legal",
      favicon: "",
      assistant: false,
      storeLimit: 2,
      reportTemplate: "Monthly update",
      inviteTemplate: "Join us",
    },
  }
  await expectStatus(post("brand", other, settings), 403)
  await expectStatus(post("brand", owner, settings), 403)
  await expectStatus(post("brand", admin, { ...settings, logo: "http://example.org/logo.png" }), 400)
  await expectStatus(post("brand", admin, settings))
  const clientPortal = await workspace(owner, form)
  assert.equal(clientPortal.agency.name, settings.name)
  assert.equal(clientPortal.agency.brand_color, settings.color)
  assert.equal((await workspace(other)).agency.name, currentPartner.agency.name)
  await expectStatus(get("assistant", owner, { ...form, tool: "performance" }), 403)
  await expectStatus(get("assistant", other, { tool: "performance" }))
  await expectStatus(
    auth(
      new Request(base + "/api/auth/sign-out", {
        method: "POST",
        headers: headers(other),
        body: "{}",
      }),
    ),
  )
  await expectStatus(get("workspace", other), 401)
})

test("portal-only agencies can add clients without creating access, email links or scheduled work", async () => {
  const { admin, operator, owner } = cookies
  const previous = process.env.DARKLABS_PORTAL_ONLY
  process.env.DARKLABS_PORTAL_ONLY = "1"
  try {
    // Reuse the isolated, already-open in-memory database and signed test sessions.
    assert.equal((await workspace(admin)).canInvite, true)
    process.env.DARKLABS_DEMO = "0"
    const before = await workspace(admin)
    assert.ok(before.portalOnly && !before.canInvite && !before.ebay)
    const client = { ...primary, name: "Internal workspace", email: "owner@internal.example" }
    await expectStatus(post("client-only", operator, client), 403)
    await expectStatus(post("invite", admin, { ...client, role: "admin" }), 503)
    await expectStatus(post("client", admin, client), 503)
    await expectStatus(post("connect", owner, form), 409)
    await expectStatus(
      post("brand", admin, {
        ...primary,
        name: "DarkLabs",
        color: "#123456",
        logo: "",
        branding: {
          support: "",
          legal: "",
          favicon: "",
          assistant: true,
          storeLimit: 1,
          reportTemplate: "",
          inviteTemplate: "",
          weeklyDrafts: true,
        },
      }),
      409,
    )
    assert.equal((await generateWeeklyDrafts()).created, 0)
    const result = await (await expectStatus(post("client-only", admin, client))).json()
    assert.deepEqual(result, { ok: true })
    const after = await workspace(admin)
    assert.equal(after.clients.length, before.clients.length + 1)
    const created = after.clients.find((c) => c.name === client.name)!
    assert.equal(created.contact_email, client.email)
    assert.equal(created.business_confirmed, false)
    assert.ok(!after.people.some((m) => m.client_id === created.id))
    assert.ok(!after.invitations.some((i) => i.client_id === created.id))
    await expectStatus(get("workspace", owner, { clientId: created.id }), 403)
    await expectStatus(post("client-only", admin, { ...primary, name: "No contact yet" }))
    assert.equal(
      (await workspace(admin)).clients.find((c) => c.name === "No contact yet")?.contact_email,
      null,
    )
  } finally {
    process.env.DARKLABS_DEMO = "1"
    if (previous === undefined) delete process.env.DARKLABS_PORTAL_ONLY
    else process.env.DARKLABS_PORTAL_ONLY = previous
  }
})

test("only portal-only admins without mail can edit their own clients without logins", async () => {
  const { admin, operator, owner, viewer } = cookies
  const previous = process.env.DARKLABS_PORTAL_ONLY
  const pending = await (
    await expectStatus(post("client", admin, { ...primary, name: "Invited", email: "invited@example.org" }))
  ).json()
  process.env.DARKLABS_PORTAL_ONLY = "1"
  process.env.DARKLABS_DEMO = "0"
  try {
    await expectStatus(post("client-only", admin, { ...primary, name: "Local business" }))
    const before = await workspace(admin)
    const clientId = before.clients.find((c) => c.name === "Local business")!.id
    const edit = { ...primary, clientId, name: "  Updated business  ", email: "Contact@example.org" }
    for (const actor of [operator, owner, viewer]) {
      await expectStatus(post("edit-client", actor, { ...edit, ...form, role: "admin" }), 403)
    }
    await expectStatus(post("edit-client", admin, { ...edit, clientId: "sail" }), 403)
    await expectStatus(post("edit-client", admin, { ...edit, agencyId: "harbour" }), 403)
    await expectStatus(post("edit-client", admin, { ...edit, ...form }), 409)
    await expectStatus(post("edit-client", admin, { ...edit, clientId: pending.clientId }), 409)
    for (const patch of [{ name: " " }, { email: "bad" }, { clientId: undefined }]) {
      await expectStatus(post("edit-client", admin, { ...edit, ...patch }), 400)
    }
    process.env.DARKLABS_PORTAL_ONLY = "0"
    await expectStatus(post("edit-client", admin, edit), 409)
    process.env.DARKLABS_PORTAL_ONLY = "1"
    process.env.SMTP_URL = "smtps://mail.example.org"
    process.env.SMTP_FROM = "portal@example.org"
    await expectStatus(post("edit-client", admin, edit), 409)
    delete process.env.SMTP_URL
    delete process.env.SMTP_FROM
    assert.deepEqual((await workspace(admin)).clients, before.clients)
    await expectStatus(post("edit-client", admin, { ...edit, business_confirmed: true }))
    const after = await workspace(admin)
    const client = after.clients.find((c) => c.id === clientId)!
    assert.equal(client.name, "Updated business")
    assert.equal(client.contact_email, "contact@example.org")
    assert.equal(client.business_confirmed, false)
    assert.deepEqual(after.people, before.people)
    assert.deepEqual(after.invitations, before.invitations)
    await expectStatus(post("edit-client", admin, { ...edit, email: "" }))
    assert.equal((await workspace(admin)).clients.find((c) => c.id === clientId)!.contact_email, null)
  } finally {
    delete process.env.SMTP_URL
    delete process.env.SMTP_FROM
    process.env.DARKLABS_DEMO = "1"
    if (previous === undefined) delete process.env.DARKLABS_PORTAL_ONLY
    else process.env.DARKLABS_PORTAL_ONLY = previous
  }
})

test("owner enrollment requires an admin and explicit consent, and refuses occupied workspaces", async () => {
  const { admin, owner, operator, viewer } = cookies
  const claim = { ...primary, name: "My business", confirmOwner: true }
  const actor = (await workspace(admin)).user
  await withAdmin(async (tx) => {
    await tx.query(
      `insert into clients(id,agency_id,name,contact_email,business_confirmed) values
        ('claimed','darklabs','Confirmed',null,true),
        ('addressed','darklabs','Other contact','other@example.org',false),
        ('occupied','darklabs','Existing member',null,false),
        ('invited','darklabs','Awaiting invitation',null,false),
        ('linked','darklabs','Existing store',null,false),
        ('unclaimed','darklabs','No contact',null,false),
        ('matching','darklabs','My contact',upper($1),false)`,
      [actor.email],
    )
    await tx.query(
      "insert into memberships(agency_id,client_id,user_id,role) values('darklabs','occupied',$1,'viewer')",
      [actor.id],
    )
    await tx.query(
      `insert into invitations(agency_id,client_id,email,role,token_hash,expires_at,invited_by)
       values('darklabs','invited','new@example.org','owner',$1,now()+interval '1 day',$2)`,
      [randomBytes(32).toString("hex"), actor.id],
    )
    await tx.query("insert into stores(agency_id,client_id,name) values('darklabs','linked','Existing')")
  })
  const before = await workspace(admin)
  await expectStatus(post("own-business", "", claim), 401)
  for (const cookie of [owner, operator, viewer]) {
    await expectStatus(post("own-business", cookie, { ...claim, userId: actor.id, role: "admin" }), 403)
  }
  for (const patch of [
    { name: " " },
    { confirmOwner: undefined },
    { confirmOwner: false },
    { confirmOwner: "true" },
    { clientId: false },
  ])
    await expectStatus(post("own-business", admin, { ...claim, ...patch }), 400)
  await expectStatus(post("own-business", admin, { ...claim, agencyId: "harbour" }), 403)
  await expectStatus(post("own-business", admin, { ...claim, clientId: "sail" }), 403)
  for (const clientId of ["claimed", "addressed", "occupied", "invited", "linked", "form"]) {
    await expectStatus(post("own-business", admin, { ...claim, clientId }), 409)
  }
  assert.deepEqual((await workspace(admin)).clients, before.clients)
  for (const clientId of ["unclaimed", "matching"]) {
    const body = { ...claim, clientId }
    const result = await (await expectStatus(post("own-business", admin, body))).json()
    assert.deepEqual(result, { ok: true, clientId })
    await expectStatus(post("own-business", admin, body), 409)
    const after = await workspace(admin)
    const client = after.clients.find((c) => c.id === clientId)!
    assert.equal(client.contact_email, actor.email)
    assert.equal(client.name, claim.name)
    assert.equal(client.business_confirmed, true)
    const members = after.people.filter((m) => m.client_id === clientId)
    assert.equal(members.length, 1)
    assert.equal(members[0].user_id, actor.id)
    assert.equal(members[0].role, "owner")
  }
})

function setTestEnv(env: Record<string, string>) {
  const previous = Object.keys(env).map((key) => [key, process.env[key]] as const)
  Object.assign(process.env, env)
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test("managed eBay agencies without mail can still create and edit internal clients", async (t) => {
  t.after(
    setTestEnv({
      NODE_ENV: "production",
      DARKLABS_STAGE: "production",
      DARKLABS_DEMO: "0",
      DARKLABS_PORTAL_ONLY: "1",
      DARKLABS_EBAY_DIR: resolve("unused-" + randomBytes(16).toString("hex")),
      DARKLABS_EBAY_KEY: randomBytes(32).toString("base64"),
      EBAY_ENV: "production",
      EBAY_TOKEN_KEY: randomBytes(32).toString("base64"),
    }),
  )
  const { admin } = cookies
  await expectStatus(post("client-only", admin, { ...primary, name: "Managed client" }))
  const data = await workspace(admin)
  assert.ok(data.internalClients && !data.portalOnly && !data.canInvite)
  const clientId = data.clients.find((c) => c.name === "Managed client")!.id
  await expectStatus(post("edit-client", admin, { ...primary, clientId, name: "Renamed" }))
  await expectStatus(
    post("invite", admin, { ...primary, clientId, role: "owner", email: "new@example.org" }),
    503,
  )
})

test("title-only costs require explicit confirmation and target exact unlabelled lines", async () => {
  const item = "Example item with no SKU"
  const scope = { ...form, storeId: "forma-uk" }
  await withAdmin(async (tx) => {
    await tx.query(`insert into orders(id,agency_id,client_id,store_id,order_ref,ordered_at,total,status)
       values('title-test','darklabs','form','forma-uk','title-only-test',now(),2999,'paid')`)
    await tx.query(
      `insert into order_items(agency_id,client_id,store_id,order_id,title,quantity,amount)
       values('darklabs','form','forma-uk','title-test',$1,2,2999)`,
      [item],
    )
  })
  const body = { ...scope, match: "title", title: item, cost: 375, confirmMatch: true }
  await expectStatus(post("cost", cookies.owner, body), 403)
  await expectStatus(post("cost", cookies.admin, { ...body, confirmMatch: false }), 400)
  await expectStatus(post("cost", cookies.admin, { ...body, title: item.toLowerCase() }), 400)
  await expectStatus(post("cost", cookies.admin, body))
  const d = await workspace(cookies.admin, scope)
  assert.equal(d.dashboard?.products.find((p) => p.title === item)?.unitCost, 375)
  await withAdmin(async (tx) =>
    assert.equal((await tx.query("select cost from orders where id='title-test'")).rows[0].cost, 750),
  )
})

test("a signed-in admin can start eBay consent only for a business they explicitly own", async (t) => {
  const { admin, owner } = cookies
  const actor = (await workspace(admin)).user
  const other = (await workspace(owner, form)).user
  const claim = {
    ...primary,
    clientId: "",
    name: " My shop ",
    confirmOwner: true,
    userId: other.id,
    email: other.email,
    role: "operator",
  }
  const { clientId, ok } = await (await expectStatus(post("own-business", admin, claim))).json()
  assert.ok(ok && clientId)
  const target = { ...primary, clientId, userId: other.id }
  const data = await workspace(admin, { ...primary, clientId })
  const client = data.clients.find((c) => c.id === clientId)!
  assert.equal(data.role, "admin")
  assert.equal(client.name, "My shop")
  assert.equal(client.contact_email, actor.email)
  assert.equal(client.business_confirmed, true)
  await expectStatus(post("connect", admin, target), 409)
  // Keep the open, isolated PGlite session. Only generate the consent URL and save the attempt.
  t.mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected network request")
  })
  t.after(
    setTestEnv({
      DATABASE_URL: "postgres://unused.invalid/test",
      DARKLABS_PORTAL_ONLY: "0",
      EBAY_ENV: "sandbox",
      EBAY_CLIENT_ID: "test-client",
      EBAY_CLIENT_SECRET: randomBytes(32).toString("hex"),
      EBAY_RUNAME: "test-return",
      EBAY_TOKEN_KEY: randomBytes(32).toString("base64"),
    }),
  )
  await expectStatus(post("connect", admin, { ...form, userId: other.id, role: "owner" }), 403)
  await expectStatus(post("connect", owner, target), 403)
  await expectStatus(post("connect", admin, { ...target, agencyId: "harbour" }), 403)
  await expectStatus(post("connect", admin, { ...target, storeId: "north-uk" }), 403)
  const { url } = await (await expectStatus(post("connect", admin, target))).json()
  assert.equal(new URL(url).hostname, "auth.sandbox.ebay.com")
  const { rows } = await withAdmin((tx) =>
    tx.query("select user_id,agency_id,store_id from oauth_attempts where client_id=$1", [clientId]),
  )
  assert.deepEqual(rows, [{ user_id: actor.id, agency_id: primary.agencyId, store_id: null }])
  await withAdmin((tx) => tx.query("update clients set business_confirmed=false where id=$1", [clientId]))
  await expectStatus(post("connect", admin, target), 403)
})
