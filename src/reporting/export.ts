import type { Tx } from "../db"
import { billable, getDashboard, productPages, resolveScope } from "./dashboard"
import { encodeCsv } from "./period"
import { expenseJoin, orderProfit } from "./profit"
import type { ExportKind, Scope } from "./types"

const pounds = (value: number | null) => (value === null ? null : value / 100)

type ExportOrder = {
  id: string
  store_id: string
  order_ref: string
  ordered_at: string
  status: string
  included: boolean
  total: number
  refund: number
  fee: number | null
  cost: number | null
  shipping: number | null
  packaging: number | null
  advertising: number | null
  profit: number | null
}

/** Run in a consistent read snapshot. Every row has the same scope as its dashboard. */
export async function* csvChunks(tx: Tx, scope: Scope, kind: ExportKind = "summary") {
  if (kind === "summary") {
    const d = await getDashboard(tx, scope, "none")
    const clients = new Map(d.perClient.map((c) => [c.id, c.name]))
    yield encodeCsv([
      [
        "Client",
        "Store",
        "From UTC",
        "Through UTC",
        "Gross sales GBP",
        "Orders",
        "AOV GBP",
        "Refunds GBP",
        "Fees GBP",
        "Costs GBP",
        "Reconciled profit GBP",
        "Reconciled orders",
        "Orders with costs",
        "Orders with fees",
        "Prior sales GBP",
        "Sales change %",
        "Last synced UTC",
        "Recorded shipping GBP",
        "Recorded packaging GBP",
        "Recorded advertising GBP",
        "Orders with recorded expenses",
      ],
      ...d.perStore.map((s) => [
        clients.get(s.clientId)!,
        s.name,
        scope.start,
        scope.end,
        pounds(s.sales),
        s.orders,
        pounds(s.aov),
        pounds(s.refunds),
        pounds(s.fees),
        pounds(s.costs),
        pounds(s.profit),
        s.reconciled,
        s.costed,
        s.withFees,
        pounds(s.previous.sales),
        s.change.sales,
        s.lastSyncedAt,
        pounds(s.expensesRecorded ? s.shipping : null),
        pounds(s.expensesRecorded ? s.packaging : null),
        pounds(s.expensesRecorded ? s.advertising : null),
        s.expensesRecorded,
      ]),
    ])
    return
  }

  const resolved = await resolveScope(tx, scope)
  const { clients, stores, storeIds, agencyId, window } = resolved
  const clientName = new Map(clients.map((c) => [c.id, c.name]))
  const byStore = new Map(stores.map((s) => [s.id, s]))
  if (kind === "products") {
    let header = encodeCsv([
      [
        "Client",
        "Store",
        "From UTC",
        "Through UTC",
        "SKU",
        "Product",
        "Units",
        "Orders",
        "Item sales GBP",
        "Stock",
        "Price GBP",
        "Unit cost GBP",
        "Last synced UTC",
        "Allocated gross sales GBP",
        "Allocated profit after recorded costs GBP",
        "Orders with recorded expenses",
      ],
    ])
    for await (const rows of productPages(tx, resolved)) {
      yield (
        header +
        encodeCsv(
          rows.map((p) => [
            clientName.get(p.clientId)!,
            byStore.get(p.storeId)!.name,
            scope.start,
            scope.end,
            p.sku,
            p.title,
            p.units,
            p.orders,
            pounds(p.sales),
            p.stock,
            pounds(p.price),
            pounds(p.unitCost),
            byStore.get(p.storeId)!.lastSyncedAt,
            pounds(p.allocatedSales),
            pounds(p.profit),
            p.expensesRecorded,
          ]),
        ).slice(1)
      )
      header = ""
    }
    if (header) yield header
    return
  }
  if (kind !== "orders") throw new RangeError("Unknown export type.")
  let header = encodeCsv([
    [
      "Client",
      "Store",
      "Order reference",
      "Ordered UTC",
      "Status",
      "Included in sales",
      "Gross GBP",
      "Refund GBP",
      "Fee GBP",
      "Cost GBP",
      "Reconciled profit GBP",
      "Last synced UTC",
      "Shipping GBP",
      "Packaging GBP",
      "Advertising GBP",
    ],
  ])
  // Keyset pages preserve PostgreSQL microseconds and avoid buffering every
  // order as a JS object before starting CSV conversion.
  let before = window.endExclusive + "T00:00:00Z",
    beforeId = ""
  while (storeIds.length) {
    const { rows } = await tx.query<ExportOrder>(
      `select o.id, o.store_id, o.order_ref,
              to_char(o.ordered_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as ordered_at,
              o.status, ${billable} as included, o.total,o.refund,o.fee,o.cost,
              e.shipping,e.packaging,e.advertising,${orderProfit} profit
         from orders o
         ${expenseJoin}
        where o.agency_id=$1 and o.store_id=any($2::text[]) and o.ordered_at >= $3::timestamptz
          and (o.ordered_at,o.id) < ($4::timestamptz,$5::text)
        order by o.ordered_at desc,o.id desc limit 1000`,
      [agencyId, storeIds, window.start + "T00:00:00Z", before, beforeId],
    )
    if (!rows.length) break
    yield (
      header +
      encodeCsv(
        rows.map((o) => {
          const store = byStore.get(o.store_id)!
          return [
            clientName.get(store.clientId)!,
            store.name,
            o.order_ref,
            o.ordered_at,
            o.status,
            o.included ? "Yes" : "No",
            pounds(o.total),
            pounds(o.refund),
            pounds(o.fee),
            pounds(o.cost),
            pounds(o.profit),
            store.lastSyncedAt,
            pounds(o.shipping),
            pounds(o.packaging),
            pounds(o.advertising),
          ]
        }),
      ).slice(1)
    ) // The file header already contains the UTF-8 BOM.
    header = ""
    if (rows.length < 1000) break
    const last = rows[rows.length - 1]
    before = last.ordered_at
    beforeId = last.id
  }
  if (header) yield header
}

/** Small in-process consumers and tests. HTTP downloads use csvChunks directly. */
export async function exportCsv(tx: Tx, scope: Scope, kind: ExportKind = "summary") {
  let csv = ""
  for await (const chunk of csvChunks(tx, scope, kind)) csv += chunk
  return csv
}
