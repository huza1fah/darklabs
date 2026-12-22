import type { Tx } from "../db"
import { type Store, scope } from "./protocol"
import type { normaliseOrder, normaliseListing, normaliseFinance } from "./normalise"

type ImportedOrder = ReturnType<typeof normaliseOrder>
type OrderLine = Omit<ImportedOrder["items"][number], "promoted"> & { promoted?: boolean | null }
type Order = Omit<ImportedOrder, "items" | "ship_by"> & { ship_by?: string | null; items: OrderLine[] }
type Listing = ReturnType<typeof normaliseListing>
type Transaction = ReturnType<typeof normaliseFinance>

/** Persist each page and its line items atomically. An unchanged replay is a no-op. */
export async function saveOrders(tx: Tx, store: Store, orders: Order[]) {
  if (!orders.length) return
  const changed = await tx.query<{ id: string; order_ref: string }>(
    `
    INSERT INTO orders
      (agency_id,client_id,store_id,order_ref,ordered_at,total,status,refund,needs_attention,import_hash,ship_by)
    SELECT $1,$2,$3,order_ref,ordered_at,total,status,refund,needs_attention,import_hash,ship_by
    FROM jsonb_to_recordset($4::jsonb) AS incoming(
      order_ref text,ordered_at timestamptz,total int,status text,refund int,needs_attention bool,import_hash text,ship_by timestamptz)
    ON CONFLICT (store_id,order_ref) DO UPDATE SET
      ordered_at=excluded.ordered_at,total=excluded.total,status=excluded.status,refund=excluded.refund,
      needs_attention=excluded.needs_attention,import_hash=excluded.import_hash,ship_by=excluded.ship_by,
      fee=null,cost=null,reconciled_at=null
    WHERE orders.import_hash IS DISTINCT FROM excluded.import_hash
    RETURNING id,order_ref`,
    [...scope(store), JSON.stringify(orders)],
  )
  if (!changed.rows.length) return
  const ids = new Map(changed.rows.map((row) => [row.order_ref, row.id]))
  const items = orders.flatMap((row) =>
    ids.has(row.order_ref) ? row.items.map((item) => ({ ...item, order_id: ids.get(row.order_ref) })) : [],
  )
  await tx.query("DELETE FROM order_items WHERE store_id=$1 AND order_id=ANY($2::text[])", [
    store.store_id,
    Array.from(ids.values()),
  ])
  await tx.query(
    `
    INSERT INTO order_items (agency_id,client_id,store_id,order_id,sku,title,quantity,amount,promoted)
    SELECT $1,$2,$3,order_id,sku,title,quantity,amount,promoted
    FROM jsonb_to_recordset($4::jsonb) AS incoming(order_id text,sku text,title text,quantity int,amount int,promoted boolean)`,
    [...scope(store), JSON.stringify(items)],
  )
}

export async function saveFinance(tx: Tx, store: Store, entries: Transaction[]) {
  if (!entries.length) return
  await tx.query(
    `
    WITH incoming AS (
      SELECT * FROM jsonb_to_recordset($4::jsonb) AS records(
        transaction_id text,order_ref text,kind text,amount int,fee int,occurred_at timestamptz)
    ), moved AS (
      SELECT prior.order_ref FROM finance_transactions prior JOIN incoming i
        ON prior.transaction_id=i.transaction_id AND prior.kind=i.kind
      WHERE prior.store_id=$3 AND prior.order_ref IS DISTINCT FROM i.order_ref
    ), touched AS (
      INSERT INTO finance_transactions
        (agency_id,client_id,store_id,transaction_id,order_ref,kind,amount,fee,occurred_at)
      SELECT $1,$2,$3,transaction_id,order_ref,kind,amount,fee,occurred_at
      FROM incoming
      ON CONFLICT (store_id,transaction_id,kind) DO UPDATE SET
        amount=excluded.amount, fee=excluded.fee, occurred_at=excluded.occurred_at,
        order_ref=excluded.order_ref
      WHERE (finance_transactions.amount,finance_transactions.fee,finance_transactions.order_ref,finance_transactions.occurred_at)
        IS DISTINCT FROM (excluded.amount,excluded.fee,excluded.order_ref,excluded.occurred_at)
      RETURNING order_ref
    )
    UPDATE orders SET fee=null,reconciled_at=null WHERE store_id=$3 AND order_ref IN (
      SELECT order_ref FROM touched UNION ALL SELECT order_ref FROM moved
    )`,
    [...scope(store), JSON.stringify(entries)],
  )
}

