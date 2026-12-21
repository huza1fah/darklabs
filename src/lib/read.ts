import { type Tx, isDemo } from "@/db"
import { type Access, check, json, Problem } from "./server"
import { availability, canManageEbay } from "./availability"
import { type Workspace, dateBefore, today } from "./models"
import { getDashboard, assistant } from "@/reporting"
import { period } from "@/reporting/period"
import { ebayConfigured } from "@/ebay"
import { z } from "zod"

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
      "select id,client_id,name,status,last_synced_at,progress from stores where agency_id=$1 and client_id in (select darklabs.clients('data')) order by name,id",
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
            "select id,client_id,title,description,assignee_id,status,priority,due_date::text,internal from tasks where " +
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
    const dashboard = role === "viewer" ? null : await getDashboard(tx, scope)
    if (role !== "admin") delete agency.branding.inviteTemplate
    if (role === "viewer") {
      delete agency.branding.reportTemplate
      for (const client of clients) delete client.contact_email
    }
    const { portalOnly, canInvite, internalClients } = availability()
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
      demo: isDemo(),
      portalOnly,
      internalClients,
      ebaySetup: role === "admin" && canManageEbay(user.id, agencyId),
      canInvite,
      ebay: !portalOnly && !isDemo() && ebayConfigured(),
    }
    return json(result)
  }
  check(role !== "viewer")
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
    const {
      rows: [{ total }],
    } = await tx.query("select count(*)::int total from orders where " + conditions, values)
    const { rows: orders } = await tx.query(
      "select o.*, coalesce((select json_agg(json_build_object('sku',sku,'title',title,'quantity',quantity,'amount',amount)) from order_items where order_id=o.id),'[]') items from (select id,client_id,store_id,order_ref,ordered_at,total,status,refund,fee,cost,reconciled_at,needs_attention from orders where " +
        conditions +
        " order by ordered_at desc,id limit 20 offset $8) o order by ordered_at desc,id",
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
