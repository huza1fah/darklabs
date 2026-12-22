"use client"
import { useEffect, useRef, useState } from "react"
import { Calculator, CircleCheck, Coins, FileSpreadsheet, Pencil, SearchX } from "lucide-react"
import type { Dashboard, Product } from "@/reporting/types"
import { query } from "@/lib/client"
import { date, gbp, num, plural } from "@/lib/format"
import { knownUntil, margin, productKey, recorded } from "@/lib/insight"
import type { Order } from "@/lib/models"
import { kept, rate } from "@/lib/profit"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Empty, Logo, More, Panel, Problem, Skeleton, Tip } from "../bits"
import { ProfitTrend } from "../charts/profit-trend"
import { Waterfall } from "../charts/waterfall"
import { CostButton } from "../dialogs/cost"
import { Segments } from "../glass/liquid"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { useRead } from "../use-read"
import { ExportButton, Pair } from "./parts"
import { Paging, Pick, SearchField, useSort } from "./table"

type Tab = "orders" | "products" | "stores"
const filters = {
  all: "All sales",
  loss: "Losses",
  pending: "Incomplete",
  unrecorded: "Expenses missing",
} as const
type Filter = keyof typeof filters
const size = 20

/** One sentence that says how the period went, or what it still waits for. */
function finding({ totals: t }: Dashboard) {
  if (!t.orders) return "There are no paid orders in this period."
  const waiting = t.orders - t.reconciled
  if (t.profit === null)
    return `${plural(waiting, "order")} still ${waiting === 1 ? "waits" : "wait"} for an eBay fee or a product cost, so the total isn’t complete yet.`
  if (t.profit < 0) return `Recorded costs came to ${gbp(-t.profit)} more than sales.`
  const pence = Math.round(kept(t.profit, t.sales) ?? 0)
  return pence
    ? `${pence}p of every £1 sold is left after refunds, fees and recorded costs.`
    : "Sales only just cover their recorded costs."
}

export function Profit() {
  const { data, staff, client, days, scope, partial, show, attention } = useApp()
  const [tab, setTab] = useState<Tab>("orders")
  const [filter, setFilter] = useState<Filter>(attention ? "loss" : "all")
  const list = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!attention) return
    setTab("orders")
    setFilter("loss")
  }, [attention])
  const d = data.dashboard!
  const t = d.totals
  if (!d.perStore.length)
    return (
      <>
        <PageHead title="Profit" detail="Profit is worked out order by order, once a store is connected." />
        <Panel>
          <Empty icon={Coins} title="Nothing to work out yet">
            {staff
              ? `It starts once ${client?.name ?? "a client"} has connected their eBay store.`
              : "Connect your eBay store to bring in the last 89 days."}
          </Empty>
        </Panel>
      </>
    )
  const uncosted = t.costed < t.orders || d.products.some((p) => p.unitCost === null)
  const inView = data.stores.filter((s) => d.perStore.some((p) => p.id === s.id))
  const bare = t.orders - t.expensesRecorded
  return (
    <>
      <PageHead title="Profit" detail={finding(d)}>
        <ExportButton />
        {staff && (
          <Button variant={uncosted ? "default" : "outline"} onClick={() => show({ kind: "cost-import" })}>
            <FileSpreadsheet /> Import costs
          </Button>
        )}
      </PageHead>
      <Pair>
        <ProfitTrend
          d={d}
          days={days}
          end={scope.end}
          until={client ? knownUntil(inView) : null}
          partial={partial}
        />
        <Panel
          title="From sales to profit"
          className="flex flex-col"
          actions={
            <Button variant="outline" size="sm" onClick={() => show({ kind: "break-even" })}>
              <Calculator /> Break-even price
            </Button>
          }
        >
          <Waterfall d={d} />
          <p className="mt-auto pt-5 text-sm text-ink-2">
            {t.expensesRecorded
              ? `Shipping, packaging and advertising are on record for ${num(t.expensesRecorded)} of ${plural(t.orders, "order")}.`
              : "No shipping, packaging or advertising is on record, so none is deducted."}{" "}
            Overheads and tax are not included.
          </p>
          {staff && bare > 0 && (
            <More
              className="mt-2 justify-self-start self-start"
              onClick={() => {
                setTab("orders")
                setFilter("unrecorded")
                list.current?.scrollIntoView({ block: "start", behavior: "smooth" })
              }}
            >
              Show orders without expenses
            </More>
          )}
        </Panel>
      </Pair>
      <section ref={list} className="sheet mt-5 scroll-mt-24 overflow-hidden" aria-label="Profit in detail">
        {tab === "orders" ? (
          <ByOrder tabs={<Tabs value={tab} onChange={setTab} />} filter={filter} onFilter={setFilter} />
        ) : tab === "products" ? (
          <ByProduct tabs={<Tabs value={tab} onChange={setTab} />} />
        ) : (
          <ByStore tabs={<Tabs value={tab} onChange={setTab} />} />
        )}
      </section>
      <p className="mt-3 max-w-[86ch] px-2 text-sm text-ink-2">
        {tab === "products"
          ? "An order’s sales, fees, refunds and expenses are shared between its products by item value, or by quantity when the order was free. Each product keeps its own cost. Orders without item details are left out."
          : "Unpaid and cancelled orders are left out."}
      </p>
    </>
  )
}

