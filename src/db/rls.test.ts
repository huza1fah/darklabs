import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import { readFile } from "node:fs/promises"
import { closeDb, poolSize, withAdmin, withStore, withUser } from "./index"
import { ensureSchema, validateHistory } from "./migrations"
import { createUser, currentUser, getAuth } from "./auth"

// Never run the fixtures against the developer's configured database.
delete process.env.DATABASE_URL
delete process.env.PGLITE_DIR
delete process.env.BETTER_AUTH_SECRET
process.env.BETTER_AUTH_URL = "http://localhost:3000"
process.env.DARKLABS_DEMO = "1"

before(async () => {
  await withAdmin(async (tx) => {
    await tx.query(`INSERT INTO "user"(id,name,email)
      SELECT k,k,k || '@example.org' FROM unnest(array['a','op','owner','viewer','b','stranger']) k`)
    await tx.query("INSERT INTO agencies(id,name) VALUES ('A','A'),('B','B')")
    await tx.query("INSERT INTO clients(id,agency_id,name) VALUES ('x','A','X'),('y','A','Y'),('z','B','Z')")
    await tx.query(`INSERT INTO memberships(agency_id,user_id,client_id,role)
      VALUES ('A','a',null,'admin'),('A','op','x','operator'),('A','owner','x','owner'),
             ('A','viewer','x','viewer'),('B','b',null,'admin')`)
    await tx.query(`INSERT INTO stores(id,agency_id,client_id,name)
      VALUES ('one','A','x','One'),('two','A','x','Two'),('three','A','y','Three'),('four','B','z','Four')`)
    await tx.query(`INSERT INTO orders(agency_id,client_id,store_id,order_ref,ordered_at,status,total)
      SELECT agency_id,client_id,id,'same-order',now(),'paid',501 FROM stores`)
    await tx.query(`INSERT INTO connections(agency_id,client_id,store_id,tokens)
      SELECT agency_id,client_id,id,'test-placeholder' FROM stores`)
    await tx.query(`INSERT INTO notes(agency_id,client_id,body,internal)
      VALUES ('A','x','private',true), ('A','x','public',false), ('B','z','other',false)`)
    await tx.query(`INSERT INTO reports(agency_id,client_id,title,body,period_start,period_end,published)
      VALUES ('A','x','draft','draft',current_date,current_date,false),
             ('A','x','published','shared',current_date,current_date,true),
             ('A','y','other','other',current_date,current_date,true)`)
  })
})

after(closeDb)

test("Legacy history upgrades once and preserves accepted invitations and the newest outstanding link", async () => {
  const { PGlite } = await import("@electric-sql/pglite")
  const legacy = await PGlite.create("memory://")
  try {
    await legacy.exec(
      "CREATE TABLE darklabs_migrations(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())",
    )
    for (const name of ["001_schema.sql", "002_isolation.sql"]) {
      await legacy.exec(await readFile("src/db/migrations/" + name, "utf8"))
      await legacy.query("INSERT INTO darklabs_migrations(name) VALUES ($1)", [name])
    }
    await legacy.exec(`
      INSERT INTO agencies(id,name) VALUES ('one','First');
      INSERT INTO invitations(agency_id,email,role,token_hash,expires_at,created_at,accepted_at) VALUES
        ('one','admin@example.org','admin','old',now()+interval '1 day',now()-interval '1 day',null),
        ('one','ADMIN@example.org','admin','latest',now()+interval '2 days',now(),null),
        ('one','admin@example.org','admin','accepted',now()+interval '2 days',now(),now());
    `)
    for (const upgrade of [true, true, false]) {
      await legacy.transaction((client) =>
        ensureSchema(
          {
            async exec(sql) {
              await client.exec(sql)
            },
            async query<T>(sql: string, values?: any[]) {
              const result = await client.query<T>(sql, values)
              return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
            },
          },
          upgrade,
          true,
        ),
      )
    }
    const survivors = await legacy.query("SELECT token_hash FROM invitations ORDER BY token_hash")
    assert.deepEqual(survivors.rows, [{ token_hash: "accepted" }, { token_hash: "latest" }])
  } finally {
    await legacy.close()
  }
})

