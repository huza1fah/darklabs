import { randomBytes, createHash } from "node:crypto"
import { isDemo, withAdmin, type Tx } from "@/db"
import { createUser } from "@/db/auth"
import { type Role, type Agency, type User, personas } from "./models"
import { nextColour } from "./color"
import { seedData } from "@/reporting"
import { z } from "zod"

export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function check(
  value: unknown,
  message = "You don't have access to this workspace.",
  status = 403,
): asserts value {
  if (!value) throw new Problem(message, status)
}
export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } })
}
export function failure(e: unknown) {
  if (e instanceof Problem) return json({ error: e.message }, e.status)
  if (e instanceof z.ZodError) return json({ error: e.issues[0]?.message || "Check your entries." }, 400)
  if (e instanceof RangeError) return json({ error: e.message }, 400)
  const code = (e as { code?: string })?.code
  if (code === "23505") return json({ error: "A record with these details already exists." }, 409)
  if (["23503", "40001", "40P01", "55P03"].includes(code ?? ""))
    return json({ error: "The record changed while saving. Refresh and try again." }, 409)
  if (code === "42501") return json({ error: "You no longer have access to this record." }, 403)
  if (["23514", "22008", "22007", "22021", "22P02"].includes(code ?? ""))
    return json({ error: "Check the supplied values." }, 400)
  if (code === "57014") return json({ error: "The request timed out. Please try a shorter date range." }, 503)
  // Database errors can contain request bodies, email addresses and invitation hashes.
  console.error(
    "Platform operation failed",
    e instanceof Error ? e.name : "error",
    /^[A-Z0-9]{5}$/.test(code ?? "") ? code : "",
  )
  return json({ error: "The operation couldn't be completed. Please try again." }, 500)
}
export const origin = () => process.env.BETTER_AUTH_URL || "http://localhost:" + (process.env.PORT || 3000)
export async function input(r: Request) {
  const source = r.headers.get("origin")
  check(
    source === new URL(origin()).origin ||
      (isDemo() && source === "http://127.0.0.1:" + (process.env.PORT || 3000)),
    "Invalid request origin.",
  )
  check(
    r.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json",
    "Expected JSON.",
    415,
  )
  check(Number(r.headers.get("content-length")) <= 64000, "Request too large.", 413)
  const reader = r.body?.getReader()
  check(reader, "Invalid request.", 400)
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > 64000) {
      await reader.cancel()
      throw new Problem("Request too large.", 413)
    }
    chunks.push(value)
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))
    return z.record(z.string(), z.unknown()).parse(
      JSON.parse(text, (key, value) => {
        if (/[\0\p{Cs}]/u.test(key) || (typeof value === "string" && /[\0\p{Cs}]/u.test(value))) {
          throw new Error("Invalid request.")
        }
        return value
      }),
    )
  } catch {
    throw new Problem("Invalid request.")
  }
}
export const digest = (token: string) => createHash("sha256").update(token).digest("hex")
export const id = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\p{Cc}]+$/u, "Invalid identifier.")
export const title = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\p{Cc}]+$/u, "Enter a single line.")
export const body = z.string().trim().min(1).max(12000)
export const email = z.email().max(254).toLowerCase()
export const newToken = () => randomBytes(32).toString("base64url")
export const demoPassword = "DarkLabs-Local-Demo!"
const globals = globalThis as typeof globalThis & { darkLabsSeed?: Promise<void> }
export async function initDemo() {
  if (!isDemo()) return
  globals.darkLabsSeed ??= withAdmin(async (tx) => {
    if ((await tx.query("select id from agencies limit 1")).rowCount) return
    const users: Record<string, string> = {}
    for (const [key, name] of Object.entries(personas)) {
      users[key] = (await createUser(name, key + "@darklabs.test", demoPassword, tx)).id
    }
    await seedData(tx, users as Parameters<typeof seedData>[1])
  }).catch((err) => {
    delete globals.darkLabsSeed
    throw err
  })
  return globals.darkLabsSeed
}

export async function access(
  tx: Tx,
  user: User,
  requestedAgency?: string,
  requestedClient?: string,
  storeId?: string,
) {
  if (requestedAgency !== undefined) requestedAgency = id.parse(requestedAgency)
  if (requestedClient !== undefined) requestedClient = id.parse(requestedClient)
  if (storeId !== undefined) storeId = id.parse(storeId)
  const { rows: memberships } = await tx.query<{
    agency_id: string
    client_id: string | null
    role: Role
    name: string
  }>(
    "select m.agency_id,m.client_id,m.role,a.name from memberships m join agencies a on a.id=m.agency_id where m.user_id=$1 order by m.created_at,m.id",
    [user.id],
  )
  check(memberships.length, "No active membership. Ask your agency for an invitation.")
  const agencies = Array.from(
    new Map(memberships.map((m) => [m.agency_id, { id: m.agency_id, name: m.name }])).values(),
  )
  const agencyId = requestedAgency || agencies[0].id
  const active = memberships.filter((m) => m.agency_id === agencyId)
  check(active.length)
  const admin = active.find((m) => m.role === "admin")
  const selected = requestedClient ? active.find((m) => m.client_id === requestedClient) : active[0]
  check(admin || selected)
  const role = (admin ?? selected)!.role
  const staff = role === "operator" || role === "admin"
  // Imported accounts may have different grants per client. Never combine
  // owner or viewer grants into an agency-wide operator view.
  const combined = !!admin || active.every((m) => m.role === "operator")
  const clientId = requestedClient || (!combined ? selected?.client_id || undefined : undefined)
  const {
    rows: [agency],
  } = await tx.query<Agency>(
    "select id,name,brand_color,logo_url,branding,domain,domain_verified from agencies where id=$1",
    [agencyId],
  )
  check(agency)
  const { rows: clients } = await tx.query(
    `select id,name,case when id in (select darklabs.clients('data')) then contact_email end contact_email,
       business_confirmed,avatar_color from clients where agency_id=$1 order by name,id`,
    [agencyId],
  )
  if (clientId) check(clients.some((c) => c.id === clientId))
  if (!combined) check(clientId)
  if (storeId) {
    check(role !== "viewer")
    check(
      (
        await tx.query(
          "select 1 from stores where id=$1 and agency_id=$2 and ($3::text is null or client_id=$3)",
          [storeId, agencyId, clientId ?? null],
        )
      ).rowCount,
    )
  }
  return { user, role, staff, agency, agencies, agencyId, clientId, storeId, clients }
}
export type Access = Awaited<ReturnType<typeof access>>

// Re-check the signed-in actor after acquiring the shared lock. Otherwise two
// admins could concurrently remove one another and leave no administrator.
export async function lockMemberships(tx: Tx, agencyId: string) {
  await tx.query("select pg_advisory_xact_lock(172003,hashtext($1::text))", [agencyId])
}

/** A new client's own colour. Its logo, chart lines and light all use it, so no two should match early on. */
export async function clientColour(tx: Tx, agencyId: string) {
  const { rows } = await tx.query<{ avatar_color: string }>(
    "select avatar_color from clients where agency_id=$1",
    [agencyId],
  )
  return nextColour(rows.map((c) => c.avatar_color))
}
