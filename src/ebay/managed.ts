import { createCipheriv, createDecipheriv, createHmac, createPrivateKey, randomBytes } from "node:crypto"
import { constants } from "node:fs"
import { link, lstat, mkdir, open, rename, unlink } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { z } from "zod"
import { EbayError, scopeRoot } from "./protocol"

const fileName = "credentials.v1"
const context = "darklabs:ebay:production:credentials:v1"
const maxBytes = 64 * 1024
const unsupported = () => new EbayError("Managed eBay storage is not configured correctly.", 503)
const unreadable = () => new EbayError("Unable to read the protected eBay configuration.", 503)
const conflict = () => new EbayError("The eBay application has already been configured.", 409)
const badFinance = () =>
  new EbayError("Check the eBay signing private key and corresponding public key JWE.", 400)
const missingApp = () =>
  new EbayError("Configure the eBay application before adding finance signing keys.", 409)

export function isManaged(): boolean {
  return !!(process.env.DARKLABS_EBAY_DIR && process.env.DARKLABS_EBAY_KEY)
}

function master() {
  const value = process.env.DARKLABS_EBAY_KEY || ""
  const key = Buffer.from(value, "base64")
  if (key.length !== 32 || key.toString("base64") !== value || value === process.env.BETTER_AUTH_SECRET)
    throw unsupported()
  return key
}

// Separate labels keep the public challenge token independent of the file encryption key.
export function deletionToken(): string {
  return createHmac("sha256", master()).update("darklabs:ebay:deletion:v1").digest("base64url")
}

function storage() {
  const dir = process.env.DARKLABS_EBAY_DIR
  if (!dir || !isAbsolute(dir)) throw unsupported()
  const key = createHmac("sha256", master()).update(context).digest()
  return { dir, target: join(dir, fileName), key }
}

function deletionUrl() {
  const value = process.env.BETTER_AUTH_URL
  if (!value || !URL.canParse(value)) throw unsupported()
  const url = new URL(value)
  if (url.protocol !== "https:" || url.origin !== value) throw unsupported()
  return url.origin + "/api/ebay/deletion"
}

const appFields = z.strictObject({
  clientId: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .regex(/^[A-Za-z0-9._~-]+$/),
  clientSecret: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .regex(/^[!-~]+$/),
  ruName: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .regex(/^[A-Za-z0-9._~-]+$/),
  signingPrivateKey: z.string().trim().max(16384).optional(),
  signingKeyJwe: z.string().trim().max(16384).optional(),
})
const financeFields = appFields.pick({ signingPrivateKey: true, signingKeyJwe: true }).required()
type Credentials = z.infer<typeof appFields> & { tokenKey: string }

function normalise(input: unknown) {
  const parsed = appFields.safeParse(input)
  if (!parsed.success) throw new EbayError("Enter a valid eBay App ID, Cert ID and RuName.", 400)
  const { clientId, clientSecret, ruName, signingPrivateKey, signingKeyJwe } = parsed.data
  const app = { clientId, clientSecret, ruName }
  if (!signingPrivateKey && !signingKeyJwe) return app
  return { ...app, ...normaliseFinance(signingPrivateKey, signingKeyJwe) }
}

function normaliseFinance(signingPrivateKey?: string, signingKeyJwe?: string) {
  if (!signingPrivateKey || !signingKeyJwe) throw badFinance()
  try {
    // The JWE is opaque to us. Check compact serialization and its protected
    // header locally. Only eBay can confirm it belongs to this private key.
    const parts = signingKeyJwe.split(".")
    if (
      parts.length !== 5 ||
      parts.some((s, i) => (!s && i !== 1) || Buffer.from(s, "base64url").toString("base64url") !== s)
    )
      throw badFinance()
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"))
    if (
      !z.object({ alg: z.string().min(1), enc: z.string().min(1) }).safeParse(header).success ||
      header.alg === "none" ||
      header.enc === "none" ||
      (!parts[1] && header.alg !== "dir")
    )
      throw badFinance()
    const pem = /^-----BEGIN (RSA )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/\r\n=]+\r?\n-----END \1PRIVATE KEY-----$/
    const base64 = signingPrivateKey.replace(/\s+/g, "")
    const der = Buffer.from(base64, "base64")
    if (!pem.test(signingPrivateKey) && der.toString("base64") !== base64) throw badFinance()
    const privateKey = pem.test(signingPrivateKey)
      ? createPrivateKey({ key: signingPrivateKey, format: "pem" })
      : createPrivateKey({ key: der, format: "der", type: "pkcs8" })
    if (privateKey.asymmetricKeyType !== "ed25519" && privateKey.asymmetricKeyType !== "rsa")
      throw badFinance()
    return {
      signingPrivateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
      signingKeyJwe,
    }
  } catch {
    throw badFinance()
  }
}