test("Postgres startup verifies migration order and checksums without DDL and detects disabled policies", async () => {
  const { rows } = await withAdmin((tx) =>
    tx.query("SELECT name,checksum FROM darklabs_migrations ORDER BY name"),
  )
  assert.ok(rows.length >= 3)
  validateHistory(rows, false)
  validateHistory(
    rows.slice(0, 2).map((entry) => ({ ...entry, checksum: null })),
    true,
  )
  assert.throws(() => validateHistory(rows.slice(1), true), /order/)
  assert.throws(() => validateHistory(rows.slice(0, -1), false), /migrate-only/)
  assert.throws(() => validateHistory([...rows, { name: "unknown.sql", checksum: "abc" }], true), /older/)
  assert.throws(
    () =>
      validateHistory(
        rows.map((entry) => ({ ...entry, checksum: "wrong" })),
        false,
      ),
    /checksum/,
  )
  const exec = async () => {
    throw new Error("Unexpected DDL at startup")
  }
  await withAdmin((tx) => ensureSchema({ query: tx.query, exec }, false, true))
  await assert.rejects(
    withAdmin(async (tx) => {
      await tx.query("ALTER TABLE reports DISABLE ROW LEVEL SECURITY")
      await ensureSchema({ query: tx.query, exec }, false, true)
    }),
    /row security/,
  )
  assert.equal(poolSize("12"), 12)
  assert.equal(poolSize("100"), 100)
  for (const bad of ["0", "-2", "1.1", "", "1000", "20ms"]) assert.throws(() => poolSize(bad), /DB_POOL_MAX/)
})

test("Operational metadata, invitation hashes and worker credentials stay private", async () => {
  await withAdmin(async (tx) => {
    await tx.query("INSERT INTO worker_heartbeat(environment) VALUES ('fixture')")
    await tx.query("INSERT INTO ebay_deletion_receipts(event_hash) VALUES ('fixture')")
  })
  for (const sql of [
    "SELECT * FROM worker_heartbeat",
    "SELECT * FROM ebay_deletion_receipts",
    "SELECT * FROM audit_log",
    "SELECT token_hash FROM invitations",
    "SELECT * FROM oauth_attempts",
  ]) {
    await assert.rejects(
      withUser("a", (tx) => tx.query(sql)),
      { code: "42501" },
    )
    await assert.rejects(
      withStore("A", "x", "one", (tx) => tx.query(sql)),
      { code: "42501" },
    )
  }
  await assert.rejects(
    withStore("A", "x", "one", (tx) => tx.query("UPDATE stores SET seller_id='other'")),
    { code: "42501" },
  )
  await assert.rejects(
    withStore("A", "x", "one", (tx) => tx.query("DELETE FROM connections")),
    { code: "42501" },
  )
  await assert.rejects(
    withUser("a", (tx) => tx.query("UPDATE reports SET client_id='y'")),
    { code: "42501" },
  )
  await assert.rejects(
    withUser("a", (tx) =>
      tx.query("INSERT INTO notes(agency_id,client_id,body,author_id) VALUES ('A','x','fake','op')"),
    ),
    { code: "42501" },
  )
})

test("Only one pending invitation per scope and email, with transactional audit metadata", async () => {
  const sql =
    "INSERT INTO invitations(agency_id,role,email,token_hash,invited_by,expires_at) VALUES('A','admin',$1,$2,$3,now()+interval '1 day') RETURNING id"
  const first = await withUser("a", (tx) =>
    tx.query(sql, ["new-admin@example.org", "private-test-digest", "a"]),
  )
  await assert.rejects(
    withUser("a", (tx) => tx.query(sql, ["new-admin@EXAMPLE.org", "second", "a"])),
    { code: "23505" },
  )
  await assert.rejects(
    withUser("a", (tx) => tx.query(sql, ["another@example.org", "third", "b"])),
    { code: "42501" },
  )
  const id = first.rows[0].id
  const audit = await withAdmin((tx) => tx.query("SELECT * FROM audit_log WHERE entity_id=$1", [id]))
  assert.equal(audit.rowCount, 1)
  assert.equal(audit.rows[0].actor_id, "a")
  assert.equal(audit.rows[0].agency_id, "A")
  assert.equal(audit.rows[0].operation, "INSERT")
  assert.doesNotMatch(JSON.stringify(audit.rows), /example\.org|private-test-digest/)
  await withUser("a", (tx) => tx.query("DELETE FROM invitations WHERE id=$1", [id]))
  assert.equal(
    (await withAdmin((tx) => tx.query("SELECT * FROM audit_log WHERE entity_id=$1", [id]))).rowCount,
    2,
  )
  assert.equal(
    (await withUser("a", (tx) => tx.query("DELETE FROM memberships WHERE user_id='a'"))).rowCount,
    0,
  )
})

