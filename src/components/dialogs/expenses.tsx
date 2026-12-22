"use client"
import { useState } from "react"
import { date, gbp, sentence } from "@/lib/format"
import type { Order } from "@/lib/models"
import { hundredths, typed } from "@/lib/profit"
import { useApp } from "../app"
import { Field } from "../bits"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Actions, Box, Save } from "./frame"

const keys = ["shipping", "packaging", "advertising"] as const

/** What this order cost beyond its fee and its products. Blank means nobody has said, and £0 means there was none. */
export function Expenses({ open, order }: { open: boolean; order: Order }) {
  const { mutate } = useApp()
  const [amounts, setAmounts] = useState(() =>
    Object.fromEntries(keys.map((k) => [k, order.version ? typed(order[k] ?? 0) : ""])),
  )
  const read = keys.map((k) => hundredths(amounts[k]))
  const complete = read.every((n) => n !== null)
  const total = read.reduce<number>((n, v) => n + (v ?? 0), 0)
  return (
    <Box
      open={open}
      title="Order expenses"
      detail={
        <span className="tabular">
          {order.order_ref}, {date(order.ordered_at, true)}
        </span>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!complete) return
          const [shipping, packaging, advertising] = read
          void mutate(
            "order-expenses",
            {
              clientId: order.client_id,
              storeId: order.store_id,
              orderId: order.id,
              shipping,
              packaging,
              advertising,
              version: order.version,
            },
            "Expenses saved. Profit has been worked out again.",
          )
        }}
      >
        <p className="text-sm text-ink-2">
          What you paid for this order, in pounds. Leave out anything already counted in eBay’s fees or the
          product’s cost. Enter 0 where there was nothing to pay.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {keys.map((k, i) => (
            <Field key={k} label={sentence(k)}>
              <Input
                name={k}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                maxLength={11}
                required
                autoFocus={!i}
                value={amounts[k]}
                aria-invalid={!!amounts[k].trim() && read[i] === null}
                onChange={(e) => setAmounts({ ...amounts, [k]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-3 text-sm text-ink-2">
          <span role="status">
            {complete
              ? `${gbp(total)} comes off this order’s profit.`
              : amounts && keys.some((k, i) => amounts[k].trim() && read[i] === null)
                ? "Use pounds and pence, such as 2.85."
                : "All three are needed."}
          </span>
          {!complete && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setAmounts(Object.fromEntries(keys.map((k) => [k, amounts[k].trim() ? amounts[k] : "0"])))
              }
            >
              Fill the rest with 0
            </Button>
          )}
        </div>
        <Actions>
          <Save disabled={!complete}>Save expenses</Save>
        </Actions>
      </form>
    </Box>
  )
}
