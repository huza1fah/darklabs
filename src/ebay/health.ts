import { z } from "zod"
import type { Tx } from "../db"
import type { Access } from "../lib/server"
import type { HealthState, SellerProfile } from "./health-sync"
export { fetchHealth, saveHealth } from "./health-sync"

const eventKind = z.enum(["feedback", "return", "dispute"])
const queue = z.enum(["dispatch", "feedback", "return", "dispute", "refund", "review"])
export type HealthKind = z.infer<typeof eventKind>
export type HealthQueue = z.infer<typeof queue>
type Snapshot = {
  store_id: string
  feed: "feedback" | "current" | "projected"
  state: HealthState
  checked_at: string
  synced_at: string | null
  profile: SellerProfile | null
}
type OrderSummary = {
  sales: number
  shipped: number
  refund: number
  review: number
  dispatch: number
  late: number
  soon: number
  undated: number
}
type CaseSummary = { feedback: number; returns: number; disputes: number; overdue: number }
type HealthRow = {
  id: string
  client_id: string
  store_id: string
  reference: string
  occurred_at: string
  due_at: string | null
  source: "ebay" | "staff"
  first_seen_only: boolean
  resolved_at: string | null
  withdrawn_at: string | null
  refund: number | null
  version: string
  overdue: boolean
  soon: boolean
}
export type HealthPage = {
  orders: OrderSummary
  cases: CaseSummary
  snapshots: Snapshot[]
  rows: HealthRow[]
  more: boolean
}

// Operational queues include outstanding cases of any age. Only the sales and
// refund indicators use a rolling window, separately from eBay's own cycles.
const recent =
  "ordered_at >= now()-interval '30 days' and ordered_at<=now() and status not in ('unpaid','cancelled')"
const filter = "agency_id=$1 and ($2::text is null or client_id=$2) and ($3::text is null or store_id=$3)"
const openCase = "resolved_at is null and withdrawn_at is null"
const nextDay = "between now() and now()+interval '24 hours'"

async function report(tx: Tx, ctx: Access, params: URLSearchParams): Promise<HealthPage> {
  const which = queue.parse(params.get("queue") ?? "dispatch")
  const history = z.enum(["open", "closed"]).parse(params.get("history") ?? "open")
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .parse(params.get("page") ?? 1)
  const args = [ctx.agencyId, ctx.clientId ?? null, ctx.storeId ?? null]
  const {
    rows: [orders],
  } = await tx.query<OrderSummary>(
    `select
    count(*) filter(where ${recent})::int sales,
    count(*) filter(where ${recent} and status='shipped')::int shipped,
    count(*) filter(where ${recent} and refund>0)::int refund,
    count(*) filter(where status='disputed')::int review,
    count(*) filter(where status='awaiting_dispatch')::int dispatch,
    count(*) filter(where status='awaiting_dispatch' and ship_by<now())::int late,
    count(*) filter(where status='awaiting_dispatch' and ship_by ${nextDay})::int soon,
    count(*) filter(where status='awaiting_dispatch' and ship_by is null)::int undated
    from orders where ${filter} and (ordered_at>=now()-interval '30 days' or status in ('disputed','awaiting_dispatch'))`,
    args,
  )
  const {
    rows: [cases],
  } = await tx.query<CaseSummary>(
    `select
    count(*) filter(where kind='feedback')::int feedback,
    count(*) filter(where kind='return')::int returns,
    count(*) filter(where kind='dispute')::int disputes,
    count(*) filter(where due_at<now())::int overdue
    from health_events where ${filter} and ${openCase}`,
    args,
  )
  const { rows: snapshots } = await tx.query<Snapshot>(
    `select store_id,feed,state,checked_at,synced_at,profile
    from health_snapshots where ${filter} order by store_id,feed`,
    args,
  )
  const offset = (page - 1) * 25
  const orderFilter =
    which === "dispatch"
      ? "status='awaiting_dispatch'"
      : which === "review"
        ? "status='disputed'"
        : which === "refund"
          ? recent + " and refund>0"
          : null
  const { rows } = orderFilter
    ? await tx.query<HealthRow>(
        `select id,client_id,store_id,order_ref as reference,
      ordered_at as occurred_at,case when status='awaiting_dispatch' then ship_by end due_at,
      'ebay' source,false first_seen_only,null resolved_at,null withdrawn_at,refund,'' as version,
      coalesce(ship_by<now(),false) overdue,coalesce(ship_by ${nextDay},false) soon
      from orders where ${filter} and ${orderFilter}
      order by due_at nulls last,ordered_at desc,id limit 26 offset $4`,
        [...args, offset],
      )
    : await tx.query<HealthRow>(
        `select id,client_id,store_id,reference,occurred_at,due_at,source,
      first_seen_only,resolved_at,withdrawn_at,null refund,xmin::text as version,
      coalesce(due_at<now(),false) overdue,coalesce(due_at ${nextDay},false) soon
      from health_events where ${filter} and kind=$4 and ${history === "open" ? openCase : "not (" + openCase + ")"}
      order by due_at nulls last,occurred_at desc,id limit 26 offset $5`,
        [...args, which, offset],
      )
  return { orders, cases, snapshots, rows: rows.slice(0, 25), more: rows.length > 25 }
}