test("RLS narrows unfiltered queries for two agencies, operator, owner, viewer and non-member", async () => {
  const counts = (id: string) =>
    withUser(
      id,
      async (tx) => {
        const result = await tx.query(`SELECT (SELECT count(*)::int FROM agencies) agencies,
      (SELECT count(*)::int FROM clients) clients, (SELECT count(*)::int FROM orders) orders,
      (SELECT count(*)::int FROM reports) reports, (SELECT count(*)::int FROM notes) notes,
      (SELECT count(*)::int FROM "user") users`)
        return Object.values(result.rows[0])
      },
      { snapshot: true },
    )
  assert.deepEqual(await counts("a"), [1, 2, 3, 3, 2, 4])
  assert.deepEqual(await counts("op"), [1, 1, 2, 2, 2, 4])
  assert.deepEqual(await counts("owner"), [1, 1, 2, 1, 1, 1])
  assert.deepEqual(await counts("viewer"), [1, 1, 0, 1, 0, 1])
  assert.deepEqual(await counts("b"), [1, 1, 1, 0, 1, 1])
  assert.deepEqual(await counts("stranger"), [0, 0, 0, 0, 0, 1])
  const published = await withUser("viewer", (tx) => tx.query("SELECT body FROM reports"))
  assert.deepEqual(published.rows, [{ body: "shared" }])
  const updates = await withUser("owner", (tx) => tx.query("SELECT body FROM notes"))
  assert.deepEqual(updates.rows, [{ body: "public" }])
})

test("Reject foreign writes, leaked credentials, forged ancestry and unsubstantiated profit", async () => {
  const write = (id: string) =>
    withUser(id, (tx) => tx.query("INSERT INTO notes(agency_id,client_id,body) VALUES('A','y','test')"))
  await assert.rejects(write("b"), { code: "42501" })
  await assert.rejects(write("op"), { code: "42501" })
  await assert.rejects(write("viewer"), { code: "42501" })
  await assert.rejects(
    withUser("a", (tx) => tx.query("SELECT tokens FROM connections")),
    { code: "42501" },
  )
  await assert.rejects(
    withUser("a", (tx) => tx.query("SELECT password FROM account")),
    { code: "42501" },
  )
  await assert.rejects(
    withAdmin((tx) =>
      tx.query(
        "INSERT INTO costs(agency_id,client_id,store_id,sku,unit_cost) VALUES('A','x','four','sku',99)",
      ),
    ),
    { code: "23503" },
  )
  await assert.rejects(
    withAdmin((tx) => tx.query("UPDATE orders SET reconciled_at=now()")),
    { code: "23514" },
  )
  const result = await withUser("owner", (tx) =>
    tx.query("UPDATE clients SET business_confirmed=true RETURNING id"),
  )
  assert.deepEqual(result.rows, [{ id: "x" }])
})

test("Worker credentials remain bound to one exact store, including siblings in the same workspace", async () => {
  const select = "SELECT store_id FROM connections"
  const scoped = await withStore("A", "x", "one", (tx) => tx.query(select))
  assert.deepEqual(scoped.rows, [{ store_id: "one" }])
  assert.equal((await withStore("A", "x", "three", (tx) => tx.query(select))).rowCount, 0)
  assert.equal(
    (await withStore("A", "x", "one", (tx) => tx.query("UPDATE orders SET needs_attention=true"))).rowCount,
    1,
  )
  await assert.rejects(
    withStore("A", "x", "one", (tx) =>
      tx.query(
        "INSERT INTO sync_history(agency_id,client_id,store_id,kind,status) VALUES ('A','x','two','orders','success')",
      ),
    ),
    { code: "42501" },
  )
  assert.equal((await withAdmin((tx) => tx.query("SELECT * FROM orders WHERE needs_attention"))).rowCount, 1)
})

test("An admin can invite into a new client and revoked membership takes effect at next transaction", async () => {
  const workspace = await withUser("a", async (tx) => {
    const created = await tx.query("INSERT INTO clients(agency_id,name) VALUES ('A','New') RETURNING id")
    const id = created.rows[0].id
    await tx.query(
      "INSERT INTO invitations(agency_id,client_id,email,role,token_hash,expires_at,invited_by) VALUES('A',$1,'new@example.org','owner','fixture',now()+interval '1 day','a')",
      [id],
    )
    return id
  })
  const activate =
    "INSERT INTO memberships(agency_id,client_id,user_id,role) VALUES ('A',$1,'stranger','owner')"
  await assert.rejects(
    withUser("a", (tx) => tx.query(activate, [workspace])),
    { code: "42501" },
  )
  await withAdmin((tx) => tx.query(activate, [workspace]))
  assert.equal((await withUser("stranger", (tx) => tx.query("SELECT id FROM clients"))).rowCount, 1)
  await withUser("a", (tx) => tx.query("DELETE FROM memberships WHERE user_id='stranger'"))
  assert.equal((await withUser("stranger", (tx) => tx.query("SELECT id FROM clients"))).rowCount, 0)
})

