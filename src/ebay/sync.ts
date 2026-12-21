import { z } from "zod"
import { withAdmin, withStore, type Tx } from "../db"
import { reconcile, saveFinance, saveListings, saveOrders } from "./data"
import { normaliseOrder, normaliseFinance, normaliseListing } from "./normalise"
import {
  config,
  grant,
  EbayError,
  hash,
  open,
  read,
  scope,
  seal,
  restrictGrant,
  type Store,
  type Tokens,
} from "./protocol"
import { isManaged, loadManaged } from "./managed"
import { saveAdvertisingFees } from "../reporting/advertising-finance"
import { fetchHealth, saveHealth } from "./health-sync"

const channels = ["orders", "listings", "finance", "reconcile", "health"] as const
type Channel = (typeof channels)[number]
export type Job = Store & { kind: Channel; revision: string }

const minute = 60_000
const day = 1440 * minute
const maxWindow = 89 * day
const cadence = {
  orders: 5 * minute,
  listings: 45 * minute,
  finance: 60 * minute,
  reconcile: day,
  health: 180 * minute,
}

/** Only scope identifiers are sent to pg-boss. No grant material or customer data. */
export async function dueJobs(now = Date.now()): Promise<Job[]> {
  // The app can enable signing without restarting the production worker.
  if (isManaged() && !config().finance) await loadManaged()
  const { env, finance } = config()
  return withAdmin(async (tx) => {
    const { rows } = await tx.query<
      Job & { started_at: Date | null; retry_at: Date | null; status: string | null }
    >(
      `
      SELECT s.agency_id,s.client_id,s.id AS store_id,c.updated_at::text AS revision,
             k.kind,h.started_at,h.retry_at,h.status
      FROM stores s JOIN connections c ON c.store_id=s.id
      CROSS JOIN unnest($1::text[]) AS k(kind)
      LEFT JOIN LATERAL (
        SELECT started_at,retry_at,status FROM sync_history
        WHERE store_id=s.id AND kind=k.kind AND started_at>=c.updated_at
          AND (payload_version>=2 OR status<>'success' OR k.kind='reconcile')
        ORDER BY started_at DESC LIMIT 1
      ) h ON true
      WHERE s.status IN ('importing','connected') AND split_part(s.seller_id,':',1)=$2`,
      [channels.filter((k) => k !== "finance" || finance), env],
    )
    return rows
      .filter((row) => {
        if (row.kind === "finance" && row.status === "consent_required") return false
        if (row.kind === "reconcile") {
          // First sweep after 02:00 UTC, with a catch-up on worker restart.
          const midnight = Math.floor(now / day) * day
          if (!row.started_at) return now - midnight >= 120 * minute
          if (row.status === "success")
            return row.started_at.getTime() < midnight + 120 * minute && now >= midnight + 120 * minute
        }
        if (!row.started_at) return true
        if (row.status === "running") return row.started_at.getTime() + 30 * minute < now
        if (row.retry_at) return row.retry_at.getTime() <= now
        return row.started_at.getTime() + cadence[row.kind] <= now
      })
      .map(({ agency_id, client_id, store_id, kind, revision }) => ({
        agency_id,
        client_id,
        store_id,
        kind,
        revision,
      }))
  })
}

class Superseded extends Error {}
type Lease = Job & { runId: string }

// Only a refused refresh grant proves that consent has expired. A rejected
// access token can be stale if a parallel feed has just renewed the grant.
class RefreshRejected extends EbayError {
  constructor(readonly envelope: string) {
    super("eBay authorisation expired. Please reconnect this store.", 401)
  }
}

