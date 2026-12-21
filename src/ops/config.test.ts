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
