import { createPrivateKey } from "node:crypto"
import { z } from "zod"
import { smtpOptions } from "../lib/mail-transport"

export type Settings = Record<string, string | undefined>
export const loopback = new Set(["localhost", "127.0.0.1", "[::1]"])
function parse(value?: string) {
  try {
    return new URL(value || "")
  } catch {
    return undefined
  }
}
function strong(value = "") {
  return (
    value.length >= 32 &&
    !/\s|changeme|replace[-_]?me|example|placeholder|your[-_]?secret/i.test(value) &&
    new Set(value).size >= 10
  )
}
// Return only setting names or non-sensitive diagnostics. Never print a URL containing a secret.
export function configErrors(env: Settings): string[] {
  const issues: string[] = []
  const invalid = (field: string) => issues.push(field)
  const stage = env.DARKLABS_STAGE || "production"
  const live = stage === "production"
  if (!live && stage !== "staging") invalid("DARKLABS_STAGE (production or staging)")
  if ((env.DARKLABS_DEMO && env.DARKLABS_DEMO !== "0") || env.PGLITE_DIR)
    invalid("DARKLABS_DEMO must be off and PGLITE_DIR unset")
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0")
    invalid("NODE_TLS_REJECT_UNAUTHORIZED must not disable verification")
  if (env.ADMIN_PASSWORD) invalid("remove ADMIN_PASSWORD from web and worker environments")
  const db = parse(env.DATABASE_URL)
  if (
    !db ||
    !["postgres:", "postgresql:"].includes(db.protocol) ||
    !db.hostname ||
    !db.username ||
    !db.pathname.slice(1)
  )
    invalid("DATABASE_URL")
  else {
    const internal = loopback.has(db.hostname) || (db.hostname === "db" && env.DARKLABS_PRIVATE_DB === "1")
    if (
      !internal &&
      (db.searchParams.get("sslmode") !== "verify-full" ||
        db.searchParams.has("ssl") ||
        db.searchParams.has("uselibpqcompat"))
    )
      invalid("remote DATABASE_URL requires sslmode=verify-full")
  }
  if (env.DB_POOL_MAX && !/^(?:[1-9][0-9]?|100)$/.test(env.DB_POOL_MAX)) invalid("DB_POOL_MAX (1–100)")
  const url = parse(env.BETTER_AUTH_URL)
  if (
    !url ||
    env.BETTER_AUTH_URL !== url.origin ||
    url.protocol !== "https:" ||
    (live && loopback.has(url.hostname))
  )
    invalid("BETTER_AUTH_URL (canonical HTTPS origin, no trailing slash)")
  if (env.APP_HOST && url?.hostname !== env.APP_HOST)
    invalid("APP_HOST and BETTER_AUTH_URL must use the same hostname")
  if (!strong(env.BETTER_AUTH_SECRET)) invalid("BETTER_AUTH_SECRET")
  const secrets = [
    env.BETTER_AUTH_SECRET,
    env.EBAY_TOKEN_KEY,
    env.EBAY_CLIENT_SECRET,
    env.EBAY_DELETION_TOKEN,
    db?.password,
  ].filter(Boolean)
  if (new Set(secrets).size !== secrets.length) invalid("use independent secrets for each service")
  const portalOnly = env.DARKLABS_PORTAL_ONLY === "1"
  const managed = Boolean(
    env.DARKLABS_EBAY_DIR ||
    env.DARKLABS_EBAY_KEY ||
    env.DARKLABS_EBAY_ADMIN_ID ||
    env.DARKLABS_EBAY_AGENCY_ID,
  )
  if (env.DARKLABS_MAIL_KEY) {
    const mail = env.DARKLABS_MAIL_KEY
    const bytes = Buffer.from(mail, "base64")
    if (
      !managed ||
      !strong(mail) ||
      bytes.length !== 32 ||
      bytes.toString("base64") !== mail ||
      mail === env.DARKLABS_EBAY_KEY ||
      secrets.includes(mail)
    )
      invalid("DARKLABS_MAIL_KEY")
  }
  if (managed) {
    const key = env.DARKLABS_EBAY_KEY || ""
    if (!portalOnly || !live) invalid("in-app eBay setup requires an explicit production portal")
    if (env.DARKLABS_EBAY_DIR !== "/run/darklabs-ebay") invalid("DARKLABS_EBAY_DIR")
    if (
      !strong(key) ||
      Buffer.from(key, "base64").length !== 32 ||
      Buffer.from(key, "base64").toString("base64") !== key ||
      secrets.includes(key)
    )
      invalid("DARKLABS_EBAY_KEY")
    for (const id of ["DARKLABS_EBAY_ADMIN_ID", "DARKLABS_EBAY_AGENCY_ID"])
      if (!z.uuid().safeParse(env[id]).success) invalid(id)
  }
  if (env.DARKLABS_PORTAL_ONLY && !portalOnly && env.DARKLABS_PORTAL_ONLY !== "0")
    invalid("DARKLABS_PORTAL_ONLY (0 or 1)")
  if (portalOnly) {
    if (env.DARKLABS_SERVICE === "worker" && !managed) invalid("worker disabled in portal-only mode")
    if (Object.entries(env).some(([name, value]) => name.startsWith("EBAY_") && value))
      invalid("remove all EBAY_* settings in portal-only mode")
  } else {
    for (const name of ["EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET", "EBAY_RUNAME"]) {
      if (!env[name] || /\s|placeholder|replace[-_]?me|changeme/i.test(env[name]!)) invalid(name)
    }
    if (env.EBAY_ENV !== (live ? "production" : "sandbox")) invalid("EBAY_ENV must match DARKLABS_STAGE")
    if (
      !strong(env.EBAY_TOKEN_KEY) ||
      Buffer.from(env.EBAY_TOKEN_KEY!, "base64").length !== 32 ||
      Buffer.from(env.EBAY_TOKEN_KEY!, "base64").toString("base64") !== env.EBAY_TOKEN_KEY
    )
      invalid("EBAY_TOKEN_KEY (base64 of 32 random bytes)")
    const token = env.EBAY_DELETION_TOKEN || ""
    if (!strong(token) || !/^[A-Za-z0-9_-]{32,80}$/.test(token)) invalid("EBAY_DELETION_TOKEN")
    if (!url || env.EBAY_DELETION_URL !== url.origin + "/api/ebay/deletion") invalid("EBAY_DELETION_URL")
    if (live || env.EBAY_SIGNING_KEY_JWE || env.EBAY_SIGNING_PRIVATE_KEY) {
      if (!env.EBAY_SIGNING_KEY_JWE || /\s/.test(env.EBAY_SIGNING_KEY_JWE)) invalid("EBAY_SIGNING_KEY_JWE")
      try {
        const key = createPrivateKey({
          key: Buffer.from(env.EBAY_SIGNING_PRIVATE_KEY || "", "base64"),
          format: "der",
          type: "pkcs8",
        })
        if (!["ed25519", "rsa"].includes(key.asymmetricKeyType || ""))
          invalid("EBAY_SIGNING_PRIVATE_KEY (Ed25519 or RSA)")
      } catch {
        invalid("EBAY_SIGNING_PRIVATE_KEY (base64 PKCS#8 DER)")
      }
    }
  }
  if ((live && !portalOnly) || env.SMTP_URL || env.SMTP_FROM) {
    try {
      smtpOptions(env.SMTP_URL || "")
    } catch {
      invalid("SMTP_URL")
    }
    if (!z.email().safeParse(env.SMTP_FROM).success) invalid("SMTP_FROM (sender address)")
  }
  return issues
}
