import { z } from "zod"
import { withAdmin, withUser, type Tx } from "@/db"
import { getDashboard } from "@/reporting/dashboard"
import { dateKey, shiftDate } from "@/reporting/period"
import { type Access, check, id, lockMemberships, title } from "./server"
import { stop } from "./format"
import { type Rule, type RuleConfig, type Kind, type Outcome, noLimit } from "./rule-types"

const config = z
  .object({
    name: title.pipe(z.string().max(100)),
    trigger_kind: z.enum(["stock", "margin", "sales", "target", "feedback", "refunds", "dispatch"]),
    threshold: z.number().int().nonnegative().max(2147483647),
    period_days: z.union([z.literal(7), z.literal(14), z.literal(30)]),
    effect: z.enum(["task", "notify", "report"]),
    member_id: id.nullable(),
  })
  .refine(
    (v) =>
      noLimit(v.trigger_kind)
        ? v.threshold === 0
        : v.trigger_kind === "target" || v.trigger_kind === "stock"
          ? v.threshold > 0
          : v.threshold <= 100 && (v.threshold > 0 || v.trigger_kind === "margin"),
    "Check the threshold for this condition.",
  )
const gbp = (v: number) => (v / 100).toLocaleString("en-GB", { style: "currency", currency: "GBP" })
const guidance: Record<Kind, string> = {
  stock: "Check supplier lead times and prepare a restock.",
  sales: "Compare product sales with the previous period and check stock availability.",
  margin: "Review costs, refunds, ad spend and pricing.",
  refunds: "Check the affected orders for recurring return reasons.",
  feedback: "Review negative feedback and agree a response with the client.",
  dispatch: "Review outstanding dispatches and update tracking.",
  target: "Summarise the strongest products and agree the next monthly target.",
}
type Scope = { agencyId: string; clientId: string; storeId: string }
type Finding = Outcome & { marker: string | null; start: string; end: string }
async function member(tx: Tx, scope: Scope, rule: RuleConfig) {
  if (rule.effect === "report") return null
  const { rows } = await tx.query(
    `select user_id from memberships where agency_id=$1 and id=$2
    and (role='admin' or (role='operator' and client_id=$3))`,
    [scope.agencyId, rule.member_id, scope.clientId],
  )
  return rows[0]?.user_id as string | undefined
}

