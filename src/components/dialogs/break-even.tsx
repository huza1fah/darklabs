"use client"
import { useState } from "react"
import type { Product } from "@/reporting/types"
import { gbp } from "@/lib/format"
import { breakEven, hundredths, typed } from "@/lib/profit"
import { useApp } from "../app"
import { Field, Figure } from "../bits"
import { Input } from "../ui/input"
import { Box } from "./frame"

const fields = {
  cost: "Unit cost, £",
  shipping: "Shipping, £",
  packaging: "Packaging, £",
  advertising: "Advertising, £",
  fixed: "Fixed eBay fee, £",
  rate: "Variable eBay fee, %",
} as const
type Key = keyof typeof fields

/** Models one sale. Nothing typed here is saved. */
export function BreakEven({ open, product: p }: { open: boolean; product?: Product }) {
  const { data } = useApp()
  // What eBay really took over the period is a better start than a guess, or than nothing.
  const seller = (p && data.dashboard?.perStore.find((s) => s.id === p.storeId)) ?? data.dashboard?.totals
  const average = seller?.fees && seller.sales ? ((100 * seller.fees) / seller.sales).toFixed(1) : null
  const [values, setValues] = useState<Record<Key, string>>({
    cost: typed(p?.unitCost),
    shipping: "0",
    packaging: "0",
    advertising: "0",
    fixed: "0",
    rate: average ?? "0",
  })
  const costs = (["cost", "shipping", "packaging", "advertising", "fixed"] as const).map(
    (k) => hundredths(values[k]) ?? -1,
  )
  const fee = hundredths(values.rate) ?? -1
  const price = breakEven(costs, fee)
  const now = p?.price ?? null
  const left =
    price !== null && now !== null
      ? now - Math.ceil((now * fee) / 10000) - costs.reduce((a, b) => a + b, 0)
      : null
  return (
    <Box
      open={open}
      title="Break-even price"
      detail={p ? p.title : "The lowest price that covers one sale. Your recorded costs stay as they are."}
    >
      <div className="grid gap-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
          {(Object.keys(fields) as Key[]).map((k) => (
            <Field key={k} label={fields[k]}>
              <Input
                inputMode="decimal"
                autoComplete="off"
                maxLength={11}
                placeholder="0.00"
                value={values[k]}
                aria-invalid={!!values[k].trim() && hundredths(values[k]) === null}
                onChange={(e) => setValues({ ...values, [k]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        {average && (
          <p className="text-sm text-ink-2">
            eBay’s fees came to {average}% of sales in this period, fixed fees included. Enter your own rate
            if you know it.
          </p>
        )}
        <div className="rounded-[20px] bg-well p-5" aria-live="polite">
          {price === null ? (
            <p className="text-sm text-ink-2">
              Fill in every amount, with two decimal places at most. The variable fee has to be under 100%.
            </p>
          ) : (
            <>
              <p className="text-sm text-ink-2">Charge at least</p>
              <p className="mt-0.5 text-3xl">
                <Figure value={price} digits={2} />
              </p>
              <p className="mt-2 text-sm text-ink-2">
                {left === null
                  ? "Your costs and the fixed fee, divided by the share of the sale you keep, rounded up to a penny."
                  : left < 0
                    ? `It sells for ${gbp(now)} today, which loses ${gbp(-left)} on each one.`
                    : left === 0
                      ? `It sells for ${gbp(now)} today, exactly this price.`
                      : `It sells for ${gbp(now)} today, which leaves ${gbp(left)} on each one.`}
              </p>
            </>
          )}
        </div>
        <p className="text-xs text-ink-3">Tax, returns and overheads are not included.</p>
      </div>
    </Box>
  )
}
