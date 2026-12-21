import { z } from "zod"
import { isDemo, withAdmin, withUser, type Tx } from "../db"
import { availability } from "../lib/availability"
import { mailFrom, mailReady, mailTransport } from "../lib/mail-transport"
import { check, email, id, origin, type Access } from "../lib/server"
import { performanceReport } from "./automation-pdf"
import { getDashboard } from "./dashboard"
import { dateKey, shiftDate } from "./period"

type Frequency = "weekly" | "monthly"
type Delivery = {
  id: string
  agency_id: string
  client_id: string
  membership_id: string
  frequency: Frequency
  period_start: string
  period_end: string
  attempts: number
  admin: string | null
}
type Mail = { id: string; to: string; subject: string; text: string; pdf: Buffer }
type Services = { ready: () => boolean; send: (mail: Mail) => Promise<void>; now: () => Date }
const production: Services = {
  now: () => new Date(),
  ready: () => !isDemo() && !availability().portalOnly && mailReady(),
  async send({ id, to, subject, text, pdf }) {
    const transport = mailTransport()
    try {
      await transport.sendMail({
        from: mailFrom(),
        to,
        subject,
        text,
        messageId: `<report-${id}@${new URL(origin()).hostname}>`,
        attachments: [{ filename: "performance.pdf", content: pdf, contentType: "application/pdf" }],
      })
    } finally {
      transport.close()
    }
  },
}

// UTC wall-clock calculations avoid DST and month-end rollover.
export function nextRun(frequency: Frequency, now: Date) {
  const date = new Date(now)
  date.setUTCHours(8, 0, 0, 0)
  if (frequency === "weekly") {
    date.setUTCDate(date.getUTCDate() + ((8 - date.getUTCDay()) % 7))
    if (date <= now) date.setUTCDate(date.getUTCDate() + 7)
  } else {
    date.setUTCDate(1)
    if (date <= now) date.setUTCMonth(date.getUTCMonth() + 1)
  }
  return date
}

function prior(frequency: Frequency, boundary: string) {
  const end = shiftDate(boundary, -1)
  const start = frequency === "weekly" ? shiftDate(boundary, -7) : end.slice(0, 8) + "01"
  return { start, end }
}

// Exclude admins who added their own business. Each recipient must have a
// currently verified mailbox and an explicit external membership in this client.
const external = `
  from memberships m join "user" u on u.id=m.user_id
  where m.agency_id=$1 and m.client_id=$2 and m.role in ('owner','viewer')
    and u."emailVerified" and not exists (
      select 1 from memberships staff where staff.agency_id=m.agency_id
      and staff.user_id=m.user_id and staff.role in ('admin','operator'))`

export async function reportSchedule(
  tx: Tx,
  ctx: Access,
  form?: Record<string, unknown>,
  services = production,
) {
  const { agencyId, clientId, role, user } = ctx
  check(role === "admin" && clientId)
  const scope = [agencyId, clientId]
  const available = services.ready()
  const { rows: members } = await tx.query<{ id: string; email: string; role: string; name: string }>(
    `select m.id,u.email,m.role,u.name ${external} order by u.name,m.id`,
    scope,
  )
  if (form !== undefined) {
    const frequency = z.enum(["off", "weekly", "monthly"]).parse(form.frequency)
    const recipients =
      frequency === "off"
        ? []
        : z.array(id).min(1, "Choose at least one recipient.").max(25).parse(form.recipients)
    check(available || frequency === "off", "Email delivery or the reporting worker is unavailable.", 409)
    check(
      new Set(recipients).size === recipients.length &&
        recipients.every((r) => members.some((m) => m.id === r)),
      "Choose verified owners or viewers from this client.",
      400,
    )
    const next = frequency === "off" ? null : nextRun(frequency, services.now()).toISOString()
    await tx.query(
      `insert into report_schedules(agency_id,client_id,frequency,recipient_ids,next_run_at,updated_by)
      values ($1,$2,$3,$4::text[],$5::timestamptz,$6)
      on conflict (agency_id,client_id) do update set frequency=excluded.frequency,
        recipient_ids=excluded.recipient_ids, next_run_at=excluded.next_run_at,
        updated_by=excluded.updated_by, updated_at=clock_timestamp()`,
      [...scope, frequency, recipients, next, user.id],
    )
  }
  const {
    rows: [schedule],
  } = await tx.query(
    "select frequency,recipient_ids,next_run_at from report_schedules where agency_id=$1 and client_id=$2",
    scope,
  )
  const recipients = members.filter((m) => schedule?.recipient_ids.includes(m.id)).map((m) => m.id)
  const { rows: history } = await tx.query(
    `select id, membership_id, period_start::text, period_end::text, status, attempts, reason, retry_at
     from report_deliveries where agency_id=$1 and client_id=$2 order by created_at desc,id limit 10`,
    scope,
  )
  return {
    available,
    members,
    recipients,
    frequency: schedule?.frequency ?? "off",
    nextRun: schedule?.next_run_at ?? null,
    history,
  }
}

