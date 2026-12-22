import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { closeDb, withAdmin, withUser } from "../db"
import { access } from "../lib/server"
import { nextRun, previewReport, reportSchedule, sendDueReports } from "./automation"

type Services = NonNullable<Parameters<typeof sendDueReports>[1]>
type Message = Parameters<Services["send"]>[0]
const outbox: Message[] = []
let time = "2032-02-29T18:00:00Z"
const fake: Services = {
  ready: () => true,
  now: () => new Date(time),
  send: async (mail) => {
    outbox.push(mail)
  },
}
const configure = (client: string, form?: Record<string, unknown>, user = "admin", service = fake) =>
  withUser(user, async (tx) => {
    const ctx = await access(tx, { id: user, name: user, email: user + "@example.test" }, "a", client)
    return reportSchedule(tx, ctx, form, service)
  })
before(async () => {
  delete process.env.DATABASE_URL
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  await withAdmin(async (tx) => {
    await tx.query(
      `insert into agencies(id,name,brand_color) values ('a','Orchid Agency','#652ba9'),('b','Foreign Agency','#000000')`,
    )
    await tx.query(
      `insert into clients(agency_id,id,name) values ('a','one','First Client'),('a','two','Second Client'),('b','three','Other Agency')`,
    )
    await tx.query(`insert into "user" (id,name,email,"emailVerified")
      select x,x,x||'@example.test',x<>'unverified'
      from unnest(array['admin','operator','owner','viewer','unverified','second','outside']) x`)
    await tx.query(`insert into memberships(id,agency_id,client_id,user_id,role) values
      ('admin','a',null,'admin','admin'),('dual','a','one','admin','owner'),
      ('operator','a','one','operator','operator'),('owner','a','one','owner','owner'),
      ('viewer','a','one','viewer','viewer'),('unverified','a','one','unverified','owner'),
      ('second','a','two','second','owner'),('outside','b','three','outside','owner')`)
    await tx.query(`insert into stores(agency_id,client_id,id,name,status,last_synced_at)
      select agency_id,id,id,name,'connected','2032-05-02T01:00:00Z'::timestamptz from clients`)
    await tx.query(`insert into orders(agency_id,client_id,store_id,order_ref,status,total,ordered_at) values
      ('a','one','one','A','shipped',12345,'2032-02-29T23:59:59Z'),
      ('a','one','one','B','shipped',4999,'2032-03-01T00:00:00Z'),
      ('a','one','one','C','shipped',7500,'2032-01-01T00:00:00Z'),
      ('a','two','two','D','shipped',86789,'2032-02-28T05:10:00Z')`)
    await tx.query(`insert into tasks(agency_id,client_id,title,status,internal) values
      ('a','one','Never email this task','done',true),('a','one','External task','done',false)`)
    await tx.query(`update tasks set completed_at='2032-02-29T10:00:00Z'`)
    await tx.query(`insert into notes(agency_id,client_id,body) values('a','one','Confidential note')`)
    await tx.query(`insert into reports(agency_id,client_id,title,period_start,period_end,body)
      values ('a','one','Private draft','2032-02-01','2032-02-29','Draft content')`)
  })
})
after(closeDb)

test("UTC schedule starts at the next boundary and handles year rollover", () => {
  assert.equal(nextRun("weekly", new Date("2032-03-01T07:59:59Z")).toISOString(), "2032-03-01T08:00:00.000Z")
  assert.equal(nextRun("weekly", new Date("2032-03-01T08:00:00Z")).toISOString(), "2032-03-08T08:00:00.000Z")
  assert.equal(nextRun("monthly", new Date("2032-12-01T09:00:00Z")).toISOString(), "2033-01-01T08:00:00.000Z")
})

