import { test } from "node:test"
import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import nodemailer from "nodemailer"
import { POST as auth } from "../app/api/auth/[...all]/route"
import { POST } from "../app/api/platform/[action]/route"
import { closeDb, withAdmin } from "@/db"
import { demoPassword, initDemo } from "./server"
import { mailReady, mailFrom } from "./mail-transport"

const origin = "http://localhost:3000"
const agencyId = "darklabs"
const seed = () => randomBytes(32).toString("base64")
const headers = (cookie: string) => ({ origin, cookie, "content-type": "application/json" })
async function login(role: string) {
  const response = await auth(
    new Request(origin + "/api/auth/sign-in/email", {
      method: "POST",
      headers: headers(""),
      body: JSON.stringify({ email: role + "@darklabs.test", password: demoPassword }),
    }),
  )
  assert.equal(response.status, 200)
  return response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
}
async function run(action: string, cookie: string, body: object, status = 200) {
  const response = await POST(
    new Request(origin + "/api/platform/" + action, {
      method: "POST",
      headers: headers(cookie),
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ action }) },
  )
  const data = await response.json()
  assert.equal(response.status, status, data.error)
  return data
}

test("sender setup, invitation and ownership verification through signed routes use only mocked SMTP", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "darklabs-mail-"))
  t.after(async () => {
    await closeDb()
    await rm(dir, { recursive: true, force: true })
  })
  for (const key of ["DATABASE_URL", "SMTP_FROM", "SMTP_URL", "DARKLABS_EBAY_DIR", "DARKLABS_EBAY_KEY"])
    delete process.env[key]
  Object.assign(process.env, {
    DARKLABS_DEMO: "1",
    PGLITE_DIR: "memory://",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: seed(),
  })
  await initDemo()
  const admin = await login("admin"),
    operator = await login("operator")
  const actor = (await withAdmin((tx) => tx.query(`select id from "user" where email='admin@darklabs.test'`)))
    .rows[0].id
  const state = async (email: string) =>
    (await withAdmin((tx) => tx.query('select "emailVerified" ok from "user" where email=$1', [email])))
      .rows[0]?.ok
  Object.assign(process.env, {
    DARKLABS_DEMO: "0",
    DARKLABS_EBAY_AGENCY_ID: agencyId,
    DARKLABS_EBAY_ADMIN_ID: actor,
    DARKLABS_EBAY_DIR: dir,
    DARKLABS_EBAY_KEY: seed(),
    DARKLABS_MAIL_KEY: seed(),
  })
  let loginAccepted = false,
    verifications = 0
  const sent: { to: string; text: string; from: string }[] = []
  t.mock.method(
    nodemailer,
    "createTransport",
    (options: { host: string; port: number; requireTLS: boolean }) => {
      assert.equal(options.host, "smtp.resend.com")
      assert.equal(options.port, 587)
      assert.ok(options.requireTLS)
      return {
        close() {},
        async verify() {
          verifications++
          if (!loginAccepted) throw new Error("SMTP provider rejected password")
        },
        async sendMail(body: (typeof sent)[number]) {
          sent.push(body)
          return { accepted: [body.to] }
        },
      }
    },
  )
  const setup = {
    agencyId,
    password: demoPassword,
    provider: "resend",
    from: "portal@example.org",
    username: "resend",
    secret: seed(),
  }
  assert.equal(mailReady(), false)
  await run("mail-setup", "", setup, 401)
  await run("mail-setup", operator, setup, 403)
  await run("mail-setup", admin, { ...setup, agencyId: "harbour" }, 403)
  await run("mail-setup", admin, { ...setup, password: "incorrect" }, 403)
  await run("mail-setup", admin, { ...setup, provider: "localhost" }, 400)
  assert.equal(verifications, 0)
  await run("mail-setup", admin, setup, 400)
  assert.equal(mailReady(), false)
  loginAccepted = true
  assert.deepEqual(await run("mail-setup", admin, setup), { ok: true })
  assert.equal(mailReady(), true)
  assert.equal(mailFrom(), setup.from)
  assert.equal(sent.length, 0)
  const encrypted = await readFile(join(dir, "sender.v1"))
  assert.ok(!encrypted.includes(setup.secret) && !encrypted.includes(setup.from))
  const candidate = { agencyId, clientId: "form", role: "viewer", email: "private@example.org" }
  const result = await run("invite", admin, candidate)
  assert.deepEqual(result, { sent: true, email: candidate.email, clientId: candidate.clientId })
  const first = sent.at(-1)!
  assert.equal(first.from, setup.from)
  const token = first.text.match(/#invite=([\w-]{43})/)?.[1]
  assert.ok(token && !first.text.includes("?invite"))
  assert.equal((await run("invitation", "", { token })).email, candidate.email)
  await run("accept", "", { token, name: "Test", password: demoPassword })
  assert.equal(await state(candidate.email), true)
  await run("accept", "", { token, name: "Test", password: demoPassword }, 410)
  await run("confirm-address", admin, { request: true, email: "wrong@example.org" })
  assert.equal(sent.at(-1)?.to, "admin@darklabs.test")
  const code = sent.at(-1)?.text.match(/\d{8}/)?.[0]
  assert.ok(code)
  await run("confirm-address", operator, { code }, 400)
  assert.equal(await state("admin@darklabs.test"), false)
  await run("confirm-address", admin, { code })
  assert.equal(await state("admin@darklabs.test"), true)
  await run("confirm-address", admin, { code }, 400)
  await run("confirm-address", admin, { request: true }, 409)
  assert.equal(sent.length, 2)
  process.env.DARKLABS_MAIL_KEY = seed()
  t.mock.method(console, "error", () => {})
  assert.equal(mailReady(), false)
})