async function validateApplication(clientId: string, clientSecret: string) {
  const unavailable = () => new EbayError("Could not verify credentials with eBay. Please try again.", 502)
  const response = await fetch("https://api.ebay.com/identity/v1/oauth2/token", {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: scopeRoot }),
  }).catch(() => {
    throw unavailable()
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if ([400, 401, 403].includes(response.status))
      throw new EbayError("eBay rejected the production App ID or Cert ID.", 400)
    if (response.status === 429)
      throw new EbayError("eBay verification is rate limited. Try again later.", 429)
    throw unavailable()
  }
  const payload = await response.json().catch(() => null)
  if (typeof payload?.access_token !== "string" || !payload.access_token.trim()) throw unavailable()
}

function activate(app: Credentials) {
  const settings = {
    EBAY_ENV: "production",
    EBAY_CLIENT_ID: app.clientId,
    EBAY_CLIENT_SECRET: app.clientSecret,
    EBAY_RUNAME: app.ruName,
    EBAY_TOKEN_KEY: app.tokenKey,
    EBAY_DELETION_URL: deletionUrl(),
    EBAY_DELETION_TOKEN: deletionToken(),
  }
  // Apply the complete, validated configuration together without yielding.
  Object.assign(process.env, settings)
  if (app.signingPrivateKey && app.signingKeyJwe) {
    process.env.EBAY_SIGNING_PRIVATE_KEY = app.signingPrivateKey
    process.env.EBAY_SIGNING_KEY_JWE = app.signingKeyJwe
  } else {
    delete process.env.EBAY_SIGNING_PRIVATE_KEY
    delete process.env.EBAY_SIGNING_KEY_JWE
  }
}

// Binary v1 envelope: nonce (12), authentication tag (16), encrypted JSON.
function encrypt(app: Credentials, key: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 })
  cipher.setAAD(Buffer.from(context))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(app)), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext])
}

function decrypt(envelope: Buffer, key: Buffer): Credentials {
  const cipher = createDecipheriv("aes-256-gcm", key, envelope.subarray(0, 12), { authTagLength: 16 })
  cipher.setAAD(Buffer.from(context))
  cipher.setAuthTag(envelope.subarray(12, 28))
  const plaintext = Buffer.concat([cipher.update(envelope.subarray(28)), cipher.final()])
  const { tokenKey, ...fields } = JSON.parse(plaintext.toString("utf8"))
  if (
    typeof tokenKey !== "string" ||
    Buffer.from(tokenKey, "base64").length !== 32 ||
    Buffer.from(tokenKey, "base64").toString("base64") !== tokenKey
  )
    throw unreadable()
  return { ...normalise(fields), tokenKey }
}

function fileError(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code
}

async function checkDirectory(dir: string) {
  const info = await lstat(dir)
  if (!info.isDirectory() || (process.platform !== "win32" && (info.mode & 0o022) !== 0)) throw unsupported()
}