export async function inspectRule(tx: Tx, scope: Scope, rule: RuleConfig, now: Date): Promise<Finding> {
  const { agencyId, clientId, storeId } = scope
  const { trigger_kind: kind, threshold: limit, period_days: days } = rule
  const today = dateKey(now)
  const range = ["margin", "sales", "refunds"].includes(kind)
  const end = range ? shiftDate(today, -1) : today
  const start = range ? shiftDate(today, -days) : kind === "target" ? today.slice(0, 8) + "01" : today
  function result(met: boolean | null, message: string, marker = "active"): Finding {
    return { met, message, start, end, marker: met ? marker : null }
  }
  const {
    rows: [store],
  } = await tx.query(
    "select status,last_synced_at from stores where agency_id=$1 and client_id=$2 and id=$3",
    [agencyId, clientId, storeId],
  )
  check(store)
  const args = [agencyId, clientId, storeId]
  if (kind === "feedback" || kind === "dispatch" || kind === "stock") {
    const source =
      kind === "feedback"
        ? "select id,reference label from health_events where kind='feedback' and resolved_at is null and withdrawn_at is null"
        : kind === "dispatch"
          ? "select id,order_ref label from orders where status='awaiting_dispatch' and ship_by<$4::timestamptz"
          : "select id,sku||' ('||stock||' left)' label from listings where stock<$4"
    const rows = await tx.query<{ total: number; examples: string[]; ids: string[] }>(
      `with hits as (${source} and agency_id=$1 and client_id=$2 and store_id=$3)
      select count(*)::int total, array(select left(label,120) from hits order by id limit 4) examples,
      array(select id from hits order by id) ids from hits`,
      kind === "feedback" ? args : [...args, kind === "stock" ? limit : now.toISOString()],
    )
    const { total, examples, ids } = rows.rows[0]
    const plural = total !== 1
    const what =
      kind === "feedback"
        ? "open negative feedback item" + (plural ? "s" : "")
        : kind === "dispatch"
          ? "overdue dispatch" + (plural ? "es" : "")
          : (plural ? "listings" : "listing") + " below " + limit + (limit === 1 ? " unit" : " units")
    if (
      kind === "stock" &&
      !total &&
      !(await tx.query("select 1 from listings where store_id=$1 and stock is not null limit 1", [storeId]))
        .rowCount
    )
      return result(null, "No inventory quantities available.")
    if (
      kind === "dispatch" &&
      !total &&
      (
        await tx.query(
          "select 1 from orders where store_id=$1 and status='awaiting_dispatch' and ship_by is null limit 1",
          [storeId],
        )
      ).rowCount
    )
      return result(null, "Some dispatch deadlines are unknown.")
    if (
      kind === "feedback" &&
      !total &&
      !(
        await tx.query(
          "select 1 from health_snapshots where store_id=$1 and feed='feedback' and state='ok'",
          [storeId],
        )
      ).rowCount
    )
      return result(null, "No open feedback recorded. Waiting for eBay feedback access.")
    if (kind !== "feedback" && store.status !== "connected")
      return result(null, "Waiting for a connected store.")
    const more = total - examples.length
    return result(
      total > 0,
      (total || "No") +
        " " +
        what +
        (total ? ": " + examples.join(", ") + (more ? " and " + more + " more" : "") : "") +
        ".",
      JSON.stringify(ids),
    )
  }
  if (store.status !== "connected" || !store.last_synced_at || dateKey(new Date(store.last_synced_at)) < end)
    return result(null, "Waiting for orders up to " + end + ".")
  const d = await getDashboard(tx, { ...scope, start, end }, "none")
  const t = d.totals
  if (kind === "target")
    return result(t.sales >= limit, gbp(t.sales) + " so far this month, against " + gbp(limit) + ".", start)
  if (kind === "sales") {
    const baseline = d.previous.sales
    if (!baseline) return result(null, "The previous period has no sales to compare.")
    return result(
      (baseline - t.sales) * 100 >= baseline * limit,
      "Sales were " +
        gbp(t.sales) +
        ", against " +
        gbp(baseline) +
        " in the " +
        days +
        " days before (" +
        (t.sales < baseline ? "down " : "up ") +
        Math.abs(d.change.sales ?? 0) +
        "%).",
    )
  }
  if (!t.sales) return result(null, "No sales in the selected days.")
  if (kind === "margin" && t.profit == null)
    return result(null, "Profit needs complete fees and product costs.")
  const value = kind === "refunds" ? t.refunds : t.profit!
  const rate = (value * 100) / t.sales
  return result(
    kind === "refunds" ? rate >= limit : rate < limit,
    kind === "refunds"
      ? "Refunds are " + rate.toFixed(2) + "% of " + gbp(t.sales) + " in sales."
      : "The margin is " + rate.toFixed(2) + "% on " + gbp(t.sales) + " in sales, after recorded expenses.",
  )
}

