import { z } from "zod"
import { mailTransport, mailFrom } from "./mail-transport"
import { availability } from "./availability"
import { stop } from "./format"
import { type Tx, withAdmin, isDemo } from "@/db"
import { createUser } from "@/db/auth"
import {
  check,
  clientColour,
  digest,
  email,
  id,
  title,
  newToken,
  origin,
  lockMemberships,
  type Access,
} from "./server"
import { type User } from "./models"

export async function invitation(token: string, form?: Record<string, unknown>, user?: User | null) {
  const hash = digest(
    z
      .string()
      .regex(/^[a-zA-Z0-9_-]{43}$/)
      .parse(token),
  )
  return withAdmin(async (tx) => {
    const invalid = "This invitation is invalid, expired or already used."
    if (form) {
      const {
        rows: [candidate],
      } = await tx.query<{ agency_id: string }>(
        "select agency_id from invitations where token_hash=$1 and accepted_at is null and expires_at>clock_timestamp()",
        [hash],
      )
      check(candidate, invalid, 410)
      await lockMemberships(tx, candidate.agency_id)
    }
    const {
      rows: [i],
    } = await tx.query(
      `select i.id,i.role,i.agency_id,i.client_id,i.email,i.mailed,a.name agency,a.brand_color,a.logo_url,c.name client,u.id existing
       from invitations i join agencies a on a.id=i.agency_id
       join memberships inviter on inviter.agency_id=i.agency_id and inviter.user_id=i.invited_by and inviter.role='admin'
       left join clients c on c.id=i.client_id and c.agency_id=i.agency_id
       left join "user" u on lower(u.email)=lower(i.email)
       where i.token_hash=$1 and i.accepted_at is null and i.expires_at>clock_timestamp()
       ${form ? "for update of i" : ""}`,
      [hash],
    )
    check(i, invalid, 410)
    if (!form)
      return {
        email: i.email,
        agency: i.agency,
        role: i.role,
        client: i.client,
        existing: !!i.existing,
        brand_color: i.brand_color,
        logo_url: i.logo_url,
      }
    if (i.existing) check(user?.id === i.existing, "Sign in with the invited email address first.")
    const uid =
      i.existing ||
      (
        await createUser(
          title.parse(form.name),
          i.email,
          z.string().min(10).max(128).parse(form.password),
          tx,
        )
      ).id
    await tx.query('select id from "user" where id=$1 for update', [uid])
    const existing = (
      await tx.query("select role,client_id from memberships where user_id=$1 and agency_id=$2 for update", [
        uid,
        i.agency_id,
      ])
    ).rows
    check(
      existing.every((m) => m.role === i.role && m.client_id !== i.client_id),
      "An administrator needs to review your existing membership first.",
      409,
    )
    await tx.query("select set_config('darklabs.user_id',$1,true)", [uid])
    await tx.query("insert into memberships(agency_id,client_id,user_id,role) values($1,$2,$3,$4)", [
      i.agency_id,
      i.client_id,
      uid,
      i.role,
    ])
    const accepted = await tx.query(
      "update invitations set accepted_at=clock_timestamp() where id=$1 and accepted_at is null and expires_at>clock_timestamp()",
      [i.id],
    )
    check(accepted.rowCount, invalid, 410)
    if (i.mailed)
      await tx.query(
        'update "user" set "emailVerified"=true,"updatedAt"=now() where id=$1 and lower(email)=lower($2)',
        [uid, i.email],
      )
    return { accepted: true, agencyId: i.agency_id, clientId: i.client_id }
  })
}

export function invitationMode(env: NodeJS.ProcessEnv = process.env, demo = isDemo()): "smtp" | "manual" {
  const { canInvite, manual } = availability(env, demo)
  check(canInvite, "Invitation delivery is unavailable. Configure SMTP and try again.", 503)
  return manual ? "manual" : "smtp"
}

export async function invite(tx: Tx, ctx: Access, form: Record<string, unknown>, newClient = false) {
  check(ctx.role === "admin")
  const mode = invitationMode()
  const address = email.parse(form.email)
  const role = newClient ? "owner" : z.enum(["admin", "operator", "owner", "viewer"]).parse(form.role)
  let clientId = role === "admin" ? null : newClient ? null : id.parse(form.clientId)
  if (newClient) {
    const {
      rows: [client],
    } = await tx.query(
      "insert into clients (agency_id,name,contact_email,avatar_color) values ($1,$2,$3,$4) returning id",
      [ctx.agencyId, title.parse(form.name), address, await clientColour(tx, ctx.agencyId)],
    )
    clientId = client.id
  } else if (role !== "admin") check(ctx.clients.some((c) => c.id === clientId))
  const matches = await tx.query(
    'select m.role,m.client_id from memberships m join "user" u on u.id=m.user_id where m.agency_id=$1 and lower(u.email)=$2',
    [ctx.agencyId, address],
  )
  check(
    matches.rows.every((m) => m.role === role && m.client_id !== clientId),
    "This email already has access or a different role in this agency.",
    409,
  )
  const token = newToken()
  await tx.query(
    "delete from invitations where agency_id=$1 and client_id is not distinct from $2::text and lower(email)=$3 and accepted_at is null",
    [ctx.agencyId, clientId, address],
  )
  await tx.query(
    "insert into invitations(agency_id,client_id,email,role,token_hash,expires_at,invited_by,mailed) values($1,$2,$3,$4,$5,now()+interval '7 days',$6,$7)",
    [ctx.agencyId, clientId, address, role, digest(token), ctx.user.id, mode === "smtp"],
  )
  // Keep emailed credentials in the fragment, out of proxy access logs.
  const path = mode === "smtp" ? "/#invite=" : "/?invite="
  return { url: new URL(path + token, origin()).toString(), email: address, clientId, mode }
}

export async function deliver(
  link: Awaited<ReturnType<typeof invite>>,
  ctx: Pick<Access, "agencyId" | "agency">,
) {
  const { email, clientId, url } = link
  if (link.mode === "manual") return { sent: false, email, clientId, url }
  // An emailed link is proof of mailbox access. It must never be included in
  // the administrator's response, even when SMTP delivery fails.
  let transport: ReturnType<typeof mailTransport> | undefined
  try {
    transport = mailTransport()
    const name = ctx.agency.name.replace(/[\n\r]/g, " ")
    const delivery = await transport.sendMail({
      from: mailFrom(),
      to: link.email,
      subject: "Invitation to " + name,
      text:
        (ctx.agency.branding.inviteTemplate || stop("You have been invited to " + name)) +
        "\n\nOpen your invitation within seven days.\n" +
        link.url,
    })
    return { sent: delivery.accepted.length > 0, email, clientId }
  } catch {
    console.warn("Invitation delivery failed", ctx.agencyId)
    return { sent: false, email, clientId }
  } finally {
    transport?.close()
  }
}