function Tabs({ value, onChange }: { value: Tab; onChange: (tab: Tab) => void }) {
  return (
    <Segments
      label="Profit by"
      value={value}
      onChange={onChange}
      options={[
        { value: "orders", label: "Orders" },
        { value: "products", label: "Products" },
        { value: "stores", label: "Stores" },
      ]}
    />
  )
}

function Amount({ value }: { value: number | null }) {
  if (value === null) return <span className="font-normal text-ink-3">Incomplete</span>
  return <span className={cn("font-medium", value < 0 && "text-bad")}>{gbp(value)}</span>
}
function Share({ value }: { value: number | null }) {
  return <span className={value === null ? "text-ink-3" : value < 0 ? "text-bad" : ""}>{rate(value)}</span>
}
const Unknown = () => <span className="text-ink-3">Incomplete</span>

const bar = "flex flex-wrap items-center gap-3 p-4 pb-2 sm:px-5"

function ByOrder({
  tabs,
  filter,
  onFilter,
}: {
  tabs: React.ReactNode
  filter: Filter
  onFilter: (filter: Filter) => void
}) {
  const { data, staff, client, scope, show } = useApp()
  const [q, search] = useState("")
  const [page, setPage] = useState(1)
  const place = query(scope)
  useEffect(() => setPage(1), [place, filter])
  const { result, waiting, error } = useRead<{ orders: Order[]; total: number }>(
    "/api/platform/orders?" + query({ ...scope, profit: filter, q: q.trim(), page }),
    { after: data, delay: q ? 220 : 0 },
  )
  const total = result?.total ?? 0
  // An order can leave a filtered list as soon as its expenses are saved.
  useEffect(() => {
    if (result && page > 1 && !result.orders.length) setPage(Math.max(1, Math.ceil(total / size)))
  }, [result, page, total])
  return (
    <>
      <div className={bar}>
        {tabs}
        <Pick label="Which orders" value={filter} options={filters} onChange={onFilter} />
        <SearchField
          value={q}
          onChange={(v) => {
            search(v)
            setPage(1)
          }}
          placeholder="Order number or product"
          className="ml-auto w-full sm:w-64"
        />
      </div>
      {error && <Problem className="mx-5 my-3">{error}</Problem>}
      {!result ? (
        !error && (
          <div className="grid gap-3.5 p-5">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-7" />
            ))}
          </div>
        )
      ) : !total ? (
        <Empty
          icon={q ? SearchX : CircleCheck}
          title={
            q
              ? `Nothing matches “${q}”`
              : {
                  all: "No paid orders in this period",
                  loss: "No order made a loss",
                  pending: "Every order is reconciled",
                  unrecorded: "Every order has its expenses",
                }[filter]
          }
        >
          {q ? "Search looks at order numbers and product names within the selected dates." : null}
        </Empty>
      ) : (
        <div
          className={cn(
            "table-pane @container/table transition-opacity duration-200",
            waiting && "opacity-45",
          )}
        >
          <table className="data-table">
            <thead>
              <tr>
                <th>Order</th>
                <th className="num extra">Sales</th>
                <th className="num spare">eBay fee</th>
                <th className="num spare">Product costs</th>
                <th className="num extra">Expenses</th>
                <th className="num extra">Margin</th>
                <th className="num">Profit</th>
              </tr>
            </thead>
            <tbody>
              {result.orders.map((o) => {
                const more = o.items.length - 1
                return (
                  <tr key={o.id} data-open onClick={() => show({ kind: "order", order: o })}>
                    <td>
                      <button
                        type="button"
                        className="flex w-full max-w-96 items-center gap-3 rounded-md text-left"
                        onClick={(e) => {
                          e.stopPropagation()
                          show({ kind: "order", order: o })
                        }}
                      >
                        {!client && (
                          <span className="shrink-0 @max-[340px]/table:hidden">
                            <Logo client={data.clients.find((c) => c.id === o.client_id)} size={26} />
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block truncate font-medium">
                            {o.items[0]?.title || "Order"}
                            {more > 0 && <span className="text-ink-3"> and {more} more</span>}
                          </span>
                          <span className="block truncate text-xs text-ink-3 tabular">
                            {date(o.ordered_at)}, {o.order_ref}
                          </span>
                          <span className="narrow-only text-xs text-ink-2 tabular">
                            Sold for {gbp(o.total)}
                            {o.refund > 0 && `, ${gbp(o.refund)} refunded`}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="num extra">
                      {gbp(o.total)}
                      {o.refund > 0 && (
                        <span className="block text-xs text-ink-3">{gbp(o.refund)} refunded</span>
                      )}
                    </td>
                    <td className="num spare">{o.fee === null ? <Unknown /> : gbp(o.fee)}</td>
                    <td className="num spare">{o.cost === null ? <Unknown /> : gbp(o.cost)}</td>
                    <td
                      className="num extra [&_button[data-variant=ghost]]:-mr-3"
                      onClick={(e) => staff && e.stopPropagation()}
                    >
                      <OrderExpenses order={o} />
                    </td>
                    <td className="num extra">
                      <Share value={kept(o.profit, o.total)} />
                    </td>
                    <td className="num">
                      <Amount value={o.profit} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <Paging page={page} size={size} total={total} onPage={setPage} />
    </>
  )
}

function OrderExpenses({ order: o }: { order: Order }) {
  const { staff, show } = useApp()
  const known = o.version ? gbp((o.shipping ?? 0) + (o.packaging ?? 0) + (o.advertising ?? 0)) : undefined
  if (!staff) return known ?? <span className="text-ink-3">Unrecorded</span>
  return (
    <Button
      variant={known ? "ghost" : "outline"}
      size="xs"
      className={cn("tabular", known && "text-ink")}
      aria-label={
        known ? `Expenses ${known}, change them for ${o.order_ref}` : `Add expenses to ${o.order_ref}`
      }
      onClick={() => show({ kind: "expenses", order: o })}
    >
      {known ?? "Add"}
      {known && <Pencil className="text-ink-3" />}
    </Button>
  )
}

function ByProduct({ tabs }: { tabs: React.ReactNode }) {
  const { data, staff, client, show, partial } = useApp()
  const [q, search] = useState("")
  const [page, setPage] = useState(1)
  const text = q.trim().toLowerCase()
  const sold = data.dashboard!.products.filter((p) => p.orders > 0)
  const { sorted, head } = useSort<Product, "title" | "units" | "sales" | "margin" | "profit">(
    sold.filter((p) => (p.title + " " + p.sku).toLowerCase().includes(text)),
    {
      title: (p) => p.title,
      units: (p) => p.units,
      sales: (p) => p.allocatedSales,
      margin: (p) => margin(p),
      profit: (p) => p.profit,
    },
    { key: "profit", down: false },
  )
  const now = Math.min(page, Math.ceil(sorted.length / size) || 1)
  const owners = new Map(data.clients.map((c) => [c.id, c]))
  return (
    <>
      <div className={bar}>
        {tabs}
        <SearchField
          value={q}
          onChange={(v) => {
            search(v)
            setPage(1)
          }}
          placeholder="Product or SKU"
          className="ml-auto w-full sm:w-64"
        />
      </div>
      {sorted.length ? (
        <div className={cn("table-pane @container/table transition-opacity", partial && "opacity-70")}>
          <table className="data-table">
            <thead>
              <tr>
                {head("title", "Product")}
                {head("units", "Sold", { num: true, className: "spare" })}
                {head("sales", "Share of sales", { num: true, className: "extra" })}
                <th className="num extra">Unit cost</th>
                {head("margin", "Margin", { num: true, className: "extra" })}
                {head("profit", "Profit", { num: true })}
                <th className="extra">
                  <span className="sr-only">Break-even price</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.slice((now - 1) * size, now * size).map((p) => (
                <tr key={productKey(p)}>
                  <td>
                    <span className="flex items-center gap-3">
                      {!client && (
                        <span className="shrink-0 @max-[340px]/table:hidden">
                          <Logo client={owners.get(p.clientId)} size={26} />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="line-clamp-2 font-medium">{p.title}</span>
                        <span className="block text-xs text-ink-3">{p.sku || "No SKU"}</span>
                        {staff && (
                          <span className="narrow-only mt-1 [&_button[data-variant=ghost]]:-ml-3">
                            <CostButton product={p} named />
                          </span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className="num spare">{num(p.units)}</td>
                  <td className="num extra">{gbp(p.allocatedSales)}</td>
                  <td className="num extra [&_button[data-variant=ghost]]:-mr-3">
                    {staff ? (
                      <CostButton product={p} />
                    ) : p.unitCost === null ? (
                      <span className="text-ink-3">Not set</span>
                    ) : (
                      gbp(p.unitCost)
                    )}
                  </td>
                  <td className="num extra">
                    <Share value={margin(p)} />
                  </td>
                  <td className="num">
                    <Amount value={p.profit} />
                    {p.expensesRecorded > 0 && p.expensesRecorded < p.orders && (
                      <span className="block text-xs text-ink-3">
                        expenses for {num(p.expensesRecorded)} of {num(p.orders)}
                      </span>
                    )}
                  </td>
                  <td className="extra w-px">
                    <Tip text="Break-even price">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Break-even price for ${p.title}`}
                        onClick={() => show({ kind: "break-even", product: p })}
                      >
                        <Calculator />
                      </Button>
                    </Tip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          icon={q ? SearchX : Coins}
          title={q ? `Nothing matches “${q}”` : "No product was sold in this period"}
        />
      )}
      <Paging page={now} size={size} total={sorted.length} onPage={setPage} />
    </>
  )
}

function ByStore({ tabs }: { tabs: React.ReactNode }) {
  const { data, client } = useApp()
  const { sorted, head } = useSort(
    data.dashboard!.perStore,
    {
      name: (s) => s.name,
      sales: (s) => s.sales,
      margin: (s) => kept(s.profit, s.sales),
      profit: (s) => s.profit,
    },
    { key: "sales", down: true },
  )
  return (
    <>
      <div className={bar}>{tabs}</div>
      <div className="table-pane @container/table">
        <table className="data-table">
          <thead>
            <tr>
              {head("name", "Store")}
              {head("sales", "Sales", { num: true, className: "extra" })}
              <th className="num spare">Refunds</th>
              <th className="num spare">eBay fees</th>
              <th className="num spare">Product costs</th>
              <th className="num extra">Expenses</th>
              {head("margin", "Margin", { num: true, className: "extra" })}
              {head("profit", "Profit", { num: true })}
            </tr>
          </thead>
          <tbody>
            {sorted.map((s) => (
              <tr key={s.id}>
                <td>
                  <span className="flex items-center gap-3">
                    {!client && (
                      <span className="shrink-0 @max-[340px]/table:hidden">
                        <Logo client={data.clients.find((c) => c.id === s.clientId)} size={26} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{s.name}</span>
                      <span className="block text-xs text-ink-3">
                        {num(s.reconciled)} of {num(s.orders)} reconciled
                      </span>
                    </span>
                  </span>
                </td>
                <td className="num extra">{gbp(s.sales)}</td>
                <td className="num spare">{gbp(s.refunds)}</td>
                <td className="num spare">{s.fees === null ? <Unknown /> : gbp(s.fees)}</td>
                <td className="num spare">{s.costs === null ? <Unknown /> : gbp(s.costs)}</td>
                <td className="num extra">
                  {s.expensesRecorded ? gbp(recorded(s)) : <span className="text-ink-3">Unrecorded</span>}
                  {s.expensesRecorded > 0 && s.expensesRecorded < s.orders && (
                    <span className="block text-xs text-ink-3">
                      for {num(s.expensesRecorded)} of {num(s.orders)}
                    </span>
                  )}
                </td>
                <td className="num extra">
                  <Share value={kept(s.profit, s.sales)} />
                </td>
                <td className="num">
                  <Amount value={s.profit} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