test("Invitation identity rolls back with its transaction, public signup stays disabled, logout revokes a real session", async () => {
  const email = "invited@example.org"
  const password = "Sample-Test-Password"
  await assert.rejects(
    withAdmin(async (tx) => {
      await createUser("Invited", email, password, tx)
      throw new Error("Invitation revoked")
    }),
    /Invitation revoked/,
  )
  const auth = await getAuth()
  const post = (path: string, data: object, cookie = "") =>
    auth.handler(
      new Request("http://localhost:3000/api/auth/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000", cookie },
        body: JSON.stringify(data),
      }),
    )
  assert.equal((await post("sign-up/email", { name: "Invited", email, password })).ok, false)
  const user = await createUser("Invited", email, password)
  const login = await post("sign-in/email", { email, password })
  assert.equal(login.status, 200)
  const cookie = login.headers.get("set-cookie")!.split(";")[0]
  const headers = new Headers({ cookie })
  assert.deepEqual(await currentUser(headers), user)
  assert.equal((await post("sign-out", {}, cookie)).ok, true)
  assert.equal(await currentUser(headers), null)
})

test("Password changes require the current password and replace all sessions, including the requesting session", async () => {
  const { POST } = await import("../app/api/auth/[...all]/route")
  const email = "change@example.org"
  const password = "Test-Current-Password"
  const newPassword = "Test-New-Password"
  const user = await createUser("Change", email, password)
  const post = (path: string, data: object, cookie = "") =>
    POST(
      new Request("http://localhost:3000/api/auth/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000", cookie },
        body: JSON.stringify(data),
      }),
    )
  const session = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]
  const change = { currentPassword: password, newPassword, revokeOtherSessions: false }
  assert.equal((await post("change-password", change)).status, 404)
  // Use the test's existing in-memory adapter while exercising the non-demo handler.
  await getAuth()
  process.env.DARKLABS_DEMO = "0"
  try {
    const cookie = session(await post("sign-in/email", { email, password }))
    const other = session(await post("sign-in/email", { email, password }))
    assert.equal((await post("change-password", change)).ok, false)
    assert.equal(
      (await post("change-password", { ...change, currentPassword: "incorrect" }, cookie)).ok,
      false,
    )
    assert.deepEqual(await currentUser(new Headers({ cookie })), user)
    const result = await post("change-password", change, cookie)
    assert.equal(result.status, 200)
    for (const token of [other, cookie]) assert.equal(await currentUser(new Headers({ cookie: token })), null)
    assert.deepEqual(await currentUser(new Headers({ cookie: session(result) })), user)
    assert.equal((await post("sign-in/email", { email, password })).ok, false)
    assert.ok((await post("sign-in/email", { email, password: newPassword })).ok)
  } finally {
    process.env.DARKLABS_DEMO = "1"
  }
})

test("A password reset uses a hashed, expiring, single-use token and revokes existing sessions", async () => {
  const auth = await getAuth()
  const options = (await auth.$context).options.emailAndPassword!
  assert.equal(options.sendResetPassword, undefined)
  assert.equal(options.resetPasswordTokenExpiresIn, 900)
  let token = ""
  // Capture the token in process, never opening a mail transport during tests.
  options.sendResetPassword = async (message) => {
    token = message.token
  }
  const post = (path: string, body: object) =>
    auth.handler(
      new Request("http://localhost:3000/api/auth/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify(body),
      }),
    )
  try {
    const email = "recover@example.org"
    const password = "Test-Old-Password"
    const newPassword = "Test-Replacement-Password"
    const user = await createUser("Recover", email, password)
    const login = await post("sign-in/email", { email, password })
    const headers = new Headers({ cookie: login.headers.get("set-cookie")!.split(";")[0] })
    assert.deepEqual(await currentUser(headers), user)
    assert.ok((await post("request-password-reset", { email })).ok)
    assert.ok(token.length >= 16)
    const verification = await withAdmin((tx) =>
      tx.query("SELECT * FROM verification WHERE value=$1", [user.id]),
    )
    assert.equal(verification.rowCount, 1)
    assert.ok(!JSON.stringify(verification.rows).includes(token))
    assert.ok((await post("reset-password", { token, newPassword })).ok)
    assert.equal(await currentUser(headers), null)
    assert.equal((await post("reset-password", { token, newPassword: password })).ok, false)
    assert.ok((await post("sign-in/email", { email, password: newPassword })).ok)
  } finally {
    options.sendResetPassword = undefined
  }
})
