import { z } from "zod"
import { restrictToStore, withAdmin, type Tx } from "@/db"
import { reconcile } from "@/ebay/data"
import { isManaged } from "@/ebay/managed"
import { type Access, body, check, clientColour, email, id, lockMemberships, Problem, title } from "./server"
import { period } from "@/reporting/period"
import { availability } from "./availability"

const url = z.union([
  z.literal(""),
  z
    .url({ protocol: /^https$/ })
    .max(1000)
    .refine((value) => {
      const parsed = URL.parse(value)
      return parsed && !parsed.username && !parsed.password && !/[\p{Cc}]/u.test(value)
    }, "Use a secure public URL without credentials."),
])
const branding = z.object({
  weeklyDrafts: z.boolean().optional(),
  support: z.union([email, z.literal("")]),
  legal: url,
  favicon: url,
  assistant: z.boolean(),
  storeLimit: z.number().int().min(0).max(5000),
  reportTemplate: z.string().max(1000),
  inviteTemplate: z.string().max(1000),
})
const status = z.enum(["todo", "in_progress", "done"])
const required = (count: number) => check(count, "That record could not be found.", 404)

// Ordinary dashboard roles cannot grant memberships. This transaction grants
// only the authenticated agency admin an owner role for their own business.
export async function ownBusiness(userId: string, agencyId: string, form: Record<string, unknown>) {
  const target = form.clientId == null || form.clientId === "" ? null : id.parse(form.clientId)
  return withAdmin(async (tx) => {
    await lockMemberships(tx, agencyId)
    const {
      rows: [actor],
    } = await tx.query<{ email: string }>(
      `select u.email from memberships m join "user" u on u.id=m.user_id
       where m.agency_id=$1 and m.user_id=$2 and m.role='admin' for update of m,u`,
      [agencyId, userId],
    )
    check(actor)
    check(form.confirmOwner === true, "Confirm that you own this business.", 400)
    const name = title.parse(form.name)
    await tx.query("select set_config('darklabs.user_id',$1,true)", [userId])
    let clientId = target
    if (clientId) {
      check(
        (
          await tx.query("select 1 from clients where agency_id=$1 and id=$2 for update", [
            agencyId,
            clientId,
          ])
        ).rowCount,
      )
      const updated = await tx.query(
        `update clients set name=$3,contact_email=$4,business_confirmed=true
         where agency_id=$1 and id=$2 and not business_confirmed
           and (contact_email is null or lower(contact_email)=lower($4))
           and not exists (select 1 from memberships where agency_id=$1 and client_id=$2)
           and not exists (select 1 from invitations where agency_id=$1 and client_id=$2
                           and accepted_at is null and expires_at>clock_timestamp())
           and not exists (select 1 from stores where agency_id=$1 and client_id=$2)`,
        [agencyId, clientId, name, actor.email],
      )
      check(updated.rowCount, "This workspace cannot be claimed. Create a new business instead.", 409)
    } else {
      const created = await tx.query<{ id: string }>(
        `insert into clients(agency_id,name,contact_email,avatar_color,business_confirmed)
         values($1,$2,$3,$4,true) returning id`,
        [agencyId, name, actor.email, await clientColour(tx, agencyId)],
      )
      clientId = created.rows[0].id
    }
    await tx.query("insert into memberships(agency_id,client_id,user_id,role) values($1,$2,$3,'owner')", [
      agencyId,
      clientId,
      userId,
    ])
    return { ok: true, clientId }
  })
}

