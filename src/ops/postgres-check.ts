/** PostgreSQL integration probe. All synthetic rows live in one rolled-back transaction. */
import { strict as assert } from "node:assert"
import { randomUUID } from "node:crypto"
import { Client } from "pg"
import { restrictToStore, type Tx } from "../db"
import { ensureSchema } from "../db/migrations"

let phase = "validating the isolated database target"

function target() {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error()
  const url = new URL(raw)
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.username ||
    !url.pathname.slice(1) ||
    (!local && process.env.CI !== "true") ||
    url.hash ||
    Array.from(url.searchParams.keys()).some((key) => key !== "sslmode")
  )
    throw new Error()
  // In particular never let a connection-string query override the validated host.
  return raw
}

async function probe(client: Client) {
  const tx: Tx = {
    async query<T>(text: string, values?: unknown[]) {
      const result = await client.query(text, values)
      return { rows: result.rows as T[], rowCount: result.rowCount ?? result.rows.length }
    },
  }
  const { query } = tx
  const count = async (expected: number, sql: string, args: unknown[] = []) => {
    assert.equal((await query(sql, args)).rowCount, expected)
  }
  const reject = async (sql: string, args: unknown[] = [], code = "42501") => {
    await query("SAVEPOINT forbidden")
    try {
      await assert.rejects(query(sql, args), { code })
    } finally {
      await query("ROLLBACK TO SAVEPOINT forbidden")
      await query("RELEASE SAVEPOINT forbidden")
    }
  }
  phase = "checking application owner and migration manifest"
  await query("SET LOCAL search_path = public")
  await count(
    1,
    `SELECT 1 FROM pg_roles r JOIN pg_database d ON d.datdba=r.oid
    WHERE d.datname=current_database() AND r.rolname=current_user AND NOT (r.rolsuper OR r.rolbypassrls)`,
  )
  await ensureSchema(
    {
      ...tx,
      async exec() {
        throw new Error("Unexpected migration DDL")
      },
    },
    false,
    false,
  )

  phase = "creating isolated rollback fixtures"
  const id = randomUUID()
  const agency = id + "-a",
    other = id + "-b"
  const clients = [id + "-c1", id + "-c2", id + "-c3"]
  const stores = [id + "-s1", id + "-s2", id + "-s3", id + "-s4"]
  const roles = ["admin", "operator", "owner", "viewer"] as const
  await query("INSERT INTO agencies(id,name) VALUES ($1,'Probe A'),($2,'Probe B')", [agency, other])
  for (const [i, c] of clients.entries()) {
    await query("INSERT INTO clients(id,agency_id,name) VALUES ($1,$2,'Probe')", [
      c,
      i === 2 ? other : agency,
    ])
  }
  for (const role of roles) {
    const uid = id + role
    await query(`INSERT INTO "user"(id,name,email) VALUES ($1,'Probe',$2)`, [uid, uid + "@example.invalid"])
    await query("INSERT INTO memberships(user_id,role,agency_id,client_id) VALUES($1,$2,$3,$4)", [
      uid,
      role,
      agency,
      role === "admin" ? null : clients[0],
    ])
  }
  for (const [i, store] of stores.entries()) {
    const args = [i === 3 ? other : agency, clients[Math.max(i - 1, 0)], store]
    await query("INSERT INTO stores(agency_id,client_id,id,name) VALUES($1,$2,$3,'Probe')", args)
    await query(
      `INSERT INTO orders(agency_id,client_id,store_id,order_ref,ordered_at,status,total)
      VALUES ($1,$2,$3,'probe-order',now(),'shipped',100)`,
      args,
    )
    await query(
      "INSERT INTO connections(agency_id,client_id,store_id,tokens) VALUES($1,$2,$3,'fixture')",
      args,
    )
  }
  for (const c of clients) {
    const args = [c === clients[2] ? other : agency, c]
    await query(
      `INSERT INTO notes(agency_id,client_id,body,internal)
      VALUES ($1,$2,'staff',true),($1,$2,'portal',false)`,
      args,
    )
    await query(
      `INSERT INTO reports(agency_id,client_id,title,period_start,period_end,body,published)
      SELECT $1,$2,'Probe',current_date,current_date,'Probe',visibility FROM unnest(ARRAY[true,false]) visibility`,
      args,
    )
  }
  await reject(
    `INSERT INTO listings(agency_id,client_id,store_id,sku,title)
    VALUES($1,$2,$3,'mismatch','Probe')`,
    [agency, clients[1], stores[0]],
    "23503",
  )

  phase = "checking member access and protected columns"
  await query("SET LOCAL ROLE darklabs_member")
  await query("SELECT set_config('darklabs.user_id',$1,true)", [id + "-unknown"])
  await count(0, "SELECT id FROM agencies")
  for (const role of roles) {
    phase = "checking " + role + " row isolation"
    await query("SELECT set_config('darklabs.user_id',$1,true)", [id + role])
    const admin = role === "admin",
      staff = admin || role === "operator",
      viewer = role === "viewer"
    await count(1, "SELECT id FROM agencies WHERE id=$1", [agency])
    await count(0, "SELECT id FROM agencies WHERE id=$1", [other])
    await count(admin ? 2 : 1, "SELECT id FROM clients WHERE id=ANY($1::text[])", [clients])
    await count(admin ? 3 : viewer ? 0 : 2, "SELECT id FROM orders WHERE store_id=ANY($1::text[])", [stores])
    await count(0, "SELECT id FROM orders WHERE store_id=$1", [stores[3]])
    await count(staff ? 2 : viewer ? 0 : 1, "SELECT id FROM notes WHERE client_id=$1", [clients[0]])
    await count(staff ? 2 : 1, "SELECT id FROM reports WHERE client_id=$1", [clients[0]])
    await count(0, "SELECT id FROM reports WHERE client_id=$1", [clients[2]])
    await count(0, "UPDATE clients SET name='Denied' WHERE id=$1", [clients[2]])
  }
  await query("SELECT set_config('darklabs.user_id',$1,true)", [id + "admin"])
  await reject("SELECT tokens FROM connections LIMIT 0")
  await reject("SELECT token_hash FROM invitations LIMIT 0")
  await reject("SELECT token FROM session LIMIT 0")
  await reject("SELECT event_hash FROM ebay_deletion_receipts LIMIT 0")
  await reject("SELECT last_seen FROM worker_heartbeat LIMIT 0")
  await reject("INSERT INTO notes(agency_id,client_id,author_id,body) VALUES ($1,$2,$3,'Denied')", [
    agency,
    clients[0],
    id + "operator",
  ])

  phase = "checking worker store boundaries"
  await query("SET LOCAL ROLE NONE")
  await restrictToStore(tx, agency, clients[0], stores[0])
  await count(1, "SELECT id FROM orders WHERE store_id=ANY($1::text[])", [stores])
  await count(1, "SELECT store_id FROM connections WHERE store_id=$1 FOR UPDATE", [stores[0]])
  await count(0, "UPDATE connections SET tokens='Denied' WHERE store_id=$1", [stores[1]])
  await count(1, "UPDATE stores SET progress=10 WHERE id=$1", [stores[0]])
  await reject("UPDATE stores SET name='Denied' WHERE id=$1", [stores[0]])
  await reject("DELETE FROM orders WHERE store_id=$1", [stores[0]])
  await reject("SELECT * FROM audit_log LIMIT 0")
  await query("SET LOCAL ROLE NONE")
  await restrictToStore(tx, other, clients[0], stores[0])
  await count(0, "SELECT store_id FROM connections WHERE store_id=ANY($1::text[])", [stores])
  return agency
}

async function main() {
  const client = new Client({
    connectionString: target(),
    application_name: "darklabs-postgres-check",
    connectionTimeoutMillis: 8_000,
    statement_timeout: 12_000,
    lock_timeout: 3_000,
    idle_in_transaction_session_timeout: 20_000,
  })
  try {
    phase = "connecting to PostgreSQL"
    await client.connect()
    await client.query("BEGIN")
    let fixture: string
    try {
      fixture = await probe(client)
    } finally {
      await client.query("ROLLBACK")
    }
    phase = "confirming rollback"
    assert.equal((await client.query("SELECT id FROM agencies WHERE id=$1", [fixture])).rowCount, 0)
    console.info("PostgreSQL migration history, member permissions, worker isolation and rollback passed.")
  } finally {
    await client.end()
  }
}

main().catch(() => {
  // Connection strings, driver errors and row contents must stay out of CI logs.
  console.error("PostgreSQL check failed while " + phase + ".")
  process.exitCode = 1
})
