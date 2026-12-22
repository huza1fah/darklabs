import type { Tx } from "../db"
import { percentageChange, period, shiftDate } from "./period"
import { billable, expenseJoin, orderProfit } from "./profit"
import type { Change, Dashboard, Product, Scope, Totals } from "./types"

type Client = { id: string; name: string }
type Store = Client & { clientId: string; lastSyncedAt: string | null }

export { billable }

/** Resolve permissions within withUser(), also when called outside an HTTP route.
 * A viewer receives published reports through the reports endpoint only.
 */
export async function resolveScope(tx: Tx, scope: Scope) {
  const window = period(scope.start, scope.end)
  const { rows } = await tx.query<{
    client_id: string
    client_name: string
    store_id: string | null
    store_name: string
    last_synced_at: Date | string | null
  }>(
    `select c.id client_id, c.name client_name, s.id store_id, s.name store_name, s.last_synced_at
       from clients c
       left join stores s on s.client_id=c.id and s.agency_id=c.agency_id
      where c.agency_id=$1
        and ($2::text is null or c.id=$2) and ($3::text is null or s.id=$3)
        and c.id in (select darklabs.clients('data'))
      order by c.name,c.id,s.name,s.id`,
    [scope.agencyId, scope.clientId ?? null, scope.storeId ?? null],
  )
  if (!rows.length && (scope.clientId != null || scope.storeId != null)) {
    throw new RangeError("Workspace unavailable.")
  }
  const clients = new Map<string, Client>()
  const stores: Store[] = []
  for (const row of rows) {
    clients.set(row.client_id, { id: row.client_id, name: row.client_name })
    if (row.store_id)
      stores.push({
        id: row.store_id,
        name: row.store_name,
        clientId: row.client_id,
        lastSyncedAt: row.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
      })
  }
  return {
    clients: [...clients.values()],
    stores,
    window,
    agencyId: scope.agencyId,
    storeIds: stores.map((s) => s.id),
  }
}

type Resolved = Awaited<ReturnType<typeof resolveScope>>

// Allocate order-wide amounts in proportion to item sales, or units when
// all items are free. Rounding successive cumulative shares makes each
// order balance to the penny, including a negative net after a full refund.
const allocate = (field: string) => `(round(${field}::numeric * cumulative / total_weight)
             - round(${field}::numeric * (cumulative-weight) / total_weight))`

const productQuery = `with lines as (
       select i.client_id,i.store_id,i.order_id,i.sku,max(i.title) title,
              sum(i.amount) sales,sum(i.quantity) units,
              o.total, o.cost, ${orderProfit} as order_profit,
              e.id is not null expense_recorded,
              tc.unit_cost as title_cost,
              sum(i.quantity)::numeric*coalesce(c.unit_cost,tc.unit_cost) as item_cost
         from orders o join order_items i on i.order_id=o.id and i.store_id=o.store_id
         ${expenseJoin}
         left join costs c on c.store_id=i.store_id and c.sku=i.sku
         left join title_costs tc on i.sku is null and tc.store_id=i.store_id and tc.title=i.title
        where o.agency_id=$1 and o.store_id=any($2::text[]) and ${billable}
          and o.ordered_at >= $3::timestamptz and o.ordered_at < $4::timestamptz
        group by i.client_id,i.store_id,i.order_id,i.sku,case when i.sku is null then i.title end,
                 o.id,e.id,c.unit_cost,tc.unit_cost
     ), weighted as (
       select lines.*,
              case when sum(greatest(sales,0)) over w > 0 then greatest(sales,0) else units end weight,
              case when count(*) over w = 1 then cost
                   when bool_and(item_cost is not null) over w and sum(item_cost) over w = cost
                   then item_cost end matched_cost
         from lines window w as (partition by order_id)
     ), shares as (
       select weighted.*, order_profit + cost as proceeds,
              sum(weight) over (partition by order_id) total_weight,
              sum(weight) over (partition by order_id order by sku,title rows unbounded preceding) cumulative
         from weighted
     ), sold as (
       select client_id,store_id,sku,max(title) title,max(title_cost) title_cost,
              sum(sales)::float8 sales,sum(units)::float8 units,count(*)::int orders,
              sum(${allocate("total")})::float8 allocated_sales,
              count(*) filter (where expense_recorded)::int expenses_recorded,
              case when bool_and(order_profit is not null and matched_cost is not null)
                   then sum(${allocate("proceeds")} - matched_cost)::float8 end profit
         from shares
        group by client_id,store_id,sku,case when sku is null then title end
     ), inventory as (
       select client_id,store_id,sku,title,stock,price from listings
        where agency_id=$1 and store_id=any($2::text[])
     )
     select client_id "clientId", store_id "storeId",coalesce(sku,'') sku,
            coalesce(l.title,s.title) title,l.stock,l.price, coalesce(c.unit_cost,s.title_cost) "unitCost",
            coalesce(s.sales,0) sales,coalesce(s.units,0) units,coalesce(s.orders,0) orders,
            coalesce(s.allocated_sales,0) "allocatedSales",s.profit,
            coalesce(s.expenses_recorded,0) "expensesRecorded"
       from sold s full join inventory l using (client_id,store_id,sku)
       left join (
         select client_id,store_id,sku,unit_cost from costs
          where agency_id=$1 and store_id=any($2::text[])
       ) c using (client_id,store_id,sku)
      order by sales desc,units desc,title,sku,"storeId"`