async function enqueue(now: Date) {
  await withAdmin(async (tx) => {
    // A crash after SMTP accepted a message is ambiguous. Never blindly resend it.
    await tx.query(
      `update report_deliveries set status='unknown',reason='Check mail logs before resending.'
      where status='sending' and updated_at < $1::timestamptz - interval '15 minutes'`,
      [now.toISOString()],
    )
    const { rows } = await tx.query<{ id: string; frequency: Frequency }>(
      `select id,frequency
      from report_schedules where next_run_at <= $1::timestamptz
      order by next_run_at,id limit 100 for update skip locked`,
      [now.toISOString()],
    )
    for (const row of rows) {
      // On recovery after a long outage send only the latest complete period.
      const next = nextRun(row.frequency, now)
      const boundary = prior(row.frequency, dateKey(next)).start
      const { start, end } = prior(row.frequency, boundary)
      await tx.query(
        `insert into report_deliveries
          (agency_id,client_id,frequency,membership_id,period_start,period_end,created_at,updated_at)
        select agency_id,client_id,frequency,unnest(recipient_ids),$2::date,$3::date,clock_timestamp(),$4
          from report_schedules where id=$1 on conflict do nothing`,
        [row.id, start, end, now.toISOString()],
      )
      await tx.query("update report_schedules set next_run_at=$2 where id=$1", [row.id, next.toISOString()])
    }
  })
}

async function claim(now: Date) {
  return withAdmin(async (tx) => {
    const {
      rows: [job],
    } = await tx.query<Delivery>(
      `
      with candidate as (
        select id from report_deliveries where status='queued'
          or (status='retry' and retry_at <= $1::timestamptz)
        order by created_at,id limit 1 for update skip locked
      )
      update report_deliveries d set status='sending',updated_at=$1::timestamptz,
        attempts=attempts+1, retry_at=null,reason=null
      from candidate where d.id=candidate.id
      returning d.id,d.agency_id,d.client_id,d.frequency,d.membership_id,d.period_start::text,
       d.period_end::text,d.attempts,
       (select min(user_id) from memberships where agency_id=d.agency_id and role='admin') admin`,
      [now.toISOString()],
    )
    return job
  })
}

async function buildReport(
  tx: Tx,
  scope: { agencyId: string; clientId: string; start: string; end: string },
  frequency: Frequency,
  preview = false,
) {
  const { agencyId, clientId, start, end } = scope
  const {
    rows: [meta],
  } = await tx.query(
    `
        select a.name agency,a.brand_color colour,c.name client,
          bool_and(s.status='connected' and s.last_synced_at is not null
                    and s.last_synced_at >= $3::timestamptz) ready,
          bool_or(s.last_synced_at is not null) synced
        from agencies a join clients c on c.agency_id=a.id
        left join stores s on s.client_id=c.id and s.agency_id=a.id
        where a.id=$1 and c.id=$2 and a.id in (select darklabs.agencies('admin'))
        group by a.id,c.id`,
    [agencyId, clientId, shiftDate(end, 1) + "T00:00:00Z"],
  )
  check(meta)
  if (!preview && !meta.ready) throw new Incomplete()
  const current = await getDashboard(tx, scope, "none")
  check(meta.synced || current.totals.orders, "Sync a store before previewing this client's report.", 409)
  const prev = prior(frequency, start)
  const previous =
    frequency === "weekly" ? current.previous : (await getDashboard(tx, { ...scope, ...prev }, "none")).totals
  const {
    rows: [tasks],
  } = await tx.query(
    `select
       count(*) filter(where completed_at >= $3::timestamptz and completed_at < $4::timestamptz)::int completed,
       count(*) filter(where status<>'done')::int open
       from tasks where agency_id=$1 and client_id=$2 and not internal`,
    [agencyId, clientId, start + "T00:00:00Z", shiftDate(end, 1) + "T00:00:00Z"],
  )
  return performanceReport({
    ...meta,
    ...tasks,
    current,
    previous,
    start,
    end,
    previousStart: prev.start,
    previousEnd: prev.end,
  })
}

