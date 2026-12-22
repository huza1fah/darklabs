import { type Tx, isDemo } from "@/db"
import { type Access, check, json, Problem } from "./server"
import { availability, canManageEbay } from "./availability"
import { type Workspace, dateBefore, today } from "./models"
import { getDashboard, assistant } from "@/reporting"
import { period } from "@/reporting/period"
import { billable, expenseJoin, orderProfit } from "@/reporting/profit"
import { ebayConfigured } from "@/ebay"
import { z } from "zod"
import { reportSchedule, previewReport } from "@/reporting/automation"
import { accountHealth } from "@/ebay/health"
import { advertising } from "@/reporting/advertising"
import { listingReview } from "./listing-review"
import { rules } from "./rules"
import { signals } from "./action-task"
import { mailReady, canSetSender } from "./mail-transport"

export async function read(action: string, p: URLSearchParams, tx: Tx, ctx: Access) {
  const { user, agencyId, clientId, storeId, role, staff, agency, agencies, clients } = ctx
  const scope = {
    agencyId,
    clientId,
    storeId,
    start: p.get("start") || dateBefore(30),
    end: p.get("end") || today(),
  }
  const dates = period(scope.start, scope.end)
  const group = [agencyId, clientId || null]
  const filter = "agency_id=$1 and ($2::text is null or client_id=$2)"
  if (action === "workspace") {
    const financeConfigured =
      !isDemo() &&
      ebayConfigured() &&
      !!(process.env.EBAY_SIGNING_PRIVATE_KEY && process.env.EBAY_SIGNING_KEY_JWE)
    const { rows: stores } = await tx.query(
      "select id,client_id,name,status,last_synced_at,progress,can_publish,can_analyse from stores where agency_id=$1 and client_id in (select darklabs.clients('data')) order by name,id",
      [agencyId],
    )
    const { rows: feeds } = !staff
      ? { rows: [] }
      : await tx.query(
          "select distinct on (store_id,kind) store_id,kind,status,finished_at,error,retry_at from sync_history where " +
            filter +
            " order by store_id,kind,started_at desc",
          group,
        )
    const { rows: reports } = await tx.query(
      "select id,client_id,title,body,published,period_start::text,period_end::text,created_at from reports where " +
        filter +
        " order by created_at desc",
      group,
    )
    const { rows: tasks } =
      role === "viewer"
        ? { rows: [] }
        : await tx.query(
            "select id,client_id,title,description,assignee_id,status,priority,due_date::text,internal,action_key from tasks where " +
              filter +
              " order by (status='done'),due_date nulls last,created_at desc",
            group,
          )
    const { rows: notes } =
      role === "viewer"
        ? { rows: [] }
        : await tx.query(
            "select id,client_id,body,internal,author_id,created_at from notes where " +
              filter +
              " order by created_at desc",
            group,
          )
    const { rows: people } = !staff
      ? { rows: [] }
      : await tx.query(
          'select m.id,m.user_id,m.role,m.client_id,u.name,u.email from memberships m join "user" u on u.id=m.user_id where m.agency_id=$1 order by u.name',
          [agencyId],
        )
    const { rows: invitations } =
      role !== "admin"
        ? { rows: [] }
        : await tx.query(
            "select id,email,client_id,role,expires_at from invitations where agency_id=$1 and accepted_at is null and expires_at>now() order by created_at desc",
            [agencyId],
          )
    const { rows: edits } =
      role === "viewer"
        ? { rows: [] }
        : await tx.query(
            `select client_id,count(*) filter(where status='pending')::int pending,
              count(*) filter(where status='approved')::int approved
              from listing_drafts where ${filter} and status in ('pending','approved') group by client_id order by client_id`,
            group,
          )
    const dashboard = role === "viewer" ? null : await getDashboard(tx, scope)
    if (role !== "admin") delete agency.branding.inviteTemplate
    if (role === "viewer") {
      delete agency.branding.reportTemplate
      for (const client of clients) delete client.contact_email
    }
    const { portalOnly, canInvite, internalClients } = availability()
    const mailEnabled = !isDemo() && mailReady()
    const emailVerified =
      mailEnabled &&
      !!(await tx.query('select 1 from "user" where id=$1 and "emailVerified"', [user.id])).rowCount
    const result: Workspace = {
      user,
      agency,
      agencies,
      role,
      clients,
      feeds: feeds
        .filter((f) => isDemo() || f.kind !== "finance" || financeConfigured)
        .map((f) => {
          if (
            f.kind === "finance" &&
            f.error === "Configure eBay signing keys and reconnect for finance access."
          ) {
            return {
              ...f,
              status: "consent_required",
              error: "Reconnect eBay to grant finance access.",
              retry_at: null,
            }
          }
          return f
        }),
      financeConfigured,
      stores: role === "viewer" ? [] : stores,
      clientId,
      storeId,
      tasks,
      reports,
      notes,
      people,
      invitations,
      dashboard,
      notices: staff
        ? (
            await tx.query(
              `select id,client_id,summary,created_at from automation_events where ${filter}
        and effect='notify' and seen_at is null and member_id in(select id from memberships where user_id=$3)
        order by created_at desc limit 20`,
              [...group, user.id],
            )
          ).rows
        : [],
      actions: staff && dashboard ? signals(dashboard) : [],
      edits,
      demo: isDemo(),
      portalOnly,
      internalClients,
      ebaySetup: role === "admin" && canManageEbay(user.id, agencyId),
      canInvite,
      mailEnabled,
      emailVerified,
      mailSetup: role === "admin" && canManageEbay(user.id, agencyId) && canSetSender(),
      ebay: !portalOnly && !isDemo() && ebayConfigured(),
    }
    return json(result)
  }
  check(role !== "viewer")
  if (action === "advertising") return json(await advertising(tx, ctx, p))
  if (action === "account-health") return json(await accountHealth(tx, ctx, p))
  if (action === "listing-review") return json(await listingReview(tx, ctx, p))
  if (action === "rules") return json(await rules(tx, ctx, p))
  if (action === "report-schedule") return json(await reportSchedule(tx, ctx, undefined))
  if (action === "report-preview") return previewReport(tx, ctx, p.get("frequency"))
  if (action === "orders") {
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(100000)
      .parse(p.get("page") || 1)
    const term = z
      .string()
      .trim()
      .max(96)
      .parse(p.get("q") || "")
    const conditions =
      filter +
      " and ($3::text is null or store_id=$3) and ordered_at>=$4::timestamptz and ordered_at<$5::timestamptz and (not $6::bool or needs_attention) and (strpos(lower(order_ref),lower($7))>0 or exists(select 1 from order_items i where i.order_id=orders.id and strpos(lower(i.title),lower($7))>0))"
    const values = [
      ...group,
      storeId || null,
      scope.start + "T00:00:00Z",
      dates.endExclusive + "T00:00:00Z",
      p.get("attention") === "true",
      term,
    ]
    const profit = z
      .enum(["all", "loss", "pending", "unrecorded"])
      .optional()
      .parse(p.get("profit") ?? undefined)
    const profitFilters = {
      all: billable,
      loss: orderProfit + " < 0",
      pending: billable + " and o.reconciled_at is null",
      unrecorded: billable + " and e.id is null",
    }
    const profitFilter = profit ? profitFilters[profit] : "true"
    const from = `from (select id,client_id,store_id,order_ref,ordered_at,total,status,refund,fee,cost,
        reconciled_at,needs_attention from orders where ${conditions}) o ${expenseJoin} where ${profitFilter}`
    const {
      rows: [{ total }],
    } = await tx.query("select count(*)::int total " + from, values)
    const { rows: orders } = await tx.query(
      `select o.*, e.shipping, e.packaging, e.advertising, coalesce(e.version,0) version, ${orderProfit} profit,
        coalesce((select json_agg(json_build_object('sku',sku,'title',title,'quantity',quantity,'amount',amount))
          from order_items where order_id=o.id),'[]') items
        ${from} order by o.ordered_at desc,o.id limit 20 offset $8`,
      [...values, (page - 1) * 20],
    )
    return json({ orders, total })
  }
  if (action === "assistant") {
    check(agency.branding.assistant !== false)
    const tool = z.enum(["performance", "changes", "tasks", "draft"]).parse(p.get("tool"))
    const text = await assistant(tx, scope, tool)
    return json({
      text:
        tool === "draft" && agency.branding.reportTemplate
          ? agency.branding.reportTemplate + "\n\n" + text
          : text,
    })
  }
  throw new Problem("Unknown action.", 404)
}
