import { test } from "node:test"
import { strict as assert } from "node:assert"
import { randomBytes, generateKeyPairSync } from "node:crypto"
import { configErrors, type Settings } from "./config"
import { smtpOptions } from "../lib/mail-transport"
import { recoveryLink } from "../lib/reset-mail"
const key = () => randomBytes(32).toString("base64url")
function deployment(): Settings {
  return {
    DATABASE_URL: "postgres://owner:" + key() + "@pg.internal/darklabs?sslmode=verify-full",
    DARKLABS_STAGE: "production",
    BETTER_AUTH_URL: "https://portal.example.org",
    BETTER_AUTH_SECRET: key(),
    EBAY_ENV: "production",
    EBAY_CLIENT_ID: "seller",
    EBAY_CLIENT_SECRET: key(),
    EBAY_RUNAME: "darklabs",
    EBAY_TOKEN_KEY: randomBytes(32).toString("base64"),
    EBAY_SIGNING_PRIVATE_KEY: generateKeyPairSync("ed25519")
      .privateKey.export({ type: "pkcs8", format: "der" })
      .toString("base64"),
    EBAY_SIGNING_KEY_JWE: key(),
    EBAY_DELETION_URL: "https://portal.example.org/api/ebay/deletion",
    EBAY_DELETION_TOKEN: key(),
    SMTP_URL: "smtps://app:pw@mail.example.org",
    SMTP_FROM: "portal@example.org",
  }
}
test("release gate rejects unsafe or incomplete production settings without printing secrets", () => {
  const env = deployment()
  assert.deepEqual(configErrors(env), [])
  for (const patch of [
    { DARKLABS_DEMO: "1" },
    { EBAY_ENV: "sandbox" },
    { ADMIN_PASSWORD: key() },
    { EBAY_SIGNING_PRIVATE_KEY: "bogus" },
    { EBAY_DELETION_URL: "https://other.example.org" },
    { EBAY_TOKEN_KEY: env.BETTER_AUTH_SECRET },
    { SMTP_FROM: "" },
    { SMTP_URL: "", SMTP_FROM: "" },
    { BETTER_AUTH_URL: "http://localhost" },
    { DATABASE_URL: "postgres://owner:secret@remote.example/db" },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    { DB_POOL_MAX: "1000" },
  ]) {
    const errors = configErrors({ ...env, ...patch })
    assert(errors.length > 0)
    assert(!JSON.stringify(errors).includes(env.BETTER_AUTH_SECRET!))
  }
})
test("portal-only requires an explicit opt-in, no eBay settings and no worker", () => {
  const full = deployment()
  const portal: Settings = { ...full, DARKLABS_PORTAL_ONLY: "1" }
  for (const name of Object.keys(portal)) {
    if (name.startsWith("EBAY_") || name.startsWith("SMTP_")) delete portal[name]
  }
  assert.deepEqual(configErrors(portal), [])
  assert.deepEqual(
    configErrors({ ...portal, EBAY_ENV: "", EBAY_CLIENT_ID: "", SMTP_FROM: "", SMTP_URL: "" }),
    [],
  )
  assert.deepEqual(configErrors({ ...full, DARKLABS_PORTAL_ONLY: "0", DARKLABS_SERVICE: "worker" }), [])
  assert(configErrors({ ...portal, DARKLABS_SERVICE: "worker" }).some((issue) => issue.includes("worker")))
  assert(configErrors({ ...full, DARKLABS_PORTAL_ONLY: "1" }).length)
  assert(configErrors({ ...full, DARKLABS_PORTAL_ONLY: "true" }).length)
  for (const flag of [undefined, "0", "true"]) {
    const issues = configErrors({ ...portal, DARKLABS_PORTAL_ONLY: flag })
    assert(issues.includes("EBAY_CLIENT_ID"))
    assert(issues.includes("SMTP_URL"))
  }
  for (const [name, value] of Object.entries(full)) {
    if (!name.startsWith("EBAY_")) continue
    const errors = configErrors({ ...portal, [name]: value })
    assert(errors.length > 0)
    assert(!JSON.stringify(errors).includes(value!))
  }
})
test("portal-only preserves live safeguards and validates optional SMTP as a pair", () => {
  const { DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL, SMTP_URL, SMTP_FROM } = deployment()
  const portal = { DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL, DARKLABS_PORTAL_ONLY: "1" }
  assert.deepEqual(configErrors({ ...portal, SMTP_URL, SMTP_FROM }), [])
  for (const patch of [
    { SMTP_URL },
    { SMTP_FROM },
    { SMTP_URL: "http://mail.example.org", SMTP_FROM },
    { SMTP_URL, SMTP_FROM: "invalid" },
    { DARKLABS_DEMO: "1" },
    { PGLITE_DIR: "data" },
    { ADMIN_PASSWORD: key() },
    { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    { DATABASE_URL: "postgres://owner:secret@remote.example/db" },
    { DATABASE_URL: "postgres://owner:" + BETTER_AUTH_SECRET + "@db.example/app?sslmode=verify-full" },
    { BETTER_AUTH_SECRET: "weak" },
    { BETTER_AUTH_URL: "https://localhost" },
    { APP_HOST: "other.example.org" },
  ])
    assert(configErrors({ ...portal, ...patch }).length)
})
test("in-app eBay setup requires the protected mount, distinct key and designated production admin", () => {
  const { DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL } = deployment()
  const env = {
    DATABASE_URL,
    BETTER_AUTH_SECRET,
    BETTER_AUTH_URL,
    DARKLABS_PORTAL_ONLY: "1",
    DARKLABS_SERVICE: "worker",
    DARKLABS_EBAY_ADMIN_ID: "bee478e8-47d8-4688-9fa0-7a8eda1b2a84",
    DARKLABS_EBAY_AGENCY_ID: "754af3c3-783d-4608-9233-cb2854ccaf64",
    DARKLABS_EBAY_DIR: "/run/darklabs-ebay",
    DARKLABS_EBAY_KEY: randomBytes(32).toString("base64"),
  }
  assert.deepEqual(configErrors(env), [])
  assert.deepEqual(configErrors({ ...env, DARKLABS_MAIL_KEY: randomBytes(32).toString("base64") }), [])
  for (const patch of [
    { DARKLABS_MAIL_KEY: env.DARKLABS_EBAY_KEY },
    { DARKLABS_MAIL_KEY: "invalid" },
    { DARKLABS_EBAY_DIR: "/tmp" },
    { DARKLABS_EBAY_KEY: "" },
    { DARKLABS_EBAY_ADMIN_ID: "" },
    { DARKLABS_EBAY_AGENCY_ID: "*" },
    { DARKLABS_STAGE: "staging" },
    { EBAY_CLIENT_SECRET: key() },
    { DARKLABS_PORTAL_ONLY: "0" },
    { BETTER_AUTH_SECRET: env.DARKLABS_EBAY_KEY },
  ])
    assert.ok(configErrors({ ...env, ...patch }).length)
})
test("staging uses sandbox keys with opt-in mail and signed finance", () => {
  const env = {
    ...deployment(),
    DARKLABS_STAGE: "staging",
    EBAY_ENV: "sandbox",
    SMTP_URL: "",
    SMTP_FROM: "",
    EBAY_SIGNING_PRIVATE_KEY: "",
    EBAY_SIGNING_KEY_JWE: "",
  }
  assert.deepEqual(configErrors(env), [])
  assert(configErrors({ ...env, EBAY_ENV: "production" }).length)
})
test("reset links keep tokens in fragments and SMTP refuses insecure overrides", () => {
  const url = new URL(recoveryLink("https://portal.example.org", "one-time"))
  assert.equal(url.search, "")
  assert.equal(url.hash, "#reset=one-time")
  const opts = smtpOptions("smtp://user:p%40ss@mail.example.org:587")
  assert.equal(opts.auth?.pass, "p@ss")
  assert.equal(opts.requireTLS, true)
  assert.equal(opts.tls.rejectUnauthorized, true)
  assert.throws(() => smtpOptions("smtp://mail.example.org?ignoreTLS=true"))
  assert.throws(() => smtpOptions("http://mail.example.org"))
})