export async function write(action: string, form: Record<string, unknown>, tx: Tx, ctx: Access) {
  const { staff, agencyId, clientId, role, user } = ctx
  if (action === "client-only" || action === "edit-client") {
    check(role === "admin")
    const { portalOnly, canInvite } = availability()
    check(
      !canInvite && (portalOnly || isManaged()),
      "Refresh the page to use the current invitation settings.",
      409,
    )
    const name = title.parse(form.name)
    const address = form.email == null || form.email === "" ? null : email.parse(form.email)
    if (action === "edit-client") {
      const updated = await tx.query(
        `update clients set name=$3,contact_email=$4
         where agency_id=$1 and id=$2 and not business_confirmed
           and not exists (select 1 from memberships where agency_id=$1 and client_id=$2)
           and not exists (select 1 from invitations where agency_id=$1 and client_id=$2
                           and accepted_at is null and expires_at>now())`,
        [agencyId, id.parse(form.clientId), name, address],
      )
      check(
        updated.rowCount,
        "Only workspaces without logins or pending invitations can be edited here.",
        409,
      )
      return
    }
    await tx.query("insert into clients (agency_id,name,contact_email,avatar_color) values ($1,$2,$3,$4)", [
      agencyId,
      name,
      address,
      await clientColour(tx, agencyId),
    ])
    return
  }
  if (action === "brand") {
    check(role === "admin")
    const b = branding.parse(form.branding)
    if (availability().portalOnly) {
      check(!b.weeklyDrafts, "Scheduled reports are unavailable without the background worker.", 409)
      // Keep the agency's preference while its worker is paused.
      delete b.weeklyDrafts
    }
    const updated = await tx.query(
      "update agencies set name=$2,logo_url=$3,brand_color=$4,branding=branding||$5::jsonb where id=$1",
      [
        agencyId,
        title.parse(form.name),
        url.parse(form.logo) || null,
        z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .parse(form.color),
        JSON.stringify(b),
      ],
    )
    required(updated.rowCount)
    return
  }
  if (action === "revoke" || action === "remove") {
    check(role === "admin")
    if (action === "revoke") {
      required(
        (
          await tx.query("delete from invitations where id=$1 and agency_id=$2 and accepted_at is null", [
            id.parse(form.id),
            agencyId,
          ])
        ).rowCount,
      )
      return
    }
    const removed = await tx.query(
      "delete from memberships where id=$1 and agency_id=$2 and user_id<>$3 returning user_id,client_id,role",
      [id.parse(form.id), agencyId, user.id],
    )
    required(removed.rowCount)
    const member = removed.rows[0]
    if (member.role === "admin") {
      await tx.query("delete from invitations where agency_id=$1 and invited_by=$2 and accepted_at is null", [
        agencyId,
        member.user_id,
      ])
    }
    await tx.query(
      `update tasks set assignee_id=null where agency_id=$1 and assignee_id=$2
      and ($3::text is null or client_id=$3) and status <> 'done'`,
      [agencyId, member.user_id, member.client_id],
    )
    return
  }
  if (action === "confirm") {
    check(role === "owner" && clientId)
    required(
      (
        await tx.query("update clients set name=$3,business_confirmed=true where agency_id=$1 and id=$2", [
          agencyId,
          clientId,
          title.parse(form.name),
        ])
      ).rowCount,
    )
    return
  }
  check(staff && clientId)
  const group = [agencyId, clientId]
  switch (action) {
    case "note":
      await tx.query(
        "insert into notes(agency_id,client_id,author_id,body,internal) values($1,$2,$3,$4,$5)",
        [...group, user.id, body.parse(form.body), z.boolean().parse(form.internal)],
      )
      break
    case "task": {
      const assigned = form.assignee ? id.parse(form.assignee) : null
      if (assigned)
        check(
          (
            await tx.query(
              "select 1 from memberships where user_id=$3 and agency_id=$1 and (role='admin' or (role='operator' and client_id=$2))",
              [...group, assigned],
            )
          ).rowCount,
          "Choose a team member with access to this client.",
          400,
        )
      await tx.query(
        "insert into tasks(agency_id,client_id,title,description,assignee_id,due_date,priority,internal) values($1,$2,$3,$4,$5,$6,$7,$8)",
        [
          ...group,
          title.parse(form.title),
          form.description ? body.parse(form.description) : null,
          assigned,
          form.due ? z.iso.date().parse(form.due) : null,
          z.enum(["low", "medium", "high"]).parse(form.priority),
          z.boolean().parse(form.internal),
        ],
      )
      break
    }
    case "task-status":
      required(
        (
          await tx.query("update tasks set status=$4 where agency_id=$1 and client_id=$2 and id=$3", [
            ...group,
            id.parse(form.id),
            status.parse(form.status),
          ])
        ).rowCount,
      )
      break
    case "report": {
      const { start, end } = period(z.iso.date().parse(form.start), z.iso.date().parse(form.end))
      const values = [...group, title.parse(form.title), start, end, body.parse(form.body)]
      if (form.id)
        required(
          (
            await tx.query(
              "update reports set title=$3,period_start=$4,period_end=$5,body=$6 where agency_id=$1 and client_id=$2 and id=$7 and not published",
              [...values, id.parse(form.id)],
            )
          ).rowCount,
        )
      else
        await tx.query(
          "insert into reports(agency_id,client_id,title,period_start,period_end,body) values($1,$2,$3,$4,$5,$6)",
          values,
        )
      break
    }
    case "publish":
      required(
        (
          await tx.query("update reports set published=$4 where agency_id=$1 and client_id=$2 and id=$3", [
            ...group,
            id.parse(form.id),
            z.boolean().parse(form.published),
          ])
        ).rowCount,
      )
      break
    case "cost": {
      const byTitle = form.match === "title"
      const store = id.parse(form.storeId),
        productKey = z
          .string()
          .max(256)
          .refine((value) => !!value.trim(), "A product identifier is required.")
          .parse(byTitle ? form.title : form.sku)
      if (byTitle) check(!form.sku && form.confirmMatch === true, "Confirm the exact title match first.", 400)
      check(
        (
          await tx.query("select 1 from stores where agency_id=$1 and client_id=$2 and id=$3", [
            ...group,
            store,
          ])
        ).rowCount,
      )
      check(
        (
          await tx.query(
            byTitle
              ? "select 1 from order_items where store_id=$1 and sku is null and title=$2 limit 1"
              : `select 1 where
        exists(select 1 from listings where store_id=$1 and sku=$2)
        or exists(select 1 from order_items where store_id=$1 and sku=$2)`,
            [store, productKey],
          )
        ).rowCount,
        "Select an existing product in this store.",
        400,
      )
      await tx.query(
        byTitle
          ? "insert into title_costs(agency_id,client_id,store_id,title,unit_cost) values($1,$2,$3,$4,$5) on conflict(store_id,title) do update set unit_cost=excluded.unit_cost"
          : "insert into costs(agency_id,client_id,store_id,sku,unit_cost) values($1,$2,$3,$4,$5) on conflict(store_id,sku) do update set unit_cost=excluded.unit_cost",
        [...group, store, productKey, z.number().int().min(0).max(99999999).parse(form.cost)],
      )
      await restrictToStore(tx, agencyId, clientId, store)
      await reconcile(
        tx,
        { agency_id: agencyId, client_id: clientId, store_id: store },
        byTitle ? undefined : productKey,
        byTitle ? [productKey] : undefined,
      )
      break
    }
    default:
      throw new Problem("Unknown action.", 404)
  }
}
