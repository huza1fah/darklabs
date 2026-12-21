import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { closeDb, withAdmin, withUser } from "../db"
import { generateWeeklyDrafts } from "./weekly"

before(async () => {
  delete process.env.DATABASE_URL
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  await withAdmin(async (tx) => {
    await tx.query(`insert into agencies (id,name,branding) values
      ('a','Alpha','{"weeklyDrafts":true,"reportTemplate":"From A"}'),
      ('b','Beta','{"weeklyDrafts":true,"assistant":true,"reportTemplate":"From B"}'),
      ('off','Off','{}'),('disabled','Disabled','{"weeklyDrafts":true,"assistant":false}'),
      ('string','String','{"weeklyDrafts":"true"}'),('orphan','Orphan','{"weeklyDrafts":true}')`)
    await tx.query(`insert into "user" (id,name,email)
      select id,id,id || '@weekly.test' from agencies`)
    await tx.query(`insert into memberships (agency_id,user_id,role)
      select id,id,'admin' from agencies where id <> 'orphan'`)
    await tx.query(`insert into memberships (agency_id,user_id,role) values ('a','b','admin')`)
    await tx.query(`insert into clients (agency_id,id,name) select id,id,name from agencies`)
    await tx.query(`insert into clients (agency_id,id,name) values
      ('a','empty','No store'),('a','mixed','One stale store'),('a','stale','Offline')`)
    await tx.query(`insert into stores (agency_id,client_id,id,name,status,last_synced_at)
      select agency_id,id,id,name,case when id='stale' then 'reconnect' else 'connected' end,now()
      from clients where id <> 'empty'`)
    await tx.query(`insert into stores (agency_id,client_id,id,name,status)
      values ('a','mixed','mixed-2','Stale','reconnect')`)
    await tx.query(`insert into memberships (agency_id,user_id,client_id,role)
      values ('a','off','a','viewer')`)
    await tx.query(`insert into orders (agency_id,client_id,store_id,order_ref,ordered_at,status,total) values
      ('a','a','a','1','2026-12-28T00:00:00Z','shipped',9876),
      ('a','a','a','2','2027-01-04T00:00:00Z','shipped',50000),
      ('b','b','b','3','2027-01-03T23:59:59.99Z','shipped',1221)`)
  })
})
after(closeDb)

test("opt-in weekly drafts stay private, use UTC boundaries and remain isolated on retries", async () => {
  const runs = await Promise.all([
    generateWeeklyDrafts(new Date("2027-01-04T00:00:00Z")),
    generateWeeklyDrafts(new Date("2027-01-10T23:59:59Z")),
  ])
  assert.equal(runs[0].created + runs[1].created, 2)
  assert.equal(runs[0].failed + runs[1].failed, 0)
  const read = () =>
    withAdmin((tx) =>
      tx.query(
        "select client_id,period_start::text,period_end::text,body,published from reports order by client_id",
      ),
    )
  const { rows } = await read()
  assert.deepEqual(
    rows.map((r) => r.client_id),
    ["a", "b"],
  )
  assert.ok(
    rows.every((r) => !r.published && r.period_start === "2026-12-28" && r.period_end === "2027-01-03"),
  )
  assert.match(rows[0].body, /^From A\n\nAlpha/)
  assert.match(rows[0].body, /£98\.76/)
  assert.doesNotMatch(rows[0].body, /Beta|£12\.21|£500\.00/)
  assert.match(rows[1].body, /^From B\n\nBeta/)
  assert.match(rows[1].body, /£12\.21/)
  assert.equal(
    (await withUser("off", (tx) => tx.query("select id from reports where client_id='a'"))).rowCount,
    0,
  )
  await withAdmin((tx) => tx.query(`update reports set body='Manual edits',published=(client_id='b')`))
  const retry = await generateWeeklyDrafts(new Date("2027-01-08T16:00:00Z"))
  assert.deepEqual(retry, { created: 0, skipped: 2, failed: 0 })
  const edited = (await read()).rows
  assert.deepEqual(
    edited.map((r) => r.published),
    [false, true],
  )
  assert.ok(edited.every((r) => r.body === "Manual edits"))
})

test("a failed client rolls back independently and a retry only fills the missing week", async (t) => {
  t.mock.method(console, "error", () => {})
  const now = new Date("2027-01-11T08:00:00Z")
  await withAdmin((tx) =>
    tx.query(`alter table reports add constraint simulate_failure
    check (client_id <> 'a' or period_start <> '2027-01-04')`),
  )
  assert.deepEqual(await generateWeeklyDrafts(now), { created: 1, skipped: 0, failed: 1 })
  await withAdmin((tx) => tx.query("alter table reports drop constraint simulate_failure"))
  assert.deepEqual(await generateWeeklyDrafts(now), { created: 1, skipped: 1, failed: 0 })
})
