"use client"
import type { Dashboard } from "@/reporting/types"
import { gbp } from "@/lib/format"
import { spending } from "@/lib/insight"
import { cn } from "@/lib/utils"

type Row = {
  key: string
  label: string
  /** What the row says. An amount nobody knows has words instead. */
  says: string
  from: number
  to: number
  look: string
  quiet?: boolean
}

/**
 * Sales at the top, then each thing that came out of them, down to what is left. Every bar starts where the last
 * one ended, on one scale. An amount that isn't known yet is hatched, never left out.
 */
export function Waterfall({ d }: { d: Dashboard }) {
  const { totals } = d
  const { sales, profit } = totals
  if (!sales) return <p className="py-6 text-sm text-ink-2">Nothing was sold in this period.</p>
  const known = spending(totals, d.perStore)
  // Whole pounds, once sales reach a thousand. Less than one pound keeps its pence, or it would read as nothing.
  const pounds = (n: number) => gbp(n, sales < 100000 || (n && Math.abs(n) < 100) ? 2 : 0)
  let level = sales
  const rows: Row[] = [
    { key: "sales", label: "Sales", says: pounds(sales), from: 0, to: sales, look: "split-4" },
  ]
  const less = (key: string, label: string, amount: number, look: string, says?: string) => {
    rows.push({
      key,
      label,
      says: says ?? (amount ? "-" : "") + pounds(amount),
      from: level - amount,
      to: level,
      look,
      quiet: !!says || !amount,
    })
    level -= amount
  }
  const partly = (total: number | null, soFar: number) =>
    total !== null ? undefined : soFar ? `-${pounds(soFar)} so far` : "Incomplete"
  less("refunds", "Refunds", known.refunds, "split-1")
  less("fees", "eBay fees", known.fees, "split-1", partly(totals.fees, known.fees))
  less("costs", "Product costs", known.costs, "split-1", partly(totals.costs, known.costs))
  if (totals.expensesRecorded) {
    less("shipping", "Shipping", totals.shipping, "split-1")
    less("packaging", "Packaging", totals.packaging, "split-1")
    less("advertising", "Advertising", totals.advertising, "split-1")
  } else less("expenses", "Other expenses", 0, "split-1", "Unrecorded")
  if (profit === null)
    less("unknown", "Not yet known", known.unknown, "split-unknown", `up to ${pounds(known.unknown)}`)
  const low = Math.min(0, ...rows.map((r) => r.from))
  const span = sales - low
  const place = (n: number) => ((n - low) / span) * 100
  const loss = profit !== null && profit < 0
  return (
    <dl className="waterfall" style={{ "--rows": rows.length + 1 } as React.CSSProperties}>
      {rows.map((r) => (
        <div key={r.key}>
          <dt>{r.label}</dt>
          <dd aria-hidden className="waterfall-lane">
            {r.to > r.from && (
              <i
                className={cn("waterfall-bar", r.look)}
                style={{ left: place(r.from) + "%", width: place(r.to) - place(r.from) + "%" }}
              />
            )}
            {/* The level carries over to the row below. */}
            <i className="waterfall-level" style={{ left: place(r.key === "sales" ? r.to : r.from) + "%" }} />
          </dd>
          <dd className={cn("text-right tabular", r.quiet ? "text-ink-2" : "font-medium")}>{r.says}</dd>
        </div>
      ))}
      <div>
        <dt className="font-medium">{loss ? "Loss" : profit === null ? "Profit so far" : "Profit"}</dt>
        <dd aria-hidden className="waterfall-lane">
          {known.profit !== 0 && (
            <i
              className={cn("waterfall-bar", loss ? "bg-bad" : "split-profit")}
              style={{
                left: place(Math.min(0, known.profit)) + "%",
                width: place(Math.abs(known.profit) + low) + "%",
              }}
            />
          )}
        </dd>
        <dd className={cn("text-right font-semibold tabular", loss && "text-bad")}>
          {profit === null ? (known.profit ? pounds(known.profit) : "Incomplete") : pounds(profit)}
        </dd>
      </div>
    </dl>
  )
}