function productParams({ agencyId, storeIds, window }: Resolved) {
  return [agencyId, storeIds, window.start + "T00:00:00Z", window.endExclusive + "T00:00:00Z"]
}

async function products(tx: Tx, resolved: Resolved, mode: "all" | "top" | "none") {
  if (!resolved.storeIds.length || mode === "none") return []
  return (await tx.query<Product>(productQuery + (mode === "top" ? " limit 1" : ""), productParams(resolved)))
    .rows
}

/** Product aggregation runs once on the database. Only one cursor page is buffered at a time. */
export async function* productPages(tx: Tx, resolved: Resolved) {
  if (!resolved.storeIds.length) return
  await tx.query("declare darklabs_products no scroll cursor for " + productQuery, productParams(resolved))
  try {
    for (;;) {
      const { rows } = await tx.query<Product>("fetch forward 500 from darklabs_products")
      if (rows.length) yield rows
      if (rows.length < 500) break
    }
  } finally {
    await tx.query("close darklabs_products")
  }
}

type Bucket = {
  store_id: string
  day: string
  orders: number
  attention: number
  sales: number
  refunds: number
  fees: number
  costs: number
  shipping: number
  packaging: number
  advertising: number
  expenses_recorded: number
  with_fees: number
  costed: number
  reconciled: number
}

// Refunds stay with the original order. A late refund therefore revises the
// affected sales period, including prior-period comparisons.
async function loadBuckets(tx: Tx, { storeIds, agencyId, window }: Resolved) {
  if (!storeIds.length) return []
  return (
    await tx.query<Bucket>(
      `select o.store_id, to_char(o.ordered_at at time zone 'UTC','YYYY-MM-DD') as day,
            count(*) filter(where ${billable})::int orders,count(*) filter(where o.needs_attention)::int attention,
            coalesce(sum(o.total) filter(where ${billable}),0)::float8 sales,
            coalesce(sum(o.refund) filter(where ${billable}),0)::float8 refunds,
            coalesce(sum(o.fee) filter(where ${billable}),0)::float8 fees,
            coalesce(sum(o.cost) filter(where ${billable}),0)::float8 costs,
            coalesce(sum(e.shipping) filter(where ${billable}),0)::float8 shipping,
            coalesce(sum(e.packaging) filter(where ${billable}),0)::float8 packaging,
            coalesce(sum(e.advertising) filter(where ${billable}),0)::float8 advertising,
            count(e.id) filter(where ${billable})::int expenses_recorded,
            count(o.fee) filter(where ${billable})::int with_fees,
            count(o.cost) filter(where ${billable})::int costed,
            count(*) filter(where ${billable} and o.reconciled_at is not null
              and o.cost is not null and o.fee is not null)::int reconciled
       from orders o
       ${expenseJoin}
      where o.agency_id=$1 and o.store_id=any($2::text[]) and (${billable} or o.needs_attention)
        and o.ordered_at >= $3::timestamptz and o.ordered_at < $4::timestamptz
      group by o.store_id,day`,
      [agencyId, storeIds, window.previousStart + "T00:00:00Z", window.endExclusive + "T00:00:00Z"],
    )
  ).rows
}

function difference(current: Totals, previous: Totals): Change {
  return {
    sales: percentageChange(current.sales, previous.sales),
    orders: percentageChange(current.orders, previous.orders),
    profit: percentageChange(current.profit, previous.profit),
    refunds: percentageChange(current.refunds, previous.refunds),
    fees: percentageChange(current.fees, previous.fees),
    costs: percentageChange(current.costs, previous.costs),
    aov: percentageChange(current.aov, previous.aov),
  }
}

