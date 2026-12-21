import { createPublicKey, verify, type KeyObject } from "node:crypto"
import { z } from "zod"
import { withAdmin } from "../db"
import { config, EbayError, grant, hash, read, scopeRoot } from "./protocol"

const signatureHeader = z.object({
  kid: z.string().regex(/^[\w-]{1,180}$/),
  digest: z.enum(["SHA1", "SHA256"]),
  signature: z
    .string()
    .max(512)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
})
const deletionPayload = z.object({
  metadata: z.object({ topic: z.literal("MARKETPLACE_ACCOUNT_DELETION") }),
  notification: z.object({
    notificationId: z.string().min(1).max(512),
    data: z.object({ userId: z.string().min(1).max(512) }),
  }),
})
const keys = new Map<string, { key: KeyObject; expires: number }>()
let auth: { api: string; token: string; expires: number } | undefined
const pending = new Map<string, Promise<KeyObject>>()
let keyRequests: number[] = []
let renewing: Promise<void> | undefined

async function appToken(api: string) {
  if (!auth || auth.api !== api || auth.expires <= Date.now()) {
    renewing ??= grant({ grant_type: "client_credentials", scope: scopeRoot })
      .then((result) => {
        auth = { api, token: result.access_token, expires: Date.now() + (result.expires_in - 90) * 1000 }
      })
      .finally(() => {
        renewing = undefined
      })
    await renewing
  }
  if (!auth || auth.api !== api) throw new Error("Invalid notification token.")
  return auth.token
}

async function publicKey(kid: string) {
  const { api } = config()
  const cacheKey = api + "/" + kid
  const entry = keys.get(cacheKey)
  if (entry && entry.expires > Date.now()) return entry.key
  const inflight = pending.get(cacheKey)
  if (inflight) return inflight
  // The key ID is untrusted until verification. Bound unique cache misses
  // and coalesce simultaneous requests to avoid exhausting the upstream quota.
  keyRequests = keyRequests.filter((at) => at > Date.now() - 60_000)
  if (pending.size >= 4 || keyRequests.length >= 20) throw new Error("Notification lookup busy.")
  keyRequests.push(Date.now())
  const lookup = loadKey(api, kid, cacheKey).finally(() => pending.delete(cacheKey))
  pending.set(cacheKey, lookup)
  return lookup
}

async function loadKey(api: string, kid: string, cacheKey: string) {
  const url = new URL("/commerce/notification/v1/public_key/" + kid, api)
  const access = await appToken(api)
  const result = await read(url, access).catch(async (error) => {
    if (!(error instanceof EbayError && error.status === 401)) throw error
    if (auth?.token === access) auth = undefined
    return read(url, await appToken(api))
  })
  const { key } = z.object({ key: z.string().min(1) }).parse(result)
  const parsed = key.includes("-----BEGIN PUBLIC KEY-----")
    ? createPublicKey(key)
    : createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" })
  if (parsed.asymmetricKeyType !== "ec") throw new Error("Unexpected notification key.")
  if (keys.size >= 32) keys.delete(keys.keys().next().value!)
  keys.set(cacheKey, { key: parsed, expires: Date.now() + 3_600_000 })
  return parsed
}

async function readNotification(req: Request) {
  const reader = req.body?.getReader()
  if (!reader) return
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(chunks)
    size += value.length
    if (size > 65_536) {
      await reader.cancel()
      return
    }
    chunks.push(value)
  }
}

export async function ebayDeletion(
  req: Request,
  challenge?: { token: string; endpoint: string },
): Promise<Response> {
  const token = challenge?.token ?? process.env.EBAY_DELETION_TOKEN
  const endpoint = challenge?.endpoint ?? process.env.EBAY_DELETION_URL
  if (!token || !/^[\w-]{32,80}$/.test(token) || !endpoint?.startsWith("https://")) {
    return new Response(null, { status: 503 })
  }
  if (req.method === "GET") {
    const code = new URL(req.url).searchParams.get("challenge_code")
    if (!code || code.length > 1024) return new Response(null, { status: 400 })
    return Response.json(
      { challengeResponse: hash(code + token + endpoint) },
      { headers: { "Cache-Control": "no-store" } },
    )
  }
  if (req.method !== "POST") return new Response(null, { status: 405 })

  const encoded = req.headers.get("x-ebay-signature")
  if (!encoded || encoded.length > 4096) return new Response(null, { status: 412 })
  let parsed
  try {
    parsed = signatureHeader.parse(JSON.parse(Buffer.from(encoded, "base64").toString("utf8")))
  } catch {
    return new Response(null, { status: 412 })
  }
  if (Number(req.headers.get("content-length")) > 65_536) return new Response(null, { status: 413 })
  const bytes = await readNotification(req).catch(() => null)
  if (bytes === null) return new Response(null, { status: 400 })
  if (!bytes) return new Response(null, { status: 413 })
  let notification
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    notification = deletionPayload.parse(JSON.parse(text)).notification
  } catch {
    return new Response(null, { status: 400 })
  }
  try {
    const key = await publicKey(parsed.kid)
    if (!verify(parsed.digest, bytes, key, Buffer.from(parsed.signature, "base64"))) {
      return new Response(null, { status: 412 })
    }
    const { env } = config()
    // A retried delivery must not delete a subsequent connection. The receipt
    // and cascade commit together. No seller ID or payload enters the receipt.
    await withAdmin(async (tx) => {
      const receipt = await tx.query(
        `
        INSERT INTO ebay_deletion_receipts(event_hash) VALUES($1)
        ON CONFLICT(event_hash) DO NOTHING RETURNING event_hash`,
        [hash(env + ":" + notification.notificationId)],
      )
      if (receipt.rowCount)
        await tx.query("DELETE FROM stores WHERE seller_id=$1", [env + ":" + notification.data.userId])
    })
    return new Response(null, { status: 204 })
  } catch {
    // Allow eBay to retry a transient verification or storage failure.
    return new Response(null, { status: 503 })
  }
}