test("admin previews previous full UTC periods without mail settings, subscriptions or publishing", async () => {
  const preview = (user: string, frequency: string | null, client?: string) =>
    withUser(
      user,
      async (tx) => {
        const ctx = await access(tx, { id: user, name: user, email: user + "@example.test" }, "a", client)
        return previewReport(tx, ctx, frequency, new Date("2032-03-01T00:00:00Z"))
      },
      { snapshot: true },
    )
  for (const role of ["operator", "owner", "viewer"]) {
    await assert.rejects(preview(role, "weekly", "one"), /access/)
  }
  await assert.rejects(preview("admin", "weekly"), /access/)
  await assert.rejects(preview("admin", "monthly", "three"), /access/)
  await assert.rejects(preview("admin", "daily", "one"), /weekly or monthly/)
  await assert.rejects(preview("admin", null, "one"), /weekly or monthly/)
  for (const [frequency, start] of [
    ["weekly", "2032-02-23"],
    ["monthly", "2032-02-01"],
  ]) {
    const response = await preview("admin", frequency, "one")
    assert.equal(response.headers.get("cache-control"), "private, no-store")
    assert.equal(response.headers.get("content-type"), "application/pdf")
    assert.equal(
      response.headers.get("content-disposition"),
      `attachment; filename="performance-${frequency}-${start}.pdf"`,
    )
    const pdf = Buffer.from(await response.arrayBuffer()).toString("ascii")
    assert.equal(Number(response.headers.get("content-length")), pdf.length)
    assert.match(pdf, /^%PDF-1\.4/)
    const strings = Array.from(pdf.matchAll(/<([0-9a-f]+)> Tj/g), (m) =>
      Buffer.from(m[1], "hex").toString("latin1"),
    ).join("\n")
    assert.ok(strings.includes(start + " to 2032-02-29 UTC"))
    assert.match(strings, /First Client/)
    assert.match(strings, /£123\.45/)
    assert.doesNotMatch(strings, /£867\.89|Second Client|£49\.99|Never email|Draft content|Confidential note/)
  }
  await withAdmin(async (tx) => {
    assert.equal((await tx.query("select * from report_schedules")).rowCount, 0)
    assert.equal((await tx.query("select * from report_deliveries")).rowCount, 0)
    assert.equal((await tx.query("select * from reports")).rowCount, 1)
  })
})

test("scheduling is off by default and requires selected, verified external memberships", async () => {
  const schedule = await configure("one")
  assert.equal(schedule.frequency, "off")
  assert.deepEqual(
    schedule.members.map((m) => m.id),
    ["owner", "viewer"],
  )
  for (const member of [
    "operator",
    "dual",
    "admin",
    "unverified",
    "second",
    "outside",
    "owner@example.test",
  ]) {
    await assert.rejects(configure("one", { frequency: "weekly", recipients: [member] }), /verified/)
  }
  for (const user of ["operator", "owner", "viewer"]) {
    await assert.rejects(configure("one", { frequency: "monthly", recipients: ["owner"] }, user), /access/)
  }
  await assert.rejects(
    configure("one", { frequency: "monthly", recipients: ["owner"] }, "admin", {
      ...fake,
      ready: () => false,
    }),
    /unavailable/,
  )
  assert.deepEqual(await sendDueReports(), { processed: 0, sent: 0 })
  assert.deepEqual(await sendDueReports(undefined, fake), { processed: 0, sent: 0 })
})

