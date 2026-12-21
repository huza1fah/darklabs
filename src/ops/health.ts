import { isDemo, withAdmin } from "../db"
import { isManaged, loadManaged } from "../ebay/managed"

export async function probe(kind: "ready" | "worker") {
  try {
    if (kind === "worker" && isManaged()) await loadManaged()
    if (kind === "worker" && (isDemo() || !process.env.EBAY_ENV)) return false
    return await withAdmin(async (tx) => {
      await tx.query("SET LOCAL statement_timeout = '3s'")
      if (kind === "worker") {
        const result = await tx.query(
          "SELECT 1 FROM worker_heartbeat WHERE environment=$1 AND last_seen BETWEEN now()-interval '3 minutes' AND now()+interval '5 seconds'",
          [process.env.EBAY_ENV],
        )
        return result.rowCount === 1
      }
      // Database startup verifies the migration history. Also check the primary is writable.
      const result = await tx.query(
        "SELECT 1 FROM darklabs_migrations WHERE NOT pg_is_in_recovery() AND current_setting('transaction_read_only')='off' LIMIT 1",
      )
      return result.rowCount === 1
    })
  } catch {
    return false
  }
}