export async function previewReport(tx: Tx, ctx: Access, frequency: string | null, now = new Date()) {
  const { agencyId, clientId, role } = ctx
  check(role === "admin" && clientId)
  check(frequency === "weekly" || frequency === "monthly", "Choose a weekly or monthly report.", 400)
  const today = dateKey(now)
  const boundary =
    frequency === "weekly" ? shiftDate(today, -((now.getUTCDay() + 6) % 7)) : today.slice(0, 8) + "01"
  const { start, end } = prior(frequency, boundary)
  const { pdf } = await buildReport(tx, { agencyId, clientId, start, end }, frequency, true)
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(pdf.length),
      "Content-Disposition": `attachment; filename="performance-${frequency}-${start}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

async function prepare(job: Delivery) {
  const { admin, agency_id: agencyId, client_id: clientId, period_start: start, period_end: end } = job
  if (!admin) return null
  return withUser(
    admin,
    async (tx) => {
      const enabled = await tx.query(
        `
        select 1 from report_schedules s join report_deliveries d
          on d.agency_id=s.agency_id and d.client_id=s.client_id
        where s.agency_id=$1 and s.client_id=$2 and d.id=$3 and d.status='sending' and d.frequency=s.frequency
          and d.membership_id=any(s.recipient_ids) and d.created_at>=s.updated_at`,
        [agencyId, clientId, job.id],
      )
      if (!enabled.rowCount) return null
      return buildReport(tx, { agencyId, clientId, start, end }, job.frequency)
    },
    { snapshot: true },
  )
}

class Incomplete extends Error {}

async function processDelivery(job: Delivery, services: Services) {
  let attempted = false
  let status = "cancelled"
  let reason: string | null = "Schedule or recipient changed."
  try {
    const report = await prepare(job)
    if (report && services.ready()) {
      // Hold the selected grant, verified identity and schedule through the
      // SMTP handoff. A removal cannot race the final authorisation check.
      const sent = await withAdmin(async (tx) => {
        const {
          rows: [recipient],
        } = await tx.query(
          `select u.email ${external}
          and m.id=$3 for share of m,u`,
          [job.agency_id, job.client_id, job.membership_id],
        )
        if (!recipient || !email.safeParse(recipient.email).success) return false
        const valid = await tx.query(
          `select 1 from report_deliveries d
          join report_schedules s on s.agency_id=d.agency_id and s.client_id=d.client_id
          join memberships a on a.agency_id=s.agency_id and a.role='admin' and a.user_id=$2
          where d.id=$1 and d.status='sending' and d.frequency=s.frequency
          and d.created_at>=s.updated_at and d.membership_id=any(s.recipient_ids)
          for share of d,s,a`,
          [job.id, job.admin],
        )
        if (!valid.rowCount) return false
        attempted = true
        await services.send({
          id: job.id,
          to: recipient.email,
          subject: `Performance report · ${job.period_start} to ${job.period_end}`,
          ...report,
        })
        return true
      })
      if (sent) {
        status = "sent"
        reason = null
      }
    }
  } catch (error) {
    const e = error as { code?: string; responseCode?: number; command?: string }
    const rejected = Number(e?.responseCode) >= 400
    const safe = !attempted || rejected || ["EDNS", "EAUTH"].includes(e?.code ?? "") || e?.command === "CONN"
    status = !safe ? "unknown" : job.attempts < 4 && !(Number(e?.responseCode) >= 500) ? "retry" : "failed"
    reason =
      error instanceof Incomplete
        ? "Waiting for all stores to sync through the report period."
        : !safe
          ? "Mail acceptance uncertain. Check mail logs."
          : attempted
            ? "Mail server unavailable or delivery rejected."
            : "Could not prepare the report."
  }
  const now = services.now()
  const retry =
    status === "retry"
      ? new Date(now.getTime() + [15, 60, 240][job.attempts - 1] * 60000).toISOString()
      : null
  await withAdmin((tx) =>
    tx.query(
      `update report_deliveries set status=$2,reason=$3,retry_at=$4,updated_at=$5
    where id=$1 and status='sending'`,
      [job.id, status, reason, retry, now.toISOString()],
    ),
  )
  return status
}

export async function sendDueReports(signal?: AbortSignal, services = production) {
  const result = { processed: 0, sent: 0 }
  if (signal?.aborted || !services.ready()) return result
  await enqueue(services.now())
  while (!signal?.aborted && result.processed < 50) {
    const job = await claim(services.now())
    if (!job) break
    const status = await processDelivery(job, services)
    result.processed++
    if (status === "sent") result.sent++
  }
  return result
}
