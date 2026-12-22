"use client"
import { useState } from "react"
import { CircleAlert, PackageOpen, Pencil, SearchX } from "lucide-react"
import type { Product } from "@/reporting/types"
import { cover, lowStockDays, margin } from "@/lib/insight"
import { gbp, num, plural } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Empty, Logo, Panel, tone } from "../bits"
import { CostForm } from "../dialogs/cost"
import { Segments } from "../glass/liquid"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { ExportButton } from "./parts"
import { SearchField, useSort } from "./table"

type View = "all" | "low" | "cost"

export function Products() {
  const { data, staff, client, days, partial } = useApp()
  const [q, search] = useState("")
  const [view, setView] = useState<View>("all")
  const products = data.dashboard!.products
  const low = (p: Product) => {
    const left = cover(p, days)
    return left !== null && left < lowStockDays
  }
  const uncosted = (p: Product) => p.unitCost === null && !!p.sku
  const rows = products.filter(
    (p) =>
      (view === "all" || (view === "low" ? low(p) : uncosted(p))) &&
      (p.title + " " + p.sku).toLowerCase().includes(q.trim().toLowerCase()),
  )
  const { sorted, head } = useSort(
    rows,
    {
      title: (p) => p.title,
      sales: (p) => p.sales,
      units: (p) => p.units,
      stock: (p) => cover(p, days) ?? p.stock,
      cost: (p) => p.unitCost,
      margin: (p) => margin(p),
    },
    { key: "sales", down: true },
  )
  const most = Math.max(1, ...products.map((p) => p.sales))
  const owners = new Map(data.clients.map((c) => [c.id, c]))
  const missing = products.filter(uncosted).length
  const short = products.filter(low).length
  if (!products.length)
    return (
      <>
        <PageHead title="Products" detail="Listings arrive here with the first import from eBay." />
        <Panel>
          <Empty icon={PackageOpen} title="No products yet">
            Sales, stock and margins appear once the import has finished.
          </Empty>
        </Panel>
      </>
    )
  return (
    <>
      <PageHead
        title="Products"
        detail={
          missing && staff
            ? `${plural(missing, "product")} ${missing === 1 ? "has" : "have"} no unit cost, so their orders can’t show a profit yet.`
            : short
              ? `${plural(short, "product")} will sell out within a week at this pace.`
              : `${plural(products.length, "product")}, best sellers first.`
        }
      >
        <ExportButton />
      </PageHead>
      <section
        className={cn("sheet overflow-hidden transition-opacity", partial && "opacity-70")}
        aria-label="Products"
      >
        <div className="flex flex-wrap items-center gap-3 p-4 pb-2 sm:px-5">
          <Segments
            label="Show"
            value={view}
            onChange={setView}
            options={[
              { value: "all", label: "All" },
              { value: "low", label: "Running low", count: short },
              { value: "cost", label: "No cost", count: missing },
            ]}
          />
          <SearchField
            value={q}
            onChange={search}
            placeholder="Product or SKU"
            className="ml-auto w-full sm:w-64"
          />
        </div>
        {sorted.length ? (
          <div className="table-pane @container/table">
            <table className="data-table">
              <thead>
                <tr>
                  {head("title", "Product")}
                  {head("sales", "Sales", { num: true })}
                  {head("units", "Sold", { num: true, className: "extra" })}
                  {head("stock", "In stock", { num: true })}
                  {head("cost", "Unit cost", { num: true, className: "extra" })}
                  {head("margin", "Margin", { num: true, className: "extra" })}
                </tr>
              </thead>
              <tbody>
                {sorted.map((p) => {
                  const owner = owners.get(p.clientId)
                  const left = cover(p, days)
                  const urgent = left !== null && left < lowStockDays
                  const kept = margin(p)
                  return (
                    <tr key={p.storeId + p.sku + p.title} className="tone" style={tone(owner?.avatar_color)}>
                      <td>
                        <span className="flex items-center gap-3">
                          {!client && (
                            <span className="shrink-0 @max-[340px]/table:hidden">
                              <Logo client={owner} size={26} />
                            </span>
                          )}
                          <span className="min-w-0">
                            <span className="line-clamp-2 font-medium">{p.title}</span>
                            <span className="block text-xs text-ink-3">{p.sku || "No SKU"}</span>
                            {staff && p.sku && (
                              <span className="narrow-only mt-1 [&_button[data-variant=ghost]]:-ml-3">
                                <Cost product={p} named />
                              </span>
                            )}
                          </span>
                        </span>
                      </td>
                      <td className="num w-48 @max-[760px]/table:w-auto">
                        <span className="block font-medium">{gbp(p.sales)}</span>
                        <span className="mt-1 ml-auto block h-1 w-28 overflow-hidden rounded-full bg-well @max-[760px]/table:hidden">
                          <span
                            className="block h-full rounded-full bg-(--tone)"
                            style={{ width: (p.sales / most) * 100 + "%" }}
                          />
                        </span>
                      </td>
                      <td className="num extra">{num(p.units)}</td>
                      <td className="num">
                        {p.stock === null ? (
                          <span className="text-ink-3">Unknown</span>
                        ) : (
                          <>
                            <span
                              className={cn(
                                "inline-flex items-center gap-1",
                                urgent && "font-medium text-warn",
                              )}
                            >
                              {urgent && <CircleAlert size={14} strokeWidth={2} aria-hidden />}
                              {num(p.stock)}
                            </span>
                            {left !== null && (
                              <span className="block text-xs text-ink-3">
                                {p.stock === 0
                                  ? "Sold out"
                                  : left > 365
                                    ? "Over a year"
                                    : plural(Math.max(1, Math.round(left)), "day") + " left"}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="num extra [&_button[data-variant=ghost]]:-mr-3">
                        {staff && p.sku ? (
                          <Cost product={p} />
                        ) : p.unitCost === null ? (
                          <span className="text-ink-3">Not set</span>
                        ) : (
                          gbp(p.unitCost)
                        )}
                      </td>
                      <td className="num extra">
                        {kept === null ? <span className="text-ink-3">–</span> : Math.round(kept * 100) + "%"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            icon={q ? SearchX : undefined}
            title={
              q ? `Nothing matches “${q}”` : view === "low" ? "Stock is healthy" : "Every product has a cost"
            }
          >
            {!q && view === "low"
              ? "Products with less than a week of stock at the current pace appear here."
              : !q && "Net profit can be worked out for every product sold."}
          </Empty>
        )}
      </section>
      <p className="mt-3 px-2 text-sm text-ink-2">
        Margin is sales less product costs. eBay fees are charged per order, so they count towards net profit
        instead.
      </p>
    </>
  )
}

/** The price paid for one unit. It names itself where no column heading does. */
function Cost({ product: p, named = false }: { product: Product; named?: boolean }) {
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
