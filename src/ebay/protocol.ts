import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  randomBytes,
  sign,
} from "node:crypto"
import { z } from "zod"

/** Only these messages may cross the eBay API boundary. Never log a grant, URL or upstream body. */
export class EbayError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly retryAt?: Date,
  ) {
    super(message)
  }
}

export const scopeRoot = "https://api.ebay.com/oauth/api_scope"
export function config() {
  const { EBAY_ENV: env, EBAY_CLIENT_ID: id, EBAY_CLIENT_SECRET: secret, EBAY_RUNAME: ruName } = process.env
  const key = Buffer.from(process.env.EBAY_TOKEN_KEY || "", "base64")
  if (!id || !secret || !ruName || key.length !== 32 || (env !== "sandbox" && env !== "production")) {
    throw new EbayError("eBay access needs to be configured by the platform administrator.", 503)
  }
  const host = env === "sandbox" ? "sandbox.ebay.com" : "ebay.com"
  const finance = !!(process.env.EBAY_SIGNING_PRIVATE_KEY && process.env.EBAY_SIGNING_KEY_JWE)
  const scopes = ["commerce.identity.readonly", "sell.fulfillment.readonly", "sell.inventory.readonly"]
  if (finance) scopes.push("sell.finances")
  return {
    env,
    key,
    ruName,
    id,
    secret,
    finance,
    scopes: scopes.map((s) => scopeRoot + "/" + s).join(" "),
    api: "https://api." + host,
    apiz: "https://apiz." + host,
    auth: "https://auth." + host,
  }
}

export function ebayConfigured() {
  try {
    config()
    return !!process.env.DATABASE_URL
  } catch {
    return false
  }
}

export type Store = { agency_id: string; client_id: string; store_id: string }
export function scope(s: Store) {
  return [s.agency_id, s.client_id, s.store_id] as const
}
export function hash(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

const tokenData = z.object({
  access: z.string().min(1),
  refresh: z.string().min(1),
  expires: z.number().int(),
  finance: z.boolean(),
  analytics: z.boolean().optional(),
  publishing: z.boolean().optional(),
})
export type Tokens = z.infer<typeof tokenData>

export function restrictGrant(tokens: Tokens, scopes?: string) {
  if (scopes === undefined) return
  const granted = new Set(scopes.split(/\s+/))
  tokens.finance &&= granted.has(scopeRoot + "/sell.finances")
  tokens.publishing &&= granted.has(scopeRoot + "/sell.inventory")
  tokens.analytics &&= granted.has(scopeRoot + "/sell.analytics.readonly")
}

// Authenticated data prevents copying an encrypted connection to a different store.
export function seal(store: Store, value: Tokens) {
  const { env, key } = config()
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(Buffer.from(JSON.stringify([env, ...scope(store)])))
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    data.toString("base64url"),
  ].join(".")
}

export function open(store: Store, encrypted: string) {
  const { env, key } = config()
  const [version, iv, tag, data, extra] = encrypted.split(".")
  if (version !== "v1") throw new EbayError("This eBay connection requires a newer worker.", 503)
  if (
    extra !== undefined ||
    !iv ||
    !tag ||
    !data ||
    iv.length !== 16 ||
    tag.length !== 22 ||
    [iv, tag, data].some((part) => Buffer.from(part, "base64url").toString("base64url") !== part)
  ) {
    throw new EbayError("Invalid encrypted eBay connection.", 503)
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 })
  decipher.setAAD(Buffer.from(JSON.stringify([env, ...scope(store)])))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return tokenData.parse(
    JSON.parse(
      Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8"),
    ),
  )
}

