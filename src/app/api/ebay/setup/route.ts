import { randomUUID } from "node:crypto"
import { z } from "zod"
import { currentUser, getAuth } from "@/db/auth"
import { withAdmin, withUser } from "@/db"
import { canManageEbay } from "@/lib/availability"
import { check, failure, input, json, origin } from "@/lib/server"
import { EbayError, ebayConfigured } from "@/ebay"
import { addManagedFinance, deletionToken, loadManaged, saveManaged } from "@/ebay/managed"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function authorised(r: Request) {
  const user = await currentUser(r.headers)
  check(user, "Please sign in.", 401)
  const agency = process.env.DARKLABS_EBAY_AGENCY_ID
  check(agency && canManageEbay(user.id, agency))
  const allowed = await withUser(user.id, async (tx) =>
    tx.query(
      "select 1 from memberships where user_id=$1 and agency_id=$2 and role='admin' and client_id is null",
      [user.id, agency],
    ),
  )
  check(allowed.rowCount === 1)
  return user
}

function safeError(e: unknown) {
  if (e instanceof EbayError) return json({ error: e.message }, e.status)
  return failure(e)
}

export async function GET(r: Request) {
  try {
    await authorised(r)
    await loadManaged()
    return json({
      configured: ebayConfigured(),
      managed: true,
      callback: new URL("/api/ebay/callback", origin()).href,
      deletionUrl: new URL("/api/ebay/deletion", origin()).href,
      finance: Boolean(process.env.EBAY_SIGNING_PRIVATE_KEY && process.env.EBAY_SIGNING_KEY_JWE),
    })
  } catch (e) {
    return safeError(e)
  }
}

async function rateLimit(userId: string) {
  // Separate, persistent per-user budget, including failed password attempts.
  const key = "ebay-setup:" + userId
  const now = Date.now()
  const result = await withAdmin((tx) =>
    tx.query(
      `INSERT INTO "rateLimit" (id,key,count,"lastRequest") values ($1,$2,1,$3)
    ON CONFLICT(key) DO UPDATE SET
      count=CASE WHEN "rateLimit"."lastRequest" <= $4 THEN 1 ELSE "rateLimit".count+1 END,
      "lastRequest"=CASE WHEN "rateLimit"."lastRequest" <= $4 THEN $3 ELSE "rateLimit"."lastRequest" END
    RETURNING count`,
      [randomUUID(), key, now, now - 5 * 60 * 1000],
    ),
  )
  check(Number(result.rows[0].count) <= 8, "Too many setup attempts. Try again in five minutes.", 429)
}

export async function POST(r: Request) {
  try {
    const body = await input(r)
    const user = await authorised(r)
    const action = z.enum(["reveal", "save", "finance"]).parse(body.action)
    const password = z.string().min(1).max(128).parse(body.password)
    await rateLimit(user.id)
    const verified = await (
      await getAuth()
    ).api
      .verifyPassword({ headers: r.headers, body: { password } })
      .catch(() => null)
    check(verified?.status, "Check your current DarkLabs password.", 403)
    if (action === "reveal") return json({ deletionToken: deletionToken() })
    if (action === "finance") {
      await addManagedFinance({
        signingPrivateKey: body.signingPrivateKey,
        signingKeyJwe: body.signingKeyJwe,
      })
      return json({ ok: true })
    }
    check(!(await loadManaged()), "eBay is already configured for this installation.", 409)
    const { clientId, clientSecret, ruName, signingPrivateKey, signingKeyJwe } = body
    await saveManaged({ clientId, clientSecret, ruName, signingPrivateKey, signingKeyJwe })
    return json({ ok: true })
  } catch (e) {
    return safeError(e)
  }
}