/** Only remove stale stock once every page of the new snapshot has arrived. */
export async function saveListings(tx: Tx, store: Store, listings: Listing[]) {
  await tx.query(
    `
    DELETE FROM listings WHERE store_id=$1 AND NOT (sku=ANY($2::text[]))`,
    [store.store_id, listings.map((row) => row.sku)],
  )
  if (listings.length)
    await tx.query(
      `
    INSERT INTO listings (agency_id,client_id,store_id,sku,title,stock,description,aspects,condition)
    SELECT $1,$2,$3,sku,title,stock,description,aspects,condition FROM jsonb_to_recordset($4::jsonb) AS incoming(sku text,title text,stock int,description text,aspects jsonb,condition text)
    ON CONFLICT (store_id,sku) DO UPDATE SET title=excluded.title,stock=excluded.stock,description=excluded.description,aspects=excluded.aspects,condition=excluded.condition`,
      [...scope(store), JSON.stringify(listings)],
    )
}

/**
 * Reconcile only with matching gross sales, matching refunds, explicit fee
 * evidence, and actual costs on every line. Flag unfamiliar postings for review
 * by withholding reconciliation. No assumptions about estimated or missing fees.
 */
export async function reconcile(tx: Tx, store: Store, sku?: string | string[], titles?: string[]) {
  await tx.query(
    `
    WITH ledger AS (
      SELECT order_ref,
        sum(amount) FILTER (WHERE kind='SALE') AS sold,
        coalesce(-sum(amount) FILTER (WHERE kind='REFUND'),0) AS refunded,
        bool_and(kind IN ('SALE','REFUND') AND fee IS NOT NULL) AS complete,
        sum(fee) AS fees
      FROM finance_transactions WHERE store_id=$1 AND order_ref IS NOT NULL GROUP BY order_ref
    ), costs_by_order AS (
      SELECT i.order_id,
        CASE WHEN bool_and(coalesce(c.unit_cost,t.unit_cost) IS NOT NULL)
             THEN sum(i.quantity::bigint*coalesce(c.unit_cost,t.unit_cost)) END AS cost
      FROM order_items i LEFT JOIN costs c ON c.store_id=i.store_id AND i.sku=c.sku
      LEFT JOIN title_costs t ON i.sku IS NULL AND t.store_id=i.store_id AND t.title=i.title
      WHERE i.store_id=$1 GROUP BY i.order_id
    ), verified AS (
      SELECT o.id,c.cost,
        CASE WHEN l.complete AND l.sold=o.total AND l.refunded=o.refund
          AND o.status <> 'disputed'
          THEN l.fees END AS fee
      FROM orders o LEFT JOIN ledger l ON l.order_ref=o.order_ref
        LEFT JOIN costs_by_order c ON c.order_id=o.id
      WHERE o.store_id=$1 AND o.status NOT IN ('cancelled','unpaid')
        AND (($2::text[] IS NULL AND $3::text[] IS NULL) OR EXISTS (
          SELECT 1 FROM order_items related
          WHERE related.store_id=o.store_id AND related.order_id=o.id AND
            (related.sku=ANY($2::text[]) OR (related.sku IS NULL AND related.title=ANY($3::text[])))
        ))
    )
    UPDATE orders o SET cost=v.cost,fee=v.fee,
      reconciled_at=CASE WHEN v.cost IS NOT NULL AND v.fee IS NOT NULL THEN now() ELSE null END
    FROM verified v WHERE o.id=v.id AND o.store_id=$1
      AND ((o.cost,o.fee) IS DISTINCT FROM (v.cost,v.fee)
        OR (o.reconciled_at IS NOT NULL) <> (v.cost IS NOT NULL AND v.fee IS NOT NULL))`,
    [store.store_id, typeof sku === "string" ? [sku] : (sku ?? null), titles ?? null],
  )
}