/** eBay's GET signature profile excludes the query string and Content-Digest. */
export function financeHeaders(url: URL) {
  const jwe = process.env.EBAY_SIGNING_KEY_JWE!
  const key = createPrivateKey({
    key: Buffer.from(process.env.EBAY_SIGNING_PRIVATE_KEY!, "base64"),
    format: "der",
    type: "pkcs8",
  })
  if (key.asymmetricKeyType !== "ed25519" && key.asymmetricKeyType !== "rsa") {
    throw new EbayError("Configure an eBay Ed25519 or RSA signing key.", 503)
  }
  const params =
    '("x-ebay-signature-key" "@method" "@path" "@authority");created=' + Math.floor(Date.now() / 1000)
  const base = [
    '"x-ebay-signature-key": ' + jwe,
    '"@method": GET',
    '"@path": ' + url.pathname,
    '"@authority": ' + url.host,
    '"@signature-params": ' + params,
  ].join("\n")
  const signature = sign(key.asymmetricKeyType === "rsa" ? "sha256" : null, Buffer.from(base), key)
  return {
    "x-ebay-signature-key": jwe,
    "Signature-Input": "sig1=" + params,
    Signature: "sig1=:" + signature.toString("base64") + ":",
  }
}

export async function request(url: URL, init: RequestInit): Promise<unknown> {
  const { api, apiz } = config()
  if (![api, apiz].includes(url.origin)) throw new EbayError("Unexpected eBay API origin.", 500)
  const timeout = AbortSignal.timeout(15_000)
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    redirect: "error",
    signal: init.signal ? AbortSignal.any([timeout, init.signal]) : timeout,
  }).catch(() => {
    throw new EbayError("Unable to reach eBay. Please try again.", 502)
  })
  if (res.status === 429 || (res.status === 503 && res.headers.has("retry-after"))) {
    await res.body?.cancel().catch(() => {})
    const header = res.headers.get("retry-after") || "300"
    const deadline = /^\d+$/.test(header) ? Date.now() + Number(header) * 1_000 : Date.parse(header)
    throw new EbayError(
      "eBay has requested a pause before the next import.",
      429,
      new Date(
        Number.isFinite(new Date(deadline).getTime()) && deadline > Date.now()
          ? deadline
          : Date.now() + 300_000,
      ),
    )
  }
  if (res.status === 204) {
    // No response body is not proof of an empty authoritative inventory snapshot.
    if (url.pathname === "/sell/inventory/v1/inventory_item")
      throw new EbayError("Missing eBay inventory snapshot.", 502)
    return { total: 0 }
  }
  const payload = await res.json().catch(() => null)
  if (
    res.status === 400 &&
    url.pathname === "/sell/inventory/v1/inventory_item" &&
    Array.isArray(payload?.errors)
  ) {
    const code = payload.errors.find(
      (e: unknown) =>
        typeof e === "object" && e !== null && "errorId" in e && Number.isSafeInteger(e.errorId),
    )?.errorId
    // Keep diagnostics useful without forwarding seller-specific eBay response bodies.
    if (code === 25709) throw new EbayError("eBay rejected the inventory language setting (25709).", 400)
    if (code) throw new EbayError("eBay rejected the inventory request (error " + code + ").", 400)
  }
  if (payload?.error === "invalid_client") throw new EbayError("Check the eBay application credentials.", 503)
  if (res.status === 401 || (res.status === 400 && payload?.error === "invalid_grant")) {
    throw new EbayError("eBay authorisation expired. Please reconnect this store.", 401)
  }
  if (res.status === 403) throw new EbayError("Check eBay permissions and signing credentials.", 403)
  if (!res.ok || !payload)
    throw new EbayError("eBay returned an unexpected response (" + res.status + ").", 502)
  return payload
}

export function read(url: URL, token: string, finance = false, signal?: AbortSignal) {
  return request(url, {
    signal,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/json",
      // The Inventory API rejects fetch's default wildcard Accept-Language (25709).
      ...(url.pathname.startsWith("/sell/inventory/v1/inventory_item") ? { "Accept-Language": "en-GB" } : {}),
      ...(finance ? financeHeaders(url) : {}),
    },
  })
}

export async function grant(fields: Record<string, string>, signal?: AbortSignal) {
  const { api, id, secret } = config()
  const data = await request(new URL("/identity/v1/oauth2/token", api), {
    method: "POST",
    signal,
    headers: {
      Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(fields),
  })
  return z
    .object({
      access_token: z.string().min(1),
      expires_in: z.number().int().positive(),
      refresh_token: z.string().min(1).optional(),
      scope: z.string().optional(),
    })
    .parse(data)
}