test("only one mail per selected grant and period, separate addresses, calendar comparison and no private text", async () => {
  await configure("one", { frequency: "monthly", recipients: ["viewer", "owner"] })
  await configure("two", { frequency: "weekly", recipients: ["second"] })
  const direct = await withUser("operator", (tx) => tx.query("select * from report_schedules"))
  assert.equal(direct.rowCount, 0)
  await assert.rejects(
    withUser("operator", (tx) =>
      tx.query(
        `insert into report_schedules(agency_id,client_id,frequency,updated_by) values('a','one','off','operator')`,
      ),
    ),
    { code: "42501" },
  )
  assert.equal((await sendDueReports(undefined, fake)).sent, 0)
  time = "2032-03-01T08:00:00Z"
  const results = await Promise.all([sendDueReports(undefined, fake), sendDueReports(undefined, fake)])
  assert.equal(results[0].sent + results[1].sent, 3)
  assert.equal((await sendDueReports(undefined, fake)).processed, 0)
  assert.deepEqual(outbox.map((m) => m.to).sort(), [
    "owner@example.test",
    "second@example.test",
    "viewer@example.test",
  ])
  for (const mail of outbox) {
    assert.equal(mail.pdf.subarray(0, 8).toString(), "%PDF-1.4")
    assert.match(mail.pdf.toString(), new RegExp(Buffer.from("Orchid Agency").toString("hex")))
    const offset = Number(mail.pdf.toString().match(/startxref\n(\d+)/)?.[1])
    assert.equal(mail.pdf.toString().slice(offset, offset + 4), "xref")
    assert.doesNotMatch(mail.text, /Never email|Confidential|Draft content|External task/)
    if (mail.to.startsWith("second")) {
      assert.match(mail.subject, /2032-02-23 to 2032-02-29/)
      assert.match(mail.text, /£867\.89/)
      assert.doesNotMatch(mail.text, /First Client|£123\.45/)
    } else {
      assert.match(mail.text, /£123\.45/)
      assert.match(mail.text, /2032-01-01 to 2032-01-31/)
      assert.match(mail.text, /£75\.00/)
      assert.match(mail.text, /1 client-visible task completed/)
      assert.match(mail.text, /Incomplete/)
      assert.doesNotMatch(mail.text, /£49\.99|£867\.89|Second Client/)
    }
  }
  assert.equal((await withAdmin((tx) => tx.query("select * from reports where published"))).rowCount, 0)
  assert.equal((await withUser("viewer", (tx) => tx.query("select * from report_deliveries"))).rowCount, 0)
})

test("transient failures retry, ambiguous SMTP outcomes never replay, and revocation wins", async () => {
  time = "2032-03-02T00:00:00Z"
  await configure("one", { frequency: "weekly", recipients: ["owner", "viewer"] })
  await configure("two", { frequency: "off" })
  time = "2032-03-08T08:00:00Z"
  const rejected = {
    ...fake,
    send: async (m: Message) => {
      throw Object.assign(
        new Error("private SMTP details"),
        m.to.startsWith("owner") ? { responseCode: 451 } : { command: "DATA", code: "ETIMEDOUT" },
      )
    },
  }
  assert.deepEqual(await sendDueReports(undefined, rejected), { processed: 2, sent: 0 })
  const history = (await configure("one")).history
  assert.deepEqual(
    history
      .slice(0, 2)
      .map((h) => h.status)
      .sort(),
    ["retry", "unknown"],
  )
  assert.doesNotMatch(JSON.stringify(history), /private SMTP/)
  assert.equal((await sendDueReports(undefined, fake)).processed, 0)
  time = "2032-03-08T08:15:00Z"
  assert.deepEqual(await sendDueReports(undefined, fake), { processed: 1, sent: 1 })
  assert.equal(outbox.at(-1)?.to, "owner@example.test")
  await withAdmin(async (tx) => {
    await tx.query("delete from memberships where id='owner'")
    await tx.query(`update "user" set "emailVerified"=false where id='viewer'`)
  })
  time = "2032-03-15T08:00:00Z"
  assert.equal((await sendDueReports(undefined, fake)).sent, 0)
  assert.equal(outbox.length, 4)
})

test("missing sync coverage defers reports and switching off cancels outstanding retries", async () => {
  await configure("one", { frequency: "off" })
  await configure("two", { frequency: "weekly", recipients: ["second"] })
  await withAdmin((tx) => tx.query("update stores set status='reconnect' where id='two'"))
  time = "2032-03-22T08:05:00Z"
  assert.equal((await sendDueReports(undefined, fake)).sent, 0)
  assert.equal((await configure("two")).history[0].status, "retry")
  await configure("two", { frequency: "off" }, "admin", { ...fake, ready: () => false })
  time = "2032-03-22T09:05:00Z"
  assert.equal((await sendDueReports(undefined, fake)).sent, 0)
  assert.equal((await configure("two")).history[0].status, "cancelled")
})
