import { test, after, before } from "node:test"
import assert from "node:assert/strict"
import { GET, POST } from "@/app/api/platform/[action]/route"
import { POST as signIn } from "@/app/api/auth/[...all]/route"
import { closeDb, withAdmin, withUser } from "@/db"
import { demoPassword } from "./server"
import { runRules } from "./rules"
import { reconcile } from "@/ebay/data"
import type { RulesView } from "./rule-types"

const origin = "http://localhost:3000"
const scope = { agencyId: "darklabs", clientId: "form", storeId: "forma-uk" }
const cookies: Record<string, string> = {}
const db = (s: string, ...params: unknown[]) => withAdmin((tx) => tx.query(s, params))
const headers = (actor: string) => ({
  origin,
  cookie: cookies[actor] || "",
  "content-type": "application/json",
})
const spec = {
  name: "Check low stock",
  trigger_kind: "stock",
  threshold: 99999,
  period_days: 7,
  effect: "task",
  member_id: "",
  enabled: false,
}
async function request(actor: string, body?: object, status = 200, action = "rules") {
  const url = origin + "/api/platform/" + action + "?" + new URLSearchParams(scope)
  const init = body
    ? { method: "POST", headers: headers(actor), body: JSON.stringify({ ...scope, ...body }) }
    : { headers: headers(actor) }
  const res = await (body ? POST : GET)(new Request(url, init), { params: Promise.resolve({ action }) })
  const data = await res.json()
  assert.equal(res.status, status, data.error)
  return data
}
const all = (): Promise<RulesView> => request("admin")
const find = async (name: string) => (await all()).rules.find((r) => r.name === name)!
const check = async (name: string) => {
  const { id, revision } = await find(name)
  return request("admin", { op: "check", id, revision })
}
before(async () => {
  for (const k of [
    "DATABASE_URL",
    "BETTER_AUTH_SECRET",
    "DARKLABS_EBAY_DIR",
    "DARKLABS_EBAY_KEY",
    "SMTP_URL",
    "SMTP_FROM",
  ])
    delete process.env[k]
  Object.assign(process.env, { DARKLABS_DEMO: "1", PGLITE_DIR: "memory://", BETTER_AUTH_URL: origin })
  await request("anonymous", undefined, 401)
  for (const key of ["operator", "admin", "owner", "other"]) {
    const res = await signIn(
      new Request(origin + "/api/auth/sign-in/email", {
        method: "POST",
        headers: headers(key),
        body: JSON.stringify({ email: key + "@darklabs.test", password: demoPassword }),
      }),
    )
    assert.equal(res.status, 200)
    cookies[key] = res.headers
      .getSetCookie()
      .map((s) => s.split(";")[0])
      .join("; ")
  }
  spec.member_id = (
    await db("select id from memberships where client_id='form' and role='operator'")
  ).rows[0].id
  await db("update stores set last_synced_at=now() where id='forma-uk'")
})
after(closeDb)

test("only admins can preview and save, recipients must belong to this client, preview never writes", async () => {
  for (const who of ["operator", "owner", "other"]) {
    await request(who, undefined, 403)
    await request(who, { ...spec, op: "save" }, 403)
  }
  const wrong = (await db("select id from memberships where client_id='north' and role='operator'")).rows[0]
    .id
  await request("admin", { ...spec, op: "save", member_id: wrong }, 400)
  await request("admin", { ...spec, op: "save", threshold: 0 }, 400)
  const preview = await request("admin", { ...spec, op: "preview" })
  assert.equal(preview.met, true)
  assert.deepEqual(Object.keys(preview).sort(), ["message", "met"])
  assert.deepEqual(await all(), { rules: [], history: [] })
})
test("paused rule requires enable, stale version is rejected and repeated checks create one internal task", async () => {
  await request("admin", { ...spec, op: "save" })
  const { id, revision } = await find(spec.name)
  await request("admin", { id, revision, op: "check" }, 409)
  await request("admin", { id, revision, op: "toggle", enabled: true })
  await request("admin", { id, revision, op: "toggle", enabled: false }, 409)
  assert.equal((await runRules()).failed, 0)
  await check(spec.name)
  const { history } = await all()
  assert.equal(history.length, 1)
  const task = history[0].resource_id
  const recorded = await db("select internal,priority,assignee_id from tasks where id=$1", task)
  assert.equal(recorded.rows[0].internal, true)
  assert.equal(recorded.rows[0].priority, "high")
  const owner = (await db("select user_id from memberships where role='owner' and client_id='form'")).rows[0]
    .user_id
  await withUser(owner, async (tx) => {
    for (const table of ["automation_rules", "automation_events"])
      assert.equal((await tx.query("select id from " + table)).rowCount, 0)
    assert.equal((await tx.query("select id from tasks where id=$1", [task])).rowCount, 0)
  })
})
test("notification visibility, acknowledgement, resolving issues and encountering new ones", async () => {
  const add = async (ref: string) =>
    db(
      "insert into health_events(agency_id,client_id,store_id,kind,reference,occurred_at) values ('darklabs','form','forma-uk','feedback',$1,now())",
      ref,
    )
  const name = "Check feedback"
  await add("one")
  await add("two")
  await request("admin", {
    ...spec,
    name,
    op: "save",
    effect: "notify",
    trigger_kind: "feedback",
    threshold: 0,
    enabled: true,
  })
  await check(name)
  const inbox = async (actor: string) => (await request(actor, undefined, 200, "workspace")).notices
  assert.equal((await inbox("admin")).length, 0)
  const notes = await inbox("operator")
  assert.equal(notes.length, 1)
  await request("admin", { id: notes[0].id, op: "seen" }, 403)
  await request("operator", { id: notes[0].id, op: "seen" })
  await db("update health_events set resolved_at=now() where reference='one'")
  await check(name)
  assert.equal((await inbox("operator")).length, 0)
  await add("three")
  await check(name)
  assert.equal((await inbox("operator")).length, 1)
})
test("reports are drafts and incomplete cost data blocks margin triggers", async () => {
  const name = "Prepare investigation"
  await request("admin", { ...spec, name, op: "save", effect: "report", enabled: true })
  await check(name)
  await check(name)
  const reports = (await all()).history.filter((e) => e.effect === "report")
  assert.equal(reports.length, 1)
  const draft = (await db("select published,body from reports where id=$1", reports[0].resource_id)).rows[0]
  assert.equal(draft.published, false)
  assert.match(draft.body, /Sales/)
  for (const trigger_kind of ["sales", "target", "refunds", "dispatch"]) {
    const p = await request("admin", {
      ...spec,
      op: "preview",
      trigger_kind,
      threshold: trigger_kind === "dispatch" ? 0 : 1,
    })
    assert.ok(p.message)
  }
  await db("delete from costs where store_id='forma-uk'")
  await withAdmin((tx) =>
    reconcile(tx, { agency_id: scope.agencyId, client_id: scope.clientId, store_id: scope.storeId }),
  )
  const margin = await request("admin", { ...spec, op: "preview", trigger_kind: "margin", threshold: 15 })
  assert.equal(margin.met, null)
})
test("background job pauses rules if recipients or creators lose access", async () => {
  await db("delete from memberships where id=$1", spec.member_id)
  await db("update automation_rules set checked_at=null")
  assert.equal((await runRules()).failed, 0)
  assert.equal((await find(spec.name)).enabled, false)
  await db("update automation_rules set creator_id=null where enabled")
  assert.equal((await runRules()).failed, 0)
  assert.ok((await all()).rules.every((r) => !r.enabled))
})