async function scoped<T>(job: Job | Lease, fn: (tx: Tx, encrypted: string) => Promise<T>) {
  return withStore(...scope(job), async (tx) => {
    // Stop stale jobs after removal, revocation or a new grant. RLS also scopes
    // all reads and writes, even if a job contains mismatched ancestry.
    const { rows } = await tx.query<{ tokens: string }>(
      `
      SELECT c.tokens FROM stores s JOIN connections c ON c.store_id=s.id
      WHERE s.id=$1 AND s.status IN ('importing','connected') AND c.updated_at=$2::timestamptz
      FOR UPDATE OF s,c`,
      [job.store_id, job.revision],
    )
    if (!rows.length) throw new Superseded()
    if ("runId" in job) {
      const active = await tx.query(
        `
        SELECT 1 FROM sync_history WHERE id=$1 AND store_id=$2 AND kind=$3 AND status='running'
        AND started_at > clock_timestamp() - interval '30 minutes' FOR UPDATE`,
        [job.runId, job.store_id, job.kind],
      )
      if (!active.rowCount) throw new Superseded()
    }
    return fn(tx, rows[0].tokens)
  })
}

async function credentials(job: Lease, signal?: AbortSignal, failedAccess?: string) {
  return scoped(job, async (tx, encrypted) => {
    signal?.throwIfAborted()
    const tokens = open(job, encrypted)
    if (tokens.expires > Date.now() + 2 * minute && tokens.access !== failedAccess) return tokens
    // This short row lock also serialises refresh token rotation across queues.
    const result = await grant({ grant_type: "refresh_token", refresh_token: tokens.refresh }, signal).catch(
      (error) => {
        if (error instanceof EbayError && error.status === 401) throw new RefreshRejected(hash(encrypted))
        throw error
      },
    )
    const next: Tokens = {
      ...tokens,
      access: result.access_token,
      refresh: result.refresh_token ?? tokens.refresh,
      expires: Date.now() + 1000 * result.expires_in,
    }
    restrictGrant(next, result.scope)
    if (next.publishing !== tokens.publishing || next.analytics !== tokens.analytics)
      await tx.query("update stores set can_publish=$2,can_analyse=$3 where id=$1", [
        job.store_id,
        !!next.publishing,
        !!next.analytics,
      ])
    // updated_at is the consent revision. Routine refreshes preserve it.
    await tx.query("UPDATE connections SET tokens=$2 WHERE store_id=$1", [job.store_id, seal(job, next)])
    return next
  })
}

const pageSchema = z.object({
  total: z.number().int().nonnegative(),
  next: z.string().optional(),
  orders: z.array(z.unknown()).optional(),
  transactions: z.array(z.unknown()).optional(),
  inventoryItems: z.array(z.unknown()).optional(),
})