export async function accountHealth(tx: Tx, ctx: Access, params: URLSearchParams | Record<string, unknown>) {
  const server: typeof import("../lib/server") = await import("../lib/server")
  server.check(ctx.role !== "viewer")
  if (params instanceof URLSearchParams) return report(tx, ctx, params)
  server.check(ctx.staff)
  const { id } = server
  const base = { agencyId: id, clientId: id, storeId: id }
  const form = z
    .discriminatedUnion("operation", [
      z.strictObject({
        ...base,
        operation: z.literal("record"),
        kind: eventKind,
        reference: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/, "Enter only the eBay reference number or ID."),
        occurred: z.iso.date(),
        due: z.iso.date().optional(),
      }),
      z.strictObject({
        ...base,
        operation: z.literal("review"),
        id,
        version: z.string().regex(/^\d{1,12}$/),
        resolved: z.boolean(),
      }),
    ])
    .parse(params)
  server.check(
    form.agencyId === ctx.agencyId &&
      form.clientId === ctx.clientId &&
      (!ctx.storeId || ctx.storeId === form.storeId),
  )
  const args = [ctx.agencyId, form.clientId, form.storeId]
  if (form.operation === "record") {
    server.check(
      form.occurred >= "1970-01-01" && form.occurred <= new Date().toISOString().slice(0, 10),
      "Use a valid date on or before today.",
      400,
    )
    server.check(
      !form.due || (form.kind !== "feedback" && form.due >= form.occurred),
      "Check the response deadline.",
      400,
    )
    const inserted = await tx.query(
      `insert into health_events(agency_id,client_id,store_id,kind,reference,occurred_at,due_at)
      select agency_id,client_id,id,$4,$5,$6::timestamptz,$7::timestamptz from stores
      where agency_id=$1 and client_id=$2 and id=$3 and client_id in (select darklabs.clients('staff'))
      on conflict(store_id,kind,reference) do nothing`,
      [
        ...args,
        form.kind,
        form.reference,
        form.occurred + "T00:00:00Z",
        form.due ? form.due + "T23:59:59Z" : null,
      ],
    )
    server.check(inserted.rowCount === 1, "That reference already exists or the store is unavailable.", 409)
  } else {
    const updated = await tx.query(
      `update health_events set resolved_at=case when $6 then now() end
      where agency_id=$1 and client_id=$2 and store_id=$3 and id=$4 and xmin::text=$5
        and withdrawn_at is null and (resolved_at is null)=$6`,
      [...args, form.id, form.version, form.resolved],
    )
    server.check(
      updated.rowCount === 1,
      "This record has changed. Refresh account health and try again.",
      409,
    )
  }
  return { ok: true }
}
