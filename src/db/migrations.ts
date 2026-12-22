import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import type { Tx } from "./index"

// Immutable release manifest. Hash UTF-8 with LF line endings on every platform.
const manifest = [
  ["001_schema.sql", "7379f4a370119b12e4bf2d3cd9a96b60260f1b8c5a421ad6e765659fe12654b8"],
  ["002_isolation.sql", "3d7af796e78fbcbe5a1df3ce7a65b8bc64be9d989ad84e26ab0e716998ef3ad5"],
  ["003_operations.sql", "bea2bbd1074e640dcc06c0cc9a5ef3ecf2abfbc933ea26dfc27578a2705a4cf0"],
  ["004_profit.sql", "a3c3a87b78f798e8c68380a1638882a75280072a28b03684e04f1a296ddcd088"],
  ["005_report_automation.sql", "7c807c72c5a1548f597b2a8f19a51f91ea96f72c29f6cd56041b0fabca991fc3"],
  ["006_actions.sql", "ff05072dbd9c8c8939298ee6ab1be19972212b2f6fe2718dfc9e5cc98e10c018"],
  ["007_title_costs.sql", "69ab5b10a6ee2616c8a44acc5d7c902a1ad4da7d7e11382cd6aef1f07c8208e2"],
  ["008_advertising.sql", "35242b0734253907f3261f0a51f0819b1557dd34688fdaa4bf19508de24fcd63"],
  ["009_account_health.sql", "0a74e927c0542e80a08134cd4a16eaa28403621ff38da8165d1b33b8f6312c66"],
  ["010_listing_optimisation.sql", "cb6e305daeb1c6f2a29c4ce1e2b112aefac9b64e9326c4dd12ed0cc52d65619c"],
  ["011_automations.sql", "1a78d2923c20f39b8389fa0ce6f124b014bcaea4be34ad44439472424876b9cb"],
] as const

export type Connection = Tx & { exec(sql: string): Promise<void> }
type Version = { name: string; checksum: string | null }

export function validateHistory(applied: Version[], upgrade: boolean) {
  for (const [index, entry] of applied.entries()) {
    const expected = manifest[index]
    if (!expected || expected[0] !== entry.name) {
      throw new Error("Database migrations are out of order or this release is older than the database.")
    }
    // Only the two original migrations predate checksums.
    if (upgrade && index < 2 && entry.checksum === null) continue
    if (entry.checksum !== expected[1]) throw new Error("Migration checksum mismatch for " + expected[0])
  }
  if (!upgrade && applied.length < manifest.length) throw new Error("Run npm run db:setup -- --migrate-only.")
}

/** Must run inside the transaction that applies the migrations. */
export async function ensureSchema(tx: Connection, upgrade: boolean, embedded: boolean) {
  if (!embedded) {
    await tx.query(
      upgrade
        ? "SELECT pg_advisory_xact_lock(180050132, 1)"
        : "SELECT pg_advisory_xact_lock_shared(180050132, 1)",
    )
  }
  if (upgrade) {
    await tx.exec(`
      CREATE TABLE IF NOT EXISTS darklabs_migrations (
        name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE darklabs_migrations ADD COLUMN IF NOT EXISTS checksum text;
    `)
  }
  const applied = await tx
    .query<Version>("SELECT name,checksum FROM darklabs_migrations ORDER BY name")
    .catch((error) => {
      if (error.code === "42P01" || error.code === "42703") {
        throw new Error("Missing migration history. Run npm run db:setup -- --migrate-only.")
      }
      throw error
    })
  validateHistory(applied.rows, upgrade)
  if (upgrade) {
    for (const [index, [name, checksum]] of manifest.entries()) {
      const sql = await readFile(join(process.cwd(), "src/db/migrations", name), "utf8")
      if (createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex") !== checksum) {
        throw new Error("Migration file differs from the release manifest for " + name)
      }
      if (!applied.rows[index]) {
        await tx.exec(sql)
        await tx.query("INSERT INTO darklabs_migrations(name,checksum) VALUES ($1,$2)", [name, checksum])
      } else if (applied.rows[index].checksum === null) {
        await tx.query("UPDATE darklabs_migrations SET checksum=$2 WHERE name=$1", [name, checksum])
      }
    }
    await tx.exec("ALTER TABLE darklabs_migrations ALTER COLUMN checksum SET NOT NULL")
  }
  // Refuse to serve if a role or table changed independently of the migrations.
  for (const role of ["darklabs_member", "darklabs_worker"]) {
    await tx.query(
      role === "darklabs_member" ? "SET LOCAL ROLE darklabs_member" : "SET LOCAL ROLE darklabs_worker",
    )
    const check = await tx.query(`
      SELECT 1 FROM pg_roles
      WHERE rolname=current_user AND NOT (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
        AND NOT has_table_privilege('public.account','SELECT')
        AND NOT has_table_privilege('public.audit_log','INSERT')
        AND NOT EXISTS (
          SELECT FROM unnest(ARRAY['"user"','memberships','agencies','clients','stores',
            'connections','oauth_attempts','orders','order_items','finance_transactions','listings',
            'costs','sync_history','reports','notes','tasks','invitations','order_expenses',
            'report_schedules','report_deliveries','title_costs',
            'advertising_campaigns',
            'automation_rules','automation_events',
            'health_snapshots','health_events',
            'listing_drafts','listing_generation_limits']) rel
          WHERE NOT row_security_active(('public.' || rel)::regclass)
        )`)
    if (!check.rowCount) throw new Error("Unsafe database role or missing row security for " + role)
    await tx.query("SET LOCAL ROLE NONE")
  }
}