async function importPages(job: Lease, since: Date | null, until: Date, signal?: AbortSignal) {
  const { api, apiz, finance } = config()
  const { kind } = job
  const signed = kind === "finance"
  let tokens = await credentials(job, signal)
  if (signed && (!finance || !tokens.finance)) {
    throw new Superseded()
  }
  const url =
    kind === "orders"
      ? new URL("/sell/fulfillment/v1/order", api)
      : signed
        ? new URL("/sell/finances/v1/transaction", apiz)
        : new URL("/sell/inventory/v1/inventory_item", api)
  const field = signed ? "transactionDate" : since ? "lastmodifieddate" : "creationdate"
  // Overlap cursors to handle indexing delays and later refund/status changes.
  const end = until.getTime()
  const start = since ? since.getTime() - (signed ? 2 * day : 15 * minute) : end - maxWindow
  const stock = new Map<string, ReturnType<typeof normaliseListing>>()
  for (let low = start; low < end; low += maxWindow) {
    const high = Math.min(end, low + maxWindow)
    if (kind !== "listings") {
      url.searchParams.set(
        "filter",
        field + ":[" + new Date(low).toISOString() + ".." + new Date(high).toISOString() + "]",
      )
    }
    let offset = 0
    let count = 0
    let expected: number | undefined
    const seen = new Set<string>()
    for (;;) {
      signal?.throwIfAborted()
      url.searchParams.set("limit", "100")
      url.searchParams.set("offset", String(offset))
      let data
      try {
        data = await read(url, tokens.access, signed, signal)
      } catch (error) {
        if (!(error instanceof EbayError && error.status === 401)) throw error
        tokens = await credentials(job, signal, tokens.access)
        data = await read(url, tokens.access, signed, signal)
      }
      const page = pageSchema.parse(data)
      const rows = (signed ? page.transactions : kind === "orders" ? page.orders : page.inventoryItems) ?? []
      expected ??= page.total
      count += rows.length
      if (
        page.total !== expected ||
        count > expected ||
        (page.next && count >= expected) ||
        (!rows.length && count < expected)
      )
        throw new EbayError("The eBay result set changed during import. Retrying.", 502)
      if (expected > 100_000) throw new EbayError("Import is too large. Reduce the eBay history window.", 422)
      function track(key: string) {
        if (seen.has(key)) throw new EbayError("eBay returned duplicate results during pagination.", 502)
        seen.add(key)
      }
      signal?.throwIfAborted()
      if (kind === "listings") {
        for (const row of rows) {
          const item = normaliseListing(row)
          track(item.sku)
          stock.set(item.sku, item)
        }
      } else if (signed) {
        const transactions = rows.map(normaliseFinance)
        for (const row of transactions) track(JSON.stringify([row.transaction_id, row.kind]))
        await scoped(job, async (tx) => {
          await saveFinance(tx, job, transactions)
          await saveAdvertisingFees(tx, job, rows)
        })
      } else {
        const orders = rows.map(normaliseOrder)
        for (const row of orders) track(row.order_ref)
        await scoped(job, async (tx) => {
          await saveOrders(tx, job, orders)
          const fraction = Math.min(1, count / Math.max(page.total, 1))
          const progress = Math.floor((99 * (low - start + fraction * (high - low))) / (end - start))
          await tx.query("UPDATE stores SET progress=$2 WHERE id=$1 AND status='importing'", [
            job.store_id,
            progress,
          ])
        })
      }
      if (!page.next && count >= page.total) break
      // Offsets count records, including Inventory. Never follow an upstream
      // pagination URL with a seller token.
      offset += rows.length
    }
    if (kind === "listings") {
      return Array.from(stock.values())
    }
  }
}

