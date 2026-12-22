"use client"
import { CircleAlert, Pencil, Plus } from "lucide-react"
import type { Totals } from "@/reporting/types"
import { date, gbp, sentence, status, time } from "@/lib/format"
import { productKey } from "@/lib/insight"
import type { Order } from "@/lib/models"
import { useApp } from "../app"
import { Chip, ClientName } from "../bits"
import { SalesSplit } from "../charts/split"
import { Button } from "../ui/button"

/** What staff have entered for one order. Without an entry there are no expenses to speak of, not £0 of them. */
export const orderExpenses = (o: Order) =>
  o.version
    ? { shipping: o.shipping ?? 0, packaging: o.packaging ?? 0, advertising: o.advertising ?? 0 }
    : null

export function OrderStatus({ order }: { order: Order }) {
  return order.needs_attention ? (
    <Chip tone="warn" icon={CircleAlert}>
      {status(order.status)}
    </Chip>
  ) : (
    <Chip>{status(order.status)}</Chip>
  )
}

/** One order, in full. Shown beside the list on a wide screen and in a sheet on a phone. */
export function OrderDetail({ order: o }: { order: Order }) {
  const { data, staff, show } = useApp()
  const store = data.stores.find((s) => s.id === o.store_id)
  const { profit } = o
  const expenses = orderExpenses(o)
  const totals: Totals = {
    sales: o.total,
    refunds: o.refund,
    fees: o.fee,
    costs: o.cost,
    profit,
    ...(expenses ?? { shipping: 0, packaging: 0, advertising: 0 }),
    expensesRecorded: expenses ? 1 : 0,
    orders: 1,
    reconciled: profit === null ? 0 : 1,
    costed: o.cost === null ? 0 : 1,
    withFees: o.fee === null ? 0 : 1,
    aov: o.total,
    attention: 0,
    lastSyncedAt: null,
  }
  const missing = [o.fee === null && "the eBay fee", o.cost === null && "a product cost"]
    .filter(Boolean)
    .join(" and ")
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <OrderStatus order={o} />
        <span className="text-sm text-ink-2">
          {date(o.ordered_at, true)} at {time(o.ordered_at)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 text-sm">
        <ClientName id={o.client_id} />
        <span className="truncate text-ink-2">{store?.name}</span>
      </div>
      <ul className="divide-y border-y">
        {o.items.map((item, i) => {
          const line = productKey({ storeId: o.store_id, sku: item.sku ?? "", title: item.title })
          const product = data.dashboard?.products.find((p) => productKey(p) === line)
          return (
            <li key={i} className="flex items-start gap-3 py-3">
              <span className="grid h-6 min-w-6 place-items-center rounded-[8px] bg-well-2 px-1.5 text-xs font-medium tabular">
                {item.quantity}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.title}</span>
                <span className="block text-xs text-ink-3">{item.sku || "No SKU"}</span>
                {staff && product?.unitCost === null && (
                  <button
                    type="button"
                    className="mt-1 text-xs font-medium text-brand underline-offset-3 hover:underline"
                    onClick={() => show({ kind: "cost", product })}
                  >
                    Add its unit cost
                  </button>
                )}
              </span>
              <span className="font-medium tabular">{gbp(item.amount)}</span>
            </li>
          )
        })}
      </ul>
      <div>
        <p className="mb-3 flex items-baseline justify-between">
          <span className="text-lg font-semibold">Order total</span>
          <span className="figure text-xl">{gbp(o.total)}</span>
        </p>
        <SalesSplit totals={totals} />
        {profit === null && (
          <p className="mt-3 text-sm text-ink-2">
            Net profit appears once {missing || "this order is reconciled"} is known.
          </p>
        )}
      </div>
      {o.status !== "cancelled" && o.status !== "unpaid" && (
        <div className="border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Other expenses</h3>
            {staff && (
              <Button variant="outline" size="sm" onClick={() => show({ kind: "expenses", order: o })}>
                {expenses ? <Pencil /> : <Plus />} {expenses ? "Edit" : "Add expenses"}
              </Button>
            )}
          </div>
          {expenses ? (
            <dl className="mt-2 grid gap-1.5 text-sm">
              {(["shipping", "packaging", "advertising"] as const).map((key) => (
                <div key={key} className="flex justify-between gap-4">
                  <dt className="text-ink-2">{sentence(key)}</dt>
                  <dd className="tabular">{gbp(expenses[key])}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-1 text-sm text-ink-2">
              No shipping, packaging or advertising is on record for this order, so none is deducted.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
