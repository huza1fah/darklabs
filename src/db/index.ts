import { Pool, type PoolClient } from "pg"
import type { PGlite } from "@electric-sql/pglite"
import { ensureSchema, type Connection } from "./migrations"

export type Tx = {
  query<T = any>(sql: string, values?: any[]): Promise<{ rows: T[]; rowCount: number }>
}

type Database = { kind: "pg"; pool: Pool } | { kind: "embedded"; db: PGlite }
type Work<T> = (tx: Tx) => Promise<T>
const runtime = globalThis as typeof globalThis & {
  darklabsDb?: Promise<Database>
  darklabsClosing?: Promise<void>
  darklabsAuth?: unknown
  darkLabsSeed?: Promise<void>
}

export function isDemo(): boolean {
  if (process.env.DATABASE_URL) return false
  if (process.env.DARKLABS_DEMO !== undefined) return process.env.DARKLABS_DEMO === "1"
  return process.env.NODE_ENV !== "production"
}

function pgConnection(client: PoolClient): Connection {
  return {
    async query<T>(sql: string, values?: any[]) {
      const result = await client.query(sql, values)
      return { rows: result.rows as T[], rowCount: result.rowCount ?? result.rows.length }
    },
    async exec(sql) {
      await client.query(sql)
    },
  }
}

async function transaction<T>(db: Database, fn: (tx: Connection) => Promise<T>): Promise<T> {
  if (db.kind === "embedded") {
    return db.db.transaction(async (client) =>
      fn({
        async query<R>(sql: string, values?: any[]) {
          const result = await client.query<R>(sql, values)
          return { rows: result.rows, rowCount: result.affectedRows || result.rows.length }
        },
        async exec(sql) {
          await client.exec(sql)
        },
      }),
    )
  }
  const client = await db.pool.connect()
  let broken = false
  try {
    await client.query("BEGIN")
    const result = await fn(pgConnection(client))
    // PostgreSQL replies ROLLBACK to COMMIT if application code caught an
    // earlier SQL error without a savepoint. Never report that write as saved.
    const resultCode = await client.query("COMMIT")
    if (resultCode.command !== "COMMIT") throw new Error("The database transaction was rolled back.")
    return result
  } catch (error) {
    try {
      await client.query("ROLLBACK")
    } catch {
      broken = true
    }
    throw error
  } finally {
    client.release(broken)
  }
}

export function poolSize(raw = process.env.DB_POOL_MAX || "10") {
  if (!/^(?:[1-9][0-9]?|100)$/.test(raw)) throw new Error("DB_POOL_MAX must be an integer between 1 and 100.")
  return Number(raw)
}

async function openDb(upgrade = false): Promise<Database> {
  let db: Database
  if (isDemo()) {
    const { PGlite } = await import("@electric-sql/pglite")
    db = { kind: "embedded", db: await PGlite.create(process.env.PGLITE_DIR || "memory://") }
  } else {
    if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before starting the production server")
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: upgrade ? 1 : poolSize(),
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      maxLifetimeSeconds: 1800,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      statement_timeout: upgrade ? 300000 : 30000,
      lock_timeout: upgrade ? 60000 : 5000,
      idle_in_transaction_session_timeout: 60000,
      options: "-c timezone=UTC -c search_path=public",
    })
    pool.on("error", (err) => console.error("Idle Postgres connection error", err.name))
    db = { kind: "pg", pool }
  }

  try {
    const embedded = db.kind === "embedded"
    await transaction(db, (tx) => ensureSchema(tx, upgrade || embedded, embedded))
    return db
  } catch (error) {
    if (db.kind === "pg") await db.pool.end()
    else await db.db.close()
    throw error
  }
}

/** Only for the auth adapter. App queries use the scoped transactions below. */
export function authDatabase(): Promise<Database> {
  if (runtime.darklabsClosing) return runtime.darklabsClosing.then(() => authDatabase())
  runtime.darklabsDb ??= openDb().catch((error) => {
    delete runtime.darklabsDb
    throw error
  })
  return runtime.darklabsDb
}

export async function initDb() {
  await authDatabase()
}

/** Dedicated setup command only. Web and worker startup never run PostgreSQL DDL. */
export async function migrateDb() {
  if (runtime.darklabsDb || runtime.darklabsClosing) throw new Error("Run migrations in a separate process.")
  runtime.darklabsDb = openDb(true)
  try {
    await runtime.darklabsDb
  } catch (error) {
    delete runtime.darklabsDb
    throw error
  }
}

/** Trusted setup, invite acceptance and platform services only. Bypasses RLS. */
export async function withAdmin<T>(fn: Work<T>) {
  return transaction(await authDatabase(), fn)
}

/** userId must come from the server-verified Better Auth session. */
export async function withUser<T>(userId: string, fn: Work<T>, options?: { snapshot?: boolean }) {
  if (!userId) throw new Error("Missing user scope")
  return transaction(await authDatabase(), async (tx) => {
    if (options?.snapshot) await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    await tx.query("SET LOCAL ROLE darklabs_member")
    await tx.query("SELECT set_config('darklabs.user_id',$1,true)", [userId])
    return fn(tx)
  })
}

/** Limit all further statements in this transaction to one verified store.
 * The role persists until commit. Only call after staff or job authorization.
 */
export async function restrictToStore(tx: Tx, agencyId: string, clientId: string, storeId: string) {
  if (!agencyId || !clientId || !storeId) throw new Error("Missing worker scope")
  await tx.query("SET LOCAL ROLE darklabs_worker")
  await tx.query(
    "SELECT set_config('darklabs.agency_id',$1,true), set_config('darklabs.client_id',$2,true), set_config('darklabs.store_id',$3,true)",
    [agencyId, clientId, storeId],
  )
}

/** One queue payload can only touch rows in its exact store. */
export async function withStore<T>(agencyId: string, clientId: string, storeId: string, fn: Work<T>) {
  if (!agencyId || !clientId || !storeId) throw new Error("Missing worker scope")
  return transaction(await authDatabase(), async (tx) => {
    await restrictToStore(tx, agencyId, clientId, storeId)
    return fn(tx)
  })
}

export async function closeDb() {
  if (runtime.darklabsClosing) return runtime.darklabsClosing
  const active = runtime.darklabsDb
  if (!active) return
  delete runtime.darklabsAuth
  delete runtime.darkLabsSeed
  delete runtime.darklabsDb
  runtime.darklabsClosing = active
    .then(async (db) => {
      if (db.kind === "pg") await db.pool.end()
      else await db.db.close()
    })
    .finally(() => {
      delete runtime.darklabsClosing
    })
  return runtime.darklabsClosing
}