export async function runJob(job: Job, signal?: AbortSignal) {
  if (!channels.includes(job.kind)) throw new Error("Unknown eBay job.")
  signal?.throwIfAborted()
  if (job.kind === "finance" && !config().finance) return
  let runId: string | undefined
  try {
    const run = await scoped(job, async (tx, encrypted) => {
      await tx.query(
        `
        UPDATE sync_history SET status='failed',finished_at=now(),error='Interrupted import.'
        WHERE store_id=$1 AND kind=$2 AND status='running' AND started_at <= clock_timestamp()-interval '30 minutes'`,
        [job.store_id, job.kind],
      )
      const active = await tx.query(
        "SELECT 1 FROM sync_history WHERE store_id=$1 AND kind=$2 AND status='running' LIMIT 1",
        [job.store_id, job.kind],
      )
      if (active.rowCount) throw new Superseded()
      // An older queued message may start after the previous run requested a pause.
      const latest = await tx.query<{ deferred: boolean; status: string }>(
        `
        SELECT retry_at > clock_timestamp() AS deferred,status FROM sync_history
        WHERE store_id=$1 AND kind=$2 AND started_at >= $3::timestamptz
        ORDER BY started_at DESC LIMIT 1`,
        [job.store_id, job.kind, job.revision],
      )
      if (job.kind === "finance") {
        if (latest.rows[0]?.status === "consent_required") throw new Superseded()
        if (!open(job, encrypted).finance) {
          // A refresh cannot add scope. One marker per consent revision leaves
          // the successful finance cursor and the other feeds untouched.
          await tx.query(
            `insert into sync_history (agency_id,client_id,store_id,kind,status,finished_at,error)
             values ($1,$2,$3,'finance','consent_required',now(),'Reconnect eBay to grant finance access.')`,
            [...scope(job)],
          )
          return null
        }
      }
      if (latest.rows[0]?.deferred) throw new Superseded()
      const cursor = await tx.query<{ started_at: Date }>(
        `
        SELECT started_at FROM sync_history WHERE store_id=$1 AND kind=$2 AND status='success' AND payload_version>=2
        ORDER BY started_at DESC LIMIT 1`,
        [job.store_id, job.kind],
      )
      const { rows } = await tx.query<{ id: string; started_at: Date }>(
        `
        INSERT INTO sync_history (agency_id,client_id,store_id,kind,status,payload_version) VALUES ($1,$2,$3,$4,'running',2)
        RETURNING id,started_at`,
        [...scope(job), job.kind],
      )
      return { ...rows[0], since: cursor.rows[0]?.started_at ?? null }
    })
    if (!run) return
    runId = run.id
    const lease = { ...job, runId }
    const stock =
      job.kind !== "reconcile" && job.kind !== "health"
        ? await importPages(lease, run.since, run.started_at, signal)
        : undefined
    let health: Awaited<ReturnType<typeof fetchHealth>> | undefined
    if (job.kind === "health") {
      const granted = await scoped(lease, async (_tx, encrypted) => open(job, encrypted).analytics === true)
      const auth = granted ? await credentials(lease, signal) : undefined
      health = await fetchHealth(job, auth?.analytics ? auth.access : undefined, signal)
    }
    signal?.throwIfAborted()
    await scoped(lease, async (tx) => {
      signal?.throwIfAborted()
      if (stock) await saveListings(tx, job, stock)
      if (health) await saveHealth(tx, job, health)
      // The first finance and order jobs run independently. Close the books
      // when the second feed arrives, regardless of which one completed first.
      if (job.kind === "reconcile" || job.kind === "finance" || (job.kind === "orders" && !run.since)) {
        await reconcile(tx, job)
      }
      if (job.kind === "orders")
        await tx.query(
          `
        UPDATE stores SET progress=100,status='connected',last_synced_at=$2 WHERE id=$1`,
          [job.store_id, run.started_at],
        )
      await tx.query("UPDATE sync_history SET status='success',finished_at=now() WHERE id=$1", [run.id])
    })
  } catch (error) {
    if (error instanceof Superseded) return
    if (!runId) throw new Error("Unable to start the scoped eBay import.")
    const reason = signal?.aborted
      ? new EbayError("Import interrupted by worker shutdown or timeout.", 503, new Date(Date.now() + minute))
      : error instanceof EbayError
        ? error
        : new EbayError("Import failed. Check the worker configuration.", 500)
    const retry =
      reason.retryAt || new Date(Date.now() + ([403, 422].includes(reason.status) ? 60 : 5) * minute)
    try {
      await scoped({ ...job, runId }, async (tx, encrypted) => {
        await tx.query(
          `
          UPDATE sync_history SET status='failed',finished_at=now(),error=$2,retry_at=$3 WHERE id=$1`,
          [runId, reason.message, retry],
        )
        if (reason instanceof RefreshRejected && reason.envelope === hash(encrypted)) {
          await tx.query("UPDATE stores SET status='reconnect' WHERE id=$1", [job.store_id])
          await tx.query(
            `UPDATE sync_history SET status='failed',finished_at=now(),error='Connection revoked.'
            WHERE store_id=$1 AND status='running'`,
            [job.store_id],
          )
        }
      })
    } catch (failure) {
      if (!(failure instanceof Superseded)) throw new Error("Unable to persist the eBay retry.")
    }
    // The scheduler respects the committed retry_at, including eBay Retry-After.
    // pg-boss retries infrastructure failures when no retry could be recorded.
    console.warn("eBay sync deferred", job.kind, runId, reason.status)
  }
}
