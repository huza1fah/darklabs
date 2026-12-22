"use client"
import { useState } from "react"
import { LoaderCircle, Pencil } from "lucide-react"
import type { Product } from "@/reporting/types"
import { gbp } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Field } from "../bits"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { Refusal } from "./frame"

/** eBay supplies no SKU for some listings. Their cost goes by exact title, once somebody confirms that is safe. */
export function CostForm({ product: p, done }: { product: Product; done?: () => void }) {
  const { mutate, busy } = useApp()
  return (
    <form
      className="grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const saved = await mutate(
          "cost",
          {
            clientId: p.clientId,
            storeId: p.storeId,
            sku: p.sku,
            ...(p.sku ? {} : { match: "title", title: p.title, confirmMatch: form.has("confirmMatch") }),
            cost: Math.round(Number(form.get("cost")) * 100),
          },
          "Cost saved. Profit has been worked out again.",
        )
        if (saved) done?.()
      }}
    >
      <Field
        label="Unit cost in pounds"
        hint={
          p.sku
            ? "Applies to every order for this SKU, including past ones."
            : "eBay gives this listing no SKU. The cost applies to past and future orders with exactly this title in this store."
        }
      >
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
      {!p.sku && (
        <label className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" required name="confirmMatch" className="mt-0.5 size-4 shrink-0" />
          Every variation sold under this title costs the same.
        </label>
      )}
      <Refusal />
      <Button disabled={busy}>
        {busy && <LoaderCircle className="animate-spin" />}
        Save cost
      </Button>
    </form>
  )
}

/** The price paid for one unit. It names itself where no column heading does. */
export function CostButton({ product: p, named = false }: { product: Product; named?: boolean }) {
  const [open, setOpen] = useState(false)
  const known = p.unitCost === null ? undefined : gbp(p.unitCost)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={known ? "ghost" : "outline"}
          size="xs"
          className={cn("tabular", known && "text-ink")}
          aria-label={known ? `Cost ${known}, change it for ${p.title}` : `Add cost of ${p.title}`}
        >
          {named && known && <span className="font-normal text-ink-2">Cost</span>}
          {known ?? "Add cost"}
          {known && <Pencil className="text-ink-3" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={named ? "start" : "end"} className="w-76" aria-label={`Cost of ${p.title}`}>
        <h2 className="mb-3 font-semibold">{p.title}</h2>
        <CostForm product={p} done={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}