type SavedRule = Rule & { matched: string | null }
function isNewMatch(previous: string | null, current: string | null) {
  if (!previous?.startsWith("[") || !current?.startsWith("[")) return previous !== current
  const prior = new Set<string>(JSON.parse(previous))
  return (JSON.parse(current) as string[]).some((id) => !prior.has(id))
}
async function evaluate(tx: Tx, rule: SavedRule, now: Date) {
  const { agency_id: agencyId, client_id: clientId, store_id: storeId } = rule
  const scope = { agencyId, clientId, storeId }
  const recipient = await member(tx, scope, rule)
  if (recipient === undefined) {
    await tx.query(
      "update automation_rules set enabled=false,revision=revision+1,checked_at=now(),last_result='Paused because the teammate no longer has access.' where id=$1",
      [rule.id],
    )
    return
  }
  const finding = await inspectRule(tx, scope, rule, now)
  const { marker, message, met, start, end } = finding
  let label = met === null ? "Waiting" : met ? "Already handled" : "No match"
  if (met && isNewMatch(rule.matched, marker)) {
    const name = (await tx.query("select name from stores where id=$1", [storeId])).rows[0].name
    const summary = stop(rule.name + " at " + name) + " " + message
    const description =
      message +
      "\n\n" +
      guidance[rule.trigger_kind] +
      "\n\nBased on " +
      (start === end ? start : start + " to " + end) +
      " (UTC)."
    const heading = Array.from(rule.name + " at " + name)
      .slice(0, 145)
      .join("")
    let resource: string | null = null
    let created = true
    if (rule.effect === "task") {
      const result = await tx.query(
        `insert into tasks(agency_id,client_id,title,description,internal,priority,assignee_id,due_date,action_key)
        values($1,$2,$3,$4,true,'high',$5,$6,$7) on conflict(agency_id,client_id,action_key) where action_key is not null and status<>'done'
        do nothing returning id`,
        [
          agencyId,
          clientId,
          heading,
          description,
          recipient,
          shiftDate(dateKey(now), 1),
          "automation/" + rule.id,
        ],
      )
      resource = result.rows[0]?.id
      created = !!resource
    }
    if (rule.effect === "report") {
      const d = await getDashboard(tx, { ...scope, start, end }, "top")
      const t = d.totals
      const details = [
        description,
        "Sales " + gbp(t.sales) + " across " + t.orders + " orders. Refunds " + gbp(t.refunds) + ".",
        t.profit == null ? "Profit is incomplete." : "Profit after recorded expenses " + gbp(t.profit) + ".",
        d.products[0]?.sales
          ? "Leading product: " + d.products[0].title + ", " + gbp(d.products[0].sales) + "."
          : "",
      ]
        .filter(Boolean)
        .join("\n")
      resource = (
        await tx.query(
          "insert into reports(agency_id,client_id,title,body,period_start,period_end,published) values($1,$2,$3,$4,$5,$6,false) returning id",
          [agencyId, clientId, heading, details, start, end],
        )
      ).rows[0].id
    }
    if (created) {
      await tx.query(
        `insert into automation_events(agency_id,client_id,store_id,rule_id,effect,summary,member_id,resource_id)
        values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [agencyId, clientId, storeId, rule.id, rule.effect, summary, rule.member_id, resource],
      )
      label =
        rule.effect === "report"
          ? "Draft created"
          : rule.effect === "notify"
            ? "Notification sent"
            : "Task created"
    } else label = "Task already open"
  }
  await tx.query("update automation_rules set matched=$2,last_result=$3,checked_at=$4 where id=$1", [
    rule.id,
    met === null ? rule.matched : marker,
    label + " · " + message,
    now.toISOString(),
  ])
}

export async function rules(tx: Tx, ctx: Access, params: URLSearchParams | Record<string, unknown>) {
  const { agencyId, clientId, storeId, user } = ctx
  if (!(params instanceof URLSearchParams) && params.op === "seen") {
    check(ctx.staff)
    check(
      (
        await tx.query(
          "update automation_events set seen_at=now() where id=$1 and agency_id=$2 and seen_at is null and member_id in(select id from memberships where user_id=$3)",
          [id.parse(params.id), agencyId, user.id],
        )
      ).rowCount,
    )
    return { ok: true }
  }
  check(ctx.role === "admin")
  if (params instanceof URLSearchParams) {
    const filter =
      " where agency_id=$1 and ($2::text is null or client_id=$2) and ($3::text is null or store_id=$3)"
    const args = [agencyId, clientId || null, storeId || null]
    return {
      rules: (
        await tx.query(
          "select id,agency_id,client_id,store_id,name,trigger_kind,threshold,period_days,effect,member_id,enabled,revision,checked_at,last_result from automation_rules" +
            filter +
            " order by enabled desc,created_at desc",
          args,
        )
      ).rows,
      history: (
        await tx.query(
          "select id,client_id,store_id,summary,effect,resource_id,created_at from automation_events" +
            filter +
            " order by created_at desc limit 30",
          args,
        )
      ).rows,
    }
  }
  check(clientId && storeId)
  const scope = { agencyId, clientId, storeId }
  const op = z.enum(["preview", "save", "toggle", "check"]).parse(params.op)
  const args = [agencyId, clientId, storeId]
  if (op === "preview" || op === "save") {
    const spec = config.parse(params)
    if (spec.effect === "report") spec.member_id = null
    check(
      (await member(tx, scope, spec)) !== undefined,
      "Choose an agency admin or an operator for this client.",
      400,
    )
    if (op === "preview") {
      const { met, message } = await inspectRule(tx, scope, spec, new Date())
      return { met, message }
    }
    const values = [
      ...args,
      user.id,
      spec.name,
      spec.trigger_kind,
      spec.threshold,
      spec.period_days,
      spec.effect,
      spec.member_id,
      z.boolean().parse(params.enabled),
    ]
    if (params.id) {
      check(
        (
          await tx.query(
            `update automation_rules set creator_id=$4,name=$5,trigger_kind=$6,threshold=$7,period_days=$8,
        effect=$9,member_id=$10,enabled=$11,revision=revision+1,matched=null,checked_at=null,last_result=null
        where agency_id=$1 and client_id=$2 and store_id=$3 and id=$12 and revision=$13`,
            [...values, id.parse(params.id), z.number().int().parse(params.revision)],
          )
        ).rowCount,
        "Somebody else changed this rule first, so this didn’t go through.",
        409,
      )
    } else {
      await tx.query(
        `insert into automation_rules(agency_id,client_id,store_id,creator_id,name,trigger_kind,threshold,period_days,effect,member_id,enabled)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        values,
      )
    }
    return { ok: true }
  }
  const {
    rows: [rule],
  } = await tx.query<SavedRule>(
    "select * from automation_rules where agency_id=$1 and client_id=$2 and store_id=$3 and id=$4 and revision=$5 for update",
    [...args, id.parse(params.id), z.number().int().parse(params.revision)],
  )
  check(rule, "Somebody else changed this rule first, so this didn’t go through.", 409)
  if (op === "toggle") {
    const active = z.boolean().parse(params.enabled)
    if (active)
      check(
        (await member(tx, scope, rule)) !== undefined,
        "Choose somebody who is still on the team first.",
        409,
      )
    await tx.query(
      "update automation_rules set enabled=$2,creator_id=$3,checked_at=null,last_result=null,revision=revision+1 where id=$1",
      [rule.id, active, user.id],
    )
  } else {
    check(rule.enabled, "Turn the rule on before checking it.", 409)
    rule.creator_id = user.id
    await tx.query("update automation_rules set creator_id=$1 where id=$2", [user.id, rule.id])
    await evaluate(tx, rule, new Date())
  }
  return { ok: true }
}