// A missing fee, cost or reconciliation invalidates profit for the entire
// corresponding segment. Zero and absent values are never interchangeable.
function summarize(rows: Bucket[], stores: Store[]): Totals {
  let orders = 0,
    attention = 0,
    sales = 0,
    refunds = 0,
    fees = 0,
    costs = 0,
    shipping = 0,
    packaging = 0,
    advertising = 0,
    expensesRecorded = 0
  let withFees = 0,
    costed = 0,
    reconciled = 0
  for (const b of rows) {
    orders += b.orders
    attention += b.attention
    sales += b.sales
    refunds += b.refunds
    fees += b.fees
    costs += b.costs
    shipping += b.shipping
    packaging += b.packaging
    advertising += b.advertising
    expensesRecorded += b.expenses_recorded
    withFees += b.with_fees
    costed += b.costed
    reconciled += b.reconciled
  }
  const profit = sales - refunds - fees - costs - shipping - packaging - advertising
  if (![sales, refunds, fees, costs, shipping, packaging, advertising, profit].every(Number.isSafeInteger)) {
    throw new RangeError("Total exceeds the precision supported for reporting.")
  }
  const lastSyncedAt = stores.reduce<string | null>(
    (oldest, s) => (!oldest || !s.lastSyncedAt ? null : s.lastSyncedAt < oldest ? s.lastSyncedAt : oldest),
    stores[0]?.lastSyncedAt ?? null,
  )
  const available = orders > 0 || lastSyncedAt !== null
  return {
    orders,
    attention,
    sales,
    refunds,
    shipping,
    packaging,
    advertising,
    expensesRecorded,
    withFees,
    costed,
    reconciled,
    lastSyncedAt,
    aov: orders > 0 ? Math.round(sales / orders) : null,
    fees: available && withFees === orders ? fees : null,
    costs: available && costed === orders ? costs : null,
    profit: available && reconciled === orders ? profit : null,
  }
}

function comparison(rows: Bucket[], stores: Store[], start: string) {
  const totals = summarize(
    rows.filter((b) => b.day >= start),
    stores,
  )
  const previous = summarize(
    rows.filter((b) => b.day < start),
    stores,
  )
  return { totals, previous, change: difference(totals, previous) }
}

export async function getDashboard(
  tx: Tx,
  scope: Scope,
  productMode: "all" | "top" | "none" = "all",
): Promise<Dashboard> {
  const resolved = await resolveScope(tx, scope)
  const { stores, clients, window } = resolved
  const rows = await loadBuckets(tx, resolved)
  const byStore = new Map<string, Bucket[]>(),
    byDay = new Map<string, Bucket[]>()
  for (const b of rows) {
    if (!byStore.has(b.store_id)) byStore.set(b.store_id, [])
    if (!byDay.has(b.day)) byDay.set(b.day, [])
    byStore.get(b.store_id)!.push(b)
    byDay.get(b.day)!.push(b)
  }
  function segment(entity: Client, subset: Store[]) {
    const buckets = subset.flatMap((s) => byStore.get(s.id) ?? [])
    const { totals, previous, change } = comparison(buckets, subset, window.start)
    return { id: entity.id, name: entity.name, ...totals, previous, change }
  }
  const daily = Array.from({ length: window.days }, (_, i) => {
    const date = shiftDate(window.start, i)
    const current = byDay.get(date) ?? []
    const previous = byDay.get(shiftDate(window.previousStart, i)) ?? []
    const { sales, orders, profit, refunds, aov } = summarize(current, stores)
    const before = summarize(previous, stores)
    const clientSales = Object.fromEntries(clients.map((c) => [c.id, 0]))
    const salesMap = new Map(current.map((b) => [b.store_id, b.sales]))
    const storeSales = Object.fromEntries(
      stores.map((s) => {
        const amount = salesMap.get(s.id) ?? 0
        clientSales[s.clientId] += amount
        return [s.id, amount]
      }),
    )
    return {
      date,
      sales,
      orders,
      profit,
      refunds,
      aov,
      byStore: storeSales,
      byClient: clientSales,
      previousSales: before.sales,
      previousOrders: before.orders,
      previousProfit: before.profit,
      previousAov: before.aov,
    }
  })
  return {
    ...comparison(rows, stores, window.start),
    daily,
    perClient: clients.map((c) =>
      segment(
        c,
        stores.filter((s) => s.clientId === c.id),
      ),
    ),
    perStore: stores.map((s) => ({ ...segment(s, [s]), clientId: s.clientId })),
    products: await products(tx, resolved, productMode),
  }
}
