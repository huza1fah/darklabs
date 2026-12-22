"use client"
import { useState } from "react"
import type { Totals } from "@/reporting/types"
import { gbp, num, plural } from "@/lib/format"
import { spending } from "@/lib/insight"
import { cn } from "@/lib/utils"

type Part = { key: string; label: string; amount: number; look: string; explain: string }

/**
 * Where each pound of sales went. Profit carries the colour and everything it was spent on stays neutral.
 * Unknown fees or costs appear as a hatched remainder, never as profit.
 */
export function SalesSplit({
  totals,
  stores = [],
  owner = false,
}: {
  totals: Totals
  /** Complete stores keep their figures while others still wait for a fee or a cost. */
  stores?: Totals[]
  owner?: boolean
}) {
  const [over, setOver] = useState<string | null>(null)
  const { sales, profit } = totals
  if (!sales) return <p className="py-6 text-sm text-ink-2">Nothing was sold in this period.</p>
  const known = spending(totals, stores)
  // Pence matter on a single order and get in the way on a month of them.
  const digits = sales < 100000 ? 2 : 0
  const parts: Part[] = []
  if (known.profit > 0 || profit === 0)
    parts.push({
      key: "profit",
      label: profit === null ? "Net profit so far" : "Net profit",
      amount: known.profit,
      look: "split-profit",
      explain:
        profit === null
          ? `${known.complete} of ${plural(stores.length, "store")} complete`
          : owner
            ? "What you kept"
            : "What was left",
    })
  if (profit === null)
    parts.push({
      key: "unknown",
      label: "Not yet known",
      amount: known.unknown,
      look: "split-unknown",
      explain: `${plural(totals.orders - totals.reconciled, "order")} waiting for a fee or a cost`,
    })
  if (known.costs || totals.costs !== null)
    parts.push({
      key: "costs",
      label: "Product costs",
      amount: known.costs,
      look: "split-1",
      explain: "To buy or make the items",
    })
  if (known.fees || totals.fees !== null)
    parts.push({
      key: "fees",
      label: "eBay fees",
      amount: known.fees,
      look: "split-2",
      explain: "Final value and processing",
    })
  if (totals.expensesRecorded)
    parts.push({
      key: "expenses",
      label: "Shipping, packaging and ads",
      amount: known.expenses,
      look: "split-3",
      explain:
        totals.orders === 1
          ? "Recorded by hand"
          : `Recorded for ${num(totals.expensesRecorded)} of ${plural(totals.orders, "order")}`,
    })
  parts.push({
    key: "refunds",
    label: "Refunds",
    amount: known.refunds,
    look: "split-4",
    explain: "Returned to buyers",
  })
  const whole = Math.max(
    sales,
    parts.reduce((n, p) => n + p.amount, 0),
  )
  return (
    <div className="@container flex flex-1 flex-col">
      {/* A tall bar takes up whatever height its neighbour leaves. */}
      <div
        className="flex max-h-32 min-h-11 flex-1 gap-[2px]"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${gbp(p.amount)}`).join(", ")}
      >
        {parts
          .filter((p) => p.amount > 0)
          .map((p) => (
            <span
              key={p.key}
              className={cn("split-part", p.look)}
              style={{ flexGrow: p.amount / whole, opacity: over && over !== p.key ? 0.4 : 1 }}
              onPointerEnter={() => setOver(p.key)}
              onPointerLeave={() => setOver(null)}
            >
              {p.amount / whole > 0.12 && <b>{Math.round((p.amount / sales) * 100)}%</b>}
            </span>
          ))}
      </div>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 @md:grid-cols-2">
        {parts.map((p) => (
          <div
            key={p.key}
            className="flex items-start gap-3 border-b py-2.5 last:border-0 @md:nth-last-[2]:odd:border-0"
            onPointerEnter={() => setOver(p.key)}
            onPointerLeave={() => setOver(null)}
          >
            <dt className="flex min-w-0 flex-1 items-start gap-3 text-sm">
              <i className={cn("split-key mt-1.5", p.look)} />
              <span className="min-w-0">
                {p.label}
                <small className="block text-xs text-ink-3">{p.explain}</small>
              </span>
            </dt>
            <dd className="text-right text-sm font-medium tabular">
              {(p.key === "unknown" ? "up to " : "") + gbp(p.amount, digits)}
              <small className="block text-xs font-normal text-ink-3">
                {((p.amount / sales) * 100).toFixed(1)}%
              </small>
            </dd>
          </div>
        ))}
      </dl>
      {profit !== null && profit < 0 && (
        <p className="mt-3 text-sm text-bad">
          Costs, fees and refunds came to {gbp(-profit)} more than sales across{" "}
          {plural(totals.orders, "order")}.
        </p>
      )}
    </div>
  )
}
