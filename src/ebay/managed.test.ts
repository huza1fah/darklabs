import { strict as assert } from "node:assert"
import { generateKeyPairSync, randomBytes } from "node:crypto"
import { chmod, mkdtemp, readFile, readdir, rmdir, stat, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { addManagedFinance, deletionToken, isManaged, loadManaged, saveManaged } from "./managed"
import { config, EbayError, open, scopeRoot, seal } from "./protocol"

const input = {
  clientId: "app-PRD-123",
  clientSecret: "test-fixture-secret",
  ruName: "Developer-App-PRD-123",
}
const success = () => Response.json({ access_token: "temporary-verification-token", expires_in: 7200 })
const secret = () => randomBytes(32).toString("base64")
const rejected = (status: number) => (error: unknown) => {
  assert.ok(error instanceof EbayError)
  assert.equal(error.status, status)
  assert.doesNotMatch(
    error.message,
    /test-fixture|private-value|temporary-verification|password|https:|credentials\.v1/,
  )
  return true
}

function clearRuntime() {
  for (const name of Object.keys(process.env)) if (name.startsWith("EBAY_")) delete process.env[name]
}

async function setup(t: TestContext) {
  const snapshot = { ...process.env }
  const original = globalThis.fetch
  const dir = await mkdtemp(join(tmpdir(), "darklabs-managed-test-"))
  t.after(async () => {
    globalThis.fetch = original
    for (const k of Object.keys(process.env)) if (!(k in snapshot)) delete process.env[k]
    Object.assign(process.env, snapshot)
    for (const item of await readdir(dir)) await unlink(join(dir, item))
    await rmdir(dir)
  })
  clearRuntime()
  Object.assign(process.env, {
    DARKLABS_EBAY_DIR: dir,
    DARKLABS_EBAY_KEY: secret(),
    DARKLABS_PORTAL_ONLY: "1",
    BETTER_AUTH_URL: "https://portal.example.test",
    BETTER_AUTH_SECRET: secret(),
  })
  globalThis.fetch = async () => {
    throw new Error("Unexpected external request")
  }
  return { dir, path: join(dir, "credentials.v1") }
}

test("only the chosen signed-in admin can configure the app after password re-entry", async (t) => {
  await setup(t)
  delete process.env.DATABASE_URL
  delete process.env.PGLITE_DIR
  process.env.DARKLABS_DEMO = "1"
  const { createUser, getAuth } = await import("../db/auth")
  const { closeDb, withAdmin } = await import("../db")
  const { GET, POST } = await import("../app/api/ebay/setup/route")
  const { GET: challenge } = await import("../app/api/ebay/deletion/route")
  const { hash } = await import("./protocol")
  const base = process.env.BETTER_AUTH_URL!
  const password = secret()
  const admin = await createUser("Admin", "a@example.org", password)
  const other = await createUser("Other", "b@example.org", password)
  t.after(closeDb)
  await withAdmin(async (tx) => {
    await tx.query("insert into agencies (id,name) values ('a','Agency')")
    await tx.query(
      "insert into memberships (user_id,agency_id,role) values ($1,'a','admin'),($2,'a','admin')",
      [admin.id, other.id],
    )
  })
  const auth = await getAuth()
  const login = async (email: string) => {
    const r = await auth.handler(
      new Request(base + "/api/auth/sign-in/email", {
        method: "POST",
        headers: { origin: base, "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      }),
    )
    assert.equal(r.status, 200)
    return r.headers.get("set-cookie")!.split(";")[0]
  }
  const cookie = await login(admin.email),
    otherCookie = await login(other.email)
  process.env.DARKLABS_DEMO = "0"
  process.env.DARKLABS_EBAY_AGENCY_ID = "a"
  process.env.DARKLABS_EBAY_ADMIN_ID = admin.id
  const get = (cookie: string) => GET(new Request(base + "/api/ebay/setup", { headers: { cookie } }))
  const post = (body: object, origin = base, session = cookie) =>
    POST(
      new Request(base + "/api/ebay/setup", {
        method: "POST",
        headers: { cookie: session, origin, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    )
  assert.equal((await get("")).status, 401)
  assert.equal((await get(otherCookie)).status, 403)
  const summary = await get(cookie)
  assert.equal(summary.status, 200)
  assert.ok(!(await summary.text()).includes(deletionToken()))
  assert.equal((await post({ action: "reveal", password }, "https://other.example.test")).status, 403)
  assert.equal((await post({ action: "reveal", password: "incorrect" })).status, 403)
  const proof = await post({ action: "reveal", password })
  assert.equal(proof.status, 200)
  assert.equal((await proof.json()).deletionToken, deletionToken())
  const endpoint = base + "/api/ebay/deletion"
  const result = await challenge(new Request(endpoint + "?challenge_code=test"))
  assert.equal((await result.json()).challengeResponse, hash("test" + deletionToken() + endpoint))
  globalThis.fetch = async () => success()
  const save = { action: "save", password, ...input }
  assert.equal((await post(save)).status, 200)
  assert.equal((await post(save)).status, 409)
  assert.equal((await post({ action: "reveal", password })).status, 200)
  assert.equal((await (await get(cookie)).json()).finance, false)
  const { pair, der } = signingFixture("pem")
  const finance = { action: "finance", password, ...pair }
  assert.equal((await post(finance, base, otherCookie)).status, 403)
  assert.equal((await post({ ...finance, password: "incorrect" })).status, 403)
  const enabled = await post(finance)
  assert.equal(enabled.status, 200)
  assert.deepEqual(await enabled.json(), { ok: true })
  assert.equal((await post(finance)).status, 409)
  const status = await (await get(cookie)).text()
  assert.equal(JSON.parse(status).finance, true)
  for (const value of [input.clientSecret, pair.signingKeyJwe, der, deletionToken(), password])
    assert.ok(!status.includes(value))
  await withAdmin((tx) => tx.query("delete from memberships where user_id=$1", [admin.id]))
  assert.equal((await get(cookie)).status, 403)
})

test("single host setup publishes one complete encrypted file and restores all fields", async (t) => {
  const { dir, path } = await setup(t)
  const key = process.env.DARKLABS_EBAY_KEY
  const proof = deletionToken()
  assert.match(proof, /^[A-Za-z0-9_-]{32,80}$/)
  assert.equal(isManaged(), true)
  assert.equal(await loadManaged(), false)
  let calls = 0
  globalThis.fetch = async (target, init) => {
    calls++
    assert.equal(String(target), "https://api.ebay.com/identity/v1/oauth2/token")
    assert.equal(init?.method, "POST")
    assert.equal(init?.redirect, "error")
    assert.ok(init?.signal instanceof AbortSignal)
    assert.equal(init?.cache, "no-store")
    const headers = new Headers(init?.headers)
    assert.equal(
      headers.get("authorization"),
      "Basic " + Buffer.from(input.clientId + ":" + input.clientSecret).toString("base64"),
    )
    assert.deepEqual(Object.fromEntries(new URLSearchParams(String(init?.body))), {
      grant_type: "client_credentials",
      scope: scopeRoot,
    })
    return success()
  }
  await saveManaged({ ...input, signingPrivateKey: "", signingKeyJwe: "" })
  assert.equal(calls, 1)
  await assert.rejects(saveManaged(input), rejected(409))
  assert.equal(calls, 1)
  assert.deepEqual(await readdir(dir), ["credentials.v1"])
  const bytes = await readFile(path)
  if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o777, 0o600)
  const token = process.env.EBAY_TOKEN_KEY!
  assert.equal(Buffer.from(token, "base64").length, 32)
  assert.notEqual(token, key)
  for (const value of [...Object.values(input), proof, token, key!, "temporary-verification-token"]) {
    assert.equal(bytes.includes(value), false)
  }
  clearRuntime()
  process.env.EBAY_SIGNING_PRIVATE_KEY = "stale"
  process.env.EBAY_SIGNING_KEY_JWE = "stale"
  assert.ok((await Promise.all(Array.from({ length: 12 }, () => loadManaged()))).every(Boolean))
  assert.equal(calls, 1)
  assert.equal(process.env.EBAY_ENV, "production")
  assert.equal(process.env.EBAY_CLIENT_ID, input.clientId)
  assert.equal(process.env.EBAY_CLIENT_SECRET, input.clientSecret)
  assert.equal(process.env.EBAY_RUNAME, input.ruName)
  assert.equal(process.env.EBAY_TOKEN_KEY, token)
  assert.equal(process.env.EBAY_DELETION_TOKEN, proof)
  assert.equal(process.env.EBAY_DELETION_URL, "https://portal.example.test/api/ebay/deletion")
  assert.equal(process.env.EBAY_SIGNING_PRIVATE_KEY, undefined)
  assert.equal(process.env.EBAY_SIGNING_KEY_JWE, undefined)
  assert.equal(process.env.DARKLABS_PORTAL_ONLY, "1")
  clearRuntime()
  process.env.DARKLABS_EBAY_KEY = secret()
  assert.notEqual(deletionToken(), proof)
  await assert.rejects(loadManaged(), rejected(503))
  process.env.DARKLABS_EBAY_KEY = key
  if (process.platform !== "win32") {
    await chmod(path, 0o644)
    await assert.rejects(loadManaged(), rejected(503))
    await chmod(path, 0o600)
  }
  bytes[bytes.length - 1] ^= 1
  await writeFile(path, bytes)
  await assert.rejects(loadManaged(), rejected(503))
  assert.equal(process.env.EBAY_TOKEN_KEY, undefined)
  await assert.rejects(saveManaged(input), rejected(409))
})

test("invalid inputs and upstream errors never expose or persist credentials", async (t) => {
  const { dir } = await setup(t)
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return Response.json({ message: "private-value" }, { status: 401 })
  }
  for (const entry of [
    { ...input, password: "private-value" },
    { ...input, clientId: "bad:value" },
    { ...input, ruName: "https://example.test" },
    { ...input, clientSecret: "" },
    { ...input, signingKeyJwe: "private-value" },
    { ...input, signingPrivateKey: "private-value" },
    { ...input, signingPrivateKey: secret(), signingKeyJwe: "invalid" },
  ])
    await assert.rejects(saveManaged(entry), rejected(400))
  assert.equal(calls, 0)
  await assert.rejects(saveManaged(input), rejected(400))
  assert.equal(calls, 1)
  globalThis.fetch = async () => {
    throw new Error(input.clientSecret)
  }
  await assert.rejects(saveManaged(input), rejected(502))
  globalThis.fetch = async () => Response.redirect("https://example.test/")
  await assert.rejects(saveManaged(input), rejected(502))
  globalThis.fetch = async () => Response.json({})
  await assert.rejects(saveManaged(input), rejected(502))
  assert.deepEqual(await readdir(dir), [])
  assert.equal(process.env.EBAY_CLIENT_SECRET, undefined)
  delete process.env.DARKLABS_EBAY_KEY
  delete process.env.DARKLABS_EBAY_DIR
  assert.equal(isManaged(), false)
  assert.equal(await loadManaged(), false)
  await assert.rejects(saveManaged(input), rejected(503))
  process.env.DARKLABS_EBAY_DIR = "relative"
  process.env.DARKLABS_EBAY_KEY = secret()
  await assert.rejects(loadManaged(), rejected(503))
  process.env.DARKLABS_EBAY_DIR = dir
  process.env.DARKLABS_EBAY_KEY = "invalid"
  await assert.rejects(saveManaged(input), rejected(503))
})

function signingFixture(format: "pem" | "der") {
  const { privateKey } = generateKeyPairSync("ed25519")
  const der = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64")
  const signingPrivateKey =
    format === "der" ? der : privateKey.export({ format: "pem", type: "pkcs8" }).toString()
  const header = Buffer.from(JSON.stringify({ alg: "A256GCMKW", enc: "A256GCM" })).toString("base64url")
  const signingKeyJwe = [
    header,
    ...[32, 12, 100, 16].map((bytes) => randomBytes(bytes).toString("base64url")),
  ].join(".")
  return { der, pair: { signingPrivateKey, signingKeyJwe } }
}

for (const format of ["pem", "der"] as const) {
  test("concurrent saves preserve one keyset including " + format + " signing material", async (t) => {
    const { dir, path } = await setup(t)
    const {
      der,
      pair: { signingPrivateKey, signingKeyJwe },
    } = signingFixture(format)
    globalThis.fetch = async () => success()
    const results = await Promise.allSettled(
      ["app-a", "app-b"].map((clientId) =>
        saveManaged({ ...input, clientId, signingPrivateKey, signingKeyJwe }),
      ),
    )
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
    for (const r of results) if (r.status === "rejected") rejected(409)(r.reason)
    assert.deepEqual(await readdir(dir), ["credentials.v1"])
    const winner = process.env.EBAY_CLIENT_ID
    const token = process.env.EBAY_TOKEN_KEY
    clearRuntime()
    assert.equal(await loadManaged(), true)
    assert.equal(process.env.EBAY_CLIENT_ID, winner)
    assert.equal(process.env.EBAY_TOKEN_KEY, token)
    assert.equal(process.env.EBAY_SIGNING_PRIVATE_KEY, der)
    assert.equal(process.env.EBAY_SIGNING_KEY_JWE, signingKeyJwe)
    const bytes = await readFile(path)
    await assert.rejects(addManagedFinance(signingFixture(format).pair), rejected(409))
    assert.deepEqual(await readFile(path), bytes)
  })
}

test("finance setup is additive, survives reload and keeps old encrypted seller grants usable", async (t) => {
  const { dir, path } = await setup(t)
  let requests = 0
  globalThis.fetch = async () => {
    requests++
    return success()
  }
  await saveManaged(input)
  assert.equal(config().finance, false)
  const bytes = await readFile(path)
  const key = process.env.EBAY_TOKEN_KEY
  const proof = process.env.EBAY_DELETION_TOKEN
  const store = { agency_id: "a", client_id: "c", store_id: "s" }
  const grant = { access: secret(), refresh: secret(), expires: Date.now() + 7200000, finance: false }
  const sealed = seal(store, grant)

  // Simulate setup from a different replica without any in-memory app config.
  clearRuntime()
  const attempts = [signingFixture("pem"), signingFixture("der")]
  const results = await Promise.allSettled(attempts.map(({ pair }) => addManagedFinance(pair)))
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1)
  for (const r of results) if (r.status === "rejected") rejected(409)(r.reason)
  const winner = attempts[results.findIndex((r) => r.status === "fulfilled")]
  const updated = await readFile(path)
  assert.notDeepEqual(updated, bytes)
  assert.deepEqual(await readdir(dir), ["credentials.v1"])
  if (process.platform !== "win32") assert.equal((await stat(path)).mode & 0o777, 0o600)
  for (const field of [...Object.values(input), key!, proof!, winner.der, winner.pair.signingKeyJwe]) {
    assert.equal(updated.includes(field), false)
  }
  assert.equal(config().finance, true)
  assert.deepEqual(open(store, sealed), grant)
  clearRuntime()
  assert.equal(await loadManaged(), true)
  assert.equal(process.env.EBAY_CLIENT_ID, input.clientId)
  assert.equal(process.env.EBAY_CLIENT_SECRET, input.clientSecret)
  assert.equal(process.env.EBAY_RUNAME, input.ruName)
  assert.equal(process.env.EBAY_TOKEN_KEY, key)
  assert.equal(process.env.EBAY_DELETION_TOKEN, proof)
  assert.equal(process.env.EBAY_DELETION_URL, "https://portal.example.test/api/ebay/deletion")
  assert.equal(process.env.EBAY_SIGNING_PRIVATE_KEY, winner.der)
  assert.equal(process.env.EBAY_SIGNING_KEY_JWE, winner.pair.signingKeyJwe)
  assert.equal(process.env.DARKLABS_PORTAL_ONLY, "1")
  assert.ok(config().scopes.includes(scopeRoot + "/sell.finances"))
  assert.deepEqual(open(store, sealed), grant)
  await assert.rejects(addManagedFinance(signingFixture("der").pair), rejected(409))
  await assert.rejects(saveManaged(input), rejected(409))
  assert.deepEqual(await readFile(path), updated)
  assert.equal(requests, 1)
})

test("finance setup rejects invalid, missing, locked or damaged configuration without replacing it", async (t) => {
  const { dir, path } = await setup(t)
  const { pair } = signingFixture("pem")
  await assert.rejects(addManagedFinance(pair), rejected(409))
  assert.deepEqual(await readdir(dir), [])
  globalThis.fetch = async () => success()
  await saveManaged(input)
  const bytes = await readFile(path)
  for (const invalid of [
    {},
    { signingPrivateKey: pair.signingPrivateKey },
    { signingKeyJwe: pair.signingKeyJwe },
    { signingPrivateKey: "", signingKeyJwe: " " },
    { ...pair, signingPrivateKey: "private-value" },
    { ...pair, signingKeyJwe: "invalid" },
    { ...pair, clientId: "different" },
    { ...pair, clientSecret: "private-value" },
    { ...pair, tokenKey: secret() },
    { ...pair, password: "private-value" },
  ])
    await assert.rejects(addManagedFinance(invalid), rejected(400))
  const pending = join(dir, ".credentials.v1.finance-pending")
  await writeFile(pending, "in use")
  await assert.rejects(addManagedFinance(pair), rejected(409))
  assert.equal(await readFile(pending, "utf8"), "in use")
  await unlink(pending)
  assert.deepEqual(await readFile(path), bytes)
  assert.equal(config().finance, false)
  clearRuntime()
  const master = process.env.DARKLABS_EBAY_KEY!
  process.env.DARKLABS_EBAY_KEY = secret()
  await assert.rejects(addManagedFinance(pair), rejected(503))
  assert.deepEqual(await readFile(path), bytes)
  process.env.DARKLABS_EBAY_KEY = master
  bytes[bytes.length - 1] ^= 1
  await writeFile(path, bytes)
  await assert.rejects(addManagedFinance(pair), rejected(503))
  assert.deepEqual(await readFile(path), bytes)
  assert.deepEqual(await readdir(dir), ["credentials.v1"])
  assert.equal(process.env.EBAY_SIGNING_PRIVATE_KEY, undefined)
  assert.equal(process.env.EBAY_TOKEN_KEY, undefined)
})
