"use client"
import { Info } from "lucide-react"
import type { Dashboard } from "@/reporting/types"
import { num, relative } from "@/lib/format"
import { known } from "@/lib/narrow"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { Meter } from "./meter"

/** Keeps a line free inside a figure's card for the note that lies over it. A label can run to two lines. */
export const CoverageRoom = () => (
  <span aria-hidden className="text-xs">
    &nbsp;
  </span>
)

/** How much of the profit figure rests on real fees and costs, and what is missing. */
export function Coverage({ d }: { d: Dashboard }) {
  const { totals } = d
  const share = known(totals)
  const complete = totals.profit !== null
  const rows = [
    ["eBay fees recorded", totals.withFees, share.fees],
    ["Product costs recorded", totals.costed, share.costs],
    ["Orders reconciled", totals.reconciled, share.reconciled],
    // The total doesn't wait for these, so a short bar here is information and not a warning.
    ["Shipping, packaging and ads", totals.expensesRecorded, share.expenses],
  ] as const
  return (
    <Popover>
      <PopoverTrigger
        className="coverage-button"
        aria-label={complete ? "What net profit includes" : undefined}
      >
        {complete ? (
          <Info size={14} />
        ) : (
          <span className="text-xs font-medium whitespace-nowrap text-warn">
            {totals.orders ? (
              <>
                {Math.floor(share.reconciled * 100)}%
                <span className="@max-[168px]/measure:sr-only"> of orders</span> reconciled
              </>
            ) : (
              "Awaiting import"
            )}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-88" aria-label="Net profit coverage">
        <h2 className="text-lg font-semibold">
          {complete ? "Net profit is complete" : "Net profit is incomplete"}
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          Sales less refunds, eBay fees, product costs and any shipping, packaging and advertising on record.
          Overheads and tax are not included.
          {!complete &&
            " A missing fee or cost is never counted as zero, so the total waits until each one is known."}
        </p>
        <dl className="mt-4 grid gap-3">
          {rows.map(([label, count, part], i) => (
            <div key={label} className="grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
              <dt>{label}</dt>
              <dd className="text-ink-2 tabular">
                {num(count)} of {num(totals.orders)}
              </dd>
              <dd className="col-span-2">
                <Meter value={part} tone={part >= 1 ? "good" : i < 3 ? "warn" : "brand"} label={label} />
              </dd>
            </div>
          ))}
        </dl>
        {d.perStore.length > 0 && (
          <div className="mt-4 grid gap-1.5 border-t pt-3 text-sm">
            {d.perStore.slice(0, 6).map((s) => (
              <p key={s.id} className="flex justify-between gap-4">
                <span className="truncate">{s.name}</span>
                <span className="shrink-0 text-ink-2">Synced {relative(s.lastSyncedAt)}</span>
              </p>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
