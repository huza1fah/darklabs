import { randomBytes } from "node:crypto"
import { writeFile } from "node:fs/promises"
const host = process.argv[2]?.toLowerCase()
const portalOnly = process.argv[4] === "--portal-only"
const stage = process.argv[3] || "production"
if (
  process.argv.length > 5 ||
  (process.argv.length > 4 && !portalOnly) ||
  !host ||
  !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) ||
  host.length > 253 ||
  !["production", "staging"].includes(stage)
) {
  console.error("Usage: npm run config:init -- portal.example.org [production|staging] [--portal-only]")
  process.exit(1)
}
const key = () => randomBytes(32).toString("base64url")
const value = [
  "DARKLABS_STAGE=" + stage,
  "APP_HOST=" + host,
  "BETTER_AUTH_URL=https://" + host,
  "POSTGRES_PASSWORD=" + key(),
  "DB_PASSWORD=" + key(),
  "DB_POOL_MAX=10",
  "BETTER_AUTH_SECRET=" + key(),
  ...(portalOnly
    ? ["DARKLABS_PORTAL_ONLY=1"]
    : [
        "EBAY_ENV=" + (stage === "production" ? "production" : "sandbox"),
        "EBAY_TOKEN_KEY=" + randomBytes(32).toString("base64"),
        "EBAY_DELETION_TOKEN=" + key(),
        "EBAY_DELETION_URL=https://" + host + "/api/ebay/deletion",
        "EBAY_CLIENT_ID=",
        "EBAY_CLIENT_SECRET=",
        "EBAY_RUNAME=",
        "EBAY_SIGNING_KEY_JWE=",
        "EBAY_SIGNING_PRIVATE_KEY=",
      ]),
  "SMTP_URL=",
  "SMTP_FROM=",
  "",
].join("\n")
try {
  await writeFile(".env.deploy", value, { flag: "wx", mode: 0o600 })
  console.log(
    portalOnly
      ? "Created .env.deploy for the portal. Back up the keys separately."
      : "Created .env.deploy. Fill in marketplace and mail settings. Back up the keys separately.",
  )
} catch (e) {
  console.error(
    e.code === "EEXIST" ? "Refusing to overwrite existing .env.deploy." : "Could not create .env.deploy.",
  )
  process.exitCode = 1
}