async function readCredentials({
  dir,
  target,
  key,
}: ReturnType<typeof storage>): Promise<Credentials | null> {
  try {
    await checkDirectory(dir)
    const stat = await lstat(target)
    if (!stat.isFile()) throw unreadable()
    const file = await open(
      target,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    )
    try {
      const current = await file.stat()
      if (
        !current.isFile() ||
        current.size <= 28 ||
        current.size > maxBytes ||
        (process.platform !== "win32" && (current.mode & 0o077) !== 0)
      )
        throw unreadable()
      return decrypt(await file.readFile(), key)
    } finally {
      await file.close()
    }
  } catch (error) {
    if (fileError(error, "ENOENT")) return null
    throw unreadable()
  }
}

async function load(): Promise<boolean> {
  const credentials = await readCredentials(storage())
  if (!credentials) return false
  activate(credentials)
  return true
}

let reading: Promise<boolean> | undefined
export async function loadManaged(): Promise<boolean> {
  if (!process.env.DARKLABS_EBAY_DIR && !process.env.DARKLABS_EBAY_KEY) return false
  reading ??= load().finally(() => {
    reading = undefined
  })
  return reading
}

async function publish(
  { dir, target, key }: ReturnType<typeof storage>,
  mode: "create" | "finance",
  prepare: () => Credentials | Promise<Credentials>,
) {
  // For finance, the staging file is also an exclusive cross-process lock.
  // Acquire it before reading the existing file. A crash before rename leaves
  // the original intact and blocks further writes until an offline cleanup.
  const path =
    mode === "finance"
      ? join(dir, "." + fileName + ".finance-pending")
      : join(dir, "." + randomBytes(16).toString("hex") + ".tmp")
  const file = await open(path, "wx", 0o600)
  let moved = false
  try {
    try {
      await file.writeFile(encrypt(await prepare(), key))
      await file.sync()
    } finally {
      await file.close()
    }
    if (mode === "finance") {
      await rename(path, target)
      moved = true
    } else {
      // Initial setup must never replace a file published by another replica.
      await link(path, target)
    }
  } finally {
    if (!moved) await unlink(path)
  }
  if (process.platform !== "win32") {
    const directory = await open(dir, "r")
    try {
      await directory.sync()
    } finally {
      await directory.close()
    }
  }
  // A concurrent reader may still hold the old inode. Wait for it before
  // loading the committed configuration into this process.
  await reading?.catch(() => {})
  if (!(await loadManaged())) throw unreadable()
}

export async function saveManaged(input: unknown): Promise<void> {
  try {
    const store = storage()
    const { dir, target } = store
    deletionUrl()
    const app = normalise(input)
    await mkdir(dir, { recursive: true, mode: 0o700 })
    await checkDirectory(dir)
    const existing = await lstat(target).catch((error) => {
      if (!fileError(error, "ENOENT")) throw error
      return null
    })
    if (existing) throw conflict()
    await validateApplication(app.clientId, app.clientSecret)
    await publish(store, "create", () => ({ ...app, tokenKey: randomBytes(32).toString("base64") }))
  } catch (error) {
    if (error instanceof EbayError) throw error
    if (fileError(error, "EEXIST")) throw conflict()
    throw new EbayError("The protected eBay configuration could not be saved.", 503)
  }
}

export async function addManagedFinance(input: unknown): Promise<void> {
  try {
    const store = storage()
    deletionUrl()
    const parsed = financeFields.safeParse(input)
    if (!parsed.success) throw badFinance()
    const pair = normaliseFinance(parsed.data.signingPrivateKey, parsed.data.signingKeyJwe)
    await checkDirectory(store.dir)
    await publish(store, "finance", async () => {
      const current = await readCredentials(store)
      if (!current) throw missingApp()
      if (current.signingPrivateKey || current.signingKeyJwe)
        throw new EbayError("Finance signing keys are already configured.", 409)
      // Preserve the original token key and app identity from authenticated
      // storage. Existing grants retain their originally consented scopes.
      return { ...current, ...pair }
    })
  } catch (error) {
    if (error instanceof EbayError) throw error
    if (fileError(error, "ENOENT")) throw missingApp()
    if (fileError(error, "EEXIST")) throw new EbayError("Finance key setup is already in progress.", 409)
    throw new EbayError("The eBay finance signing keys could not be saved.", 503)
  }
}
