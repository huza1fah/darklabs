"use client"
import { LoaderCircle } from "lucide-react"
import type { Product } from "@/reporting/types"
import { useApp } from "../app"
import { Field } from "../bits"
import { Button } from "../ui/button"
import { Input } from "../ui/input"

export function CostForm({ product: p, done }: { product: Product; done?: () => void }) {
  const { mutate, busy } = useApp()
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const saved = await mutate(
          "cost",
          {
            clientId: p.clientId,
            storeId: p.storeId,
            sku: p.sku,
            cost: Math.round(Number(new FormData(e.currentTarget).get("cost")) * 100),
          },
          "Cost saved. Profit has been worked out again.",
        )
        if (saved) done?.()
      }}
    >
      <Field label="Unit cost in pounds" hint="Applies to every order for this SKU, including past ones.">
        <Input
          name="cost"
          type="number"
          inputMode="decimal"
          min="0"
          max="999999.99"
          step="0.01"
          defaultValue={p.unitCost == null ? "" : (p.unitCost / 100).toFixed(2)}
          required
          autoFocus
        />
      </Field>
      <Button disabled={busy}>
        {busy && <LoaderCircle className="animate-spin" />}
        Save cost
      </Button>
    </form>
  )
}