export async function runRules(signal?: AbortSignal, now = new Date()) {
  await withAdmin((tx) =>
    tx.query(`update automation_rules a set enabled=false,revision=revision+1,
    checked_at=now(),last_result='Paused because the creator is no longer an administrator.'
    where enabled and not exists(select 1 from memberships m where m.agency_id=a.agency_id
    and m.user_id=a.creator_id and m.role='admin')`),
  )
  const { rows } = await withAdmin((tx) =>
    tx.query<Rule>(
      `select id,agency_id,creator_id from automation_rules where enabled
    and (checked_at is null or checked_at<=$1::timestamptz-interval '14 minutes')
    order by checked_at nulls first,id limit 200`,
      [now.toISOString()],
    ),
  )
  let failed = 0
  for (const row of rows) {
    if (signal?.aborted) break
    try {
      await withUser(row.creator_id || "removed", async (tx) => {
        await lockMemberships(tx, row.agency_id)
        const {
          rows: [rule],
        } = await tx.query<SavedRule>(
          `select * from automation_rules where id=$1 and enabled and creator_id=$2 and
          (checked_at is null or checked_at<=$3::timestamptz-interval '14 minutes') for update skip locked`,
          [row.id, row.creator_id, now.toISOString()],
        )
        if (rule) await evaluate(tx, rule, now)
      })
    } catch {
      failed++
    }
  }
  return { failed }
}
