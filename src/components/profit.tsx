"use client"

import { useEffect, useState } from "react"
import { Calculator, ChevronLeft, ChevronRight, FileSpreadsheet, Pencil, Search } from "lucide-react"
import type { Order } from "@/lib/models"
import type { Daily, Product, Totals } from "@/reporting/types"
import { api, Box, Choice, date, Delta, Empty, Field, gbp, Menu, num, query, useApp } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs"

const loss = "var(--loss,#c3374b)"
const margin = (profit: number | null, sales: number) =>
  profit == null || sales <= 0 ? "N/A" : ((100 * profit) / sales).toFixed(1) + "%"
const value = (n?: number | null) => (n == null ? "" : (n / 100).toFixed(2))

// Parse pounds (or percent) as integer hundredths with no binary rounding.
export function hundredths(raw: string) {
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(raw.trim())) return null
  const [whole, fraction = ""] = raw.trim().split(".")
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
  return result <= 2147483647 ? result : null
}

export function breakEven(costs: number[], feeBps: number) {
  if (!costs.length || [...costs, feeBps].some((n) => !Number.isSafeInteger(n) || n < 0) || feeBps >= 10000)
    return null
  const numerator = costs.reduce((sum, n) => sum + n, 0) * 10000
  return Number.isSafeInteger(numerator) ? Math.ceil(numerator / (10000 - feeBps)) : null
}

const expenseLabels = { shipping: "Shipping", packaging: "Packaging", advertising: "Advertising" }
const expenseKeys = Object.keys(expenseLabels) as (keyof typeof expenseLabels)[]
function PriceCalculator({ product, close }: { product?: Product; close: () => void }) {
  const fields = {
    cost: "Unit cost (£)",
    shipping: "Shipping (£)",
    packaging: "Packaging (£)",
    advertising: "Advertising (£)",
    fixed: "Fixed fee (£)",
    rate: "Variable fee (%)",
  }
  const [values, set] = useState({
    cost: value(product?.unitCost),
    shipping: "0",
    packaging: "0",
    advertising: "0",
    fixed: "0",
    rate: "0",
  })
  const costs = [values.cost, values.shipping, values.packaging, values.advertising, values.fixed].map(
    (v) => hundredths(v) ?? -1,
  )
  const price = breakEven(costs, hundredths(values.rate) ?? -1)
  return (
    <Box
      title="Break-even calculator"
      close={close}
      description={
        (product ? product.title + " · " : "") +
        "Model a single sale. These figures won’t change your recorded costs."
      }
    >
      <div className="grid grid-cols-2 gap-4">
        {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
          <Field key={key} label={fields[key]}>
            <Input
              inputMode="decimal"
              maxLength={11}
              placeholder="0.00"
              value={values[key]}
              onChange={(event) => set({ ...values, [key]: event.target.value })}
            />
          </Field>
        ))}
      </div>
      <div className="rounded-xl bg-[var(--pale)] p-4" aria-live="polite">
        <div className="item">
          <span>Break-even sale price</span>
          <b className="text-xl">{gbp(price)}</b>
        </div>
        <p className="mt-2 text-xs leading-relaxed">
          {price == null
            ? "Enter each amount to two decimal places or fewer. The variable fee must be below 100%."
            : "Costs plus the fixed fee, divided by the share of the sale you keep. Rounded up to the next penny."}
        </p>
      </div>
      <p className="muted text-xs">
        Use your actual fee rate. This estimate excludes taxes, returns and overheads.
      </p>
    </Box>
  )
}

function Expenses({ order, close }: { order: Order; close: () => void }) {
  const { busy, mutate } = useApp()
  const [amounts, set] = useState({
    shipping: value(order.shipping),
    packaging: value(order.packaging),
    advertising: value(order.advertising),
  })
  const [shipping, packaging, advertising] = expenseKeys.map((k) => hundredths(amounts[k]))
  const valid = shipping != null && packaging != null && advertising != null
  return (
    <Box
      title="Order expenses"
      close={close}
      description={order.order_ref + " · " + date(order.ordered_at, true)}
    >
      <form
        className="flow"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!valid || busy) return
          if (
            await mutate(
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
              "Order expenses saved",
            )
          )
            close()
        }}
      >
        <p className="muted text-sm">
          Enter what you paid for this order, excluding amounts already in eBay fees or product costs. Use 0
          to confirm no expense.
        </p>
        {expenseKeys.map((key) => (
          <Field key={key} label={expenseLabels[key] + " (£)"}>
            <Input
              inputMode="decimal"
              value={amounts[key]}
              placeholder="Unrecorded"
              required
              maxLength={11}
              aria-invalid={!!amounts[key] && hundredths(amounts[key]) == null}
              onChange={(event) => set({ ...amounts, [key]: event.target.value })}
            />
          </Field>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => set({ shipping: "0", packaging: "0", advertising: "0" })}
          >
            Set all to £0
          </Button>
          <Button disabled={!valid || busy}>Save expenses</Button>
        </div>
      </form>
    </Box>
  )
}

function ProfitValue({ amount }: { amount: number | null }) {
  return amount == null ? (
    <span className="muted">Incomplete</span>
  ) : (
    <b style={{ color: amount < 0 ? loss : undefined }}>{gbp(amount)}</b>
  )
}

const metrics = { profit: "Daily profit (£)", margin: "Daily margin (%)" }
type Metric = keyof typeof metrics

export function trendSeries(daily: Pick<Daily, "sales" | "profit">[], metric: Metric) {
  const points = daily.map(({ profit, sales }) =>
    metric === "profit" ? profit : profit == null || sales <= 0 ? null : (100 * profit) / sales,
  )
  const values = points.filter((n) => n != null)
  const high = Math.max(...values, 0),
    low = Math.min(...values, 0)
  const span = high - low
  const baseline = span ? (100 * high) / span : 50
  const format = (n: number | null) => (n == null ? "N/A" : metric === "profit" ? gbp(n) : n.toFixed(1) + "%")
  return { points, high, low, span, baseline, format, empty: values.length === 0 }
}

function Trend({ daily }: { daily: Daily[] }) {
  const [hover, select] = useState<number | null>(null)
  const [metric, setMetric] = useState<Metric>("profit")
  const { points, high, low, span, baseline, format, empty } = trendSeries(daily, metric)
  const active = hover ?? daily.length - 1
  const label = daily[active] ? date(daily[active].date, true) + " · " + format(points[active]) : "N/A"
  return (
    <div className="mt-auto pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div role="group" aria-label="Trend metric" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {(Object.keys(metrics) as Metric[]).map((key) => (
            <Button
              key={key}
              size="xs"
              variant={metric === key ? "outline" : "ghost"}
              aria-pressed={metric === key}
              onClick={() => setMetric(key)}
            >
              {metrics[key]}
            </Button>
          ))}
        </div>
        <span aria-live="polite">{label}</span>
      </div>
      {empty ? (
        <Empty>
          {metric === "margin"
            ? "Daily margin needs sales above £0 and reconciled profit."
            : "Daily profit appears when fees and product costs are reconciled."}
        </Empty>
      ) : (
        <>
          <div className="my-3 grid grid-cols-[auto_minmax(0,1fr)] gap-2">
            <div className="muted flex h-32 flex-col justify-between text-[11px] leading-none" aria-hidden>
              {span > 0 ? (
                <>
                  <span>{format(high)}</span>
                  <span>{format(low)}</span>
                </>
              ) : (
                <span className="my-auto">{format(0)}</span>
              )}
            </div>
            <div
              className="relative flex h-32 items-stretch focus-within:ring-2 focus-within:ring-primary"
              style={{ gap: daily.length > 120 ? 0 : daily.length > 45 ? 1 : 3 }}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                select(
                  Math.min(
                    daily.length - 1,
                    Math.max(0, Math.floor((daily.length * (e.clientX - rect.left)) / rect.width)),
                  ),
                )
              }}
              onPointerLeave={() => select(null)}
            >
              <div className="absolute inset-x-0 border-t" style={{ top: baseline + "%" }} />
              {points.map((point, i) => {
                const height = point == null || !span ? 0 : (100 * Math.abs(point)) / span
                const start = point == null || point <= 0 ? baseline : baseline - height
                return (
                  <div
                    key={daily[i].date}
                    aria-hidden
                    className="relative min-w-0 flex-1"
                    style={{ opacity: hover == null || active === i ? 1 : 0.52 }}
                  >
                    <div
                      className="absolute inset-x-0 mx-auto max-w-9 rounded-[3px]"
                      style={{
                        top: point == null ? 0 : `min(${start}%, calc(100% - 2px))`,
                        height: point == null ? "100%" : `max(2px, ${height}%)`,
                        background:
                          point == null
                            ? "repeating-linear-gradient(135deg,var(--border) 0 2px,transparent 2px 6px)"
                            : point < 0
                              ? loss
                              : point === 0
                                ? "var(--muted)"
                                : "var(--primary)",
                      }}
                    />
                  </div>
                )
              })}
              <input
                type="range"
                className="absolute inset-0 h-full w-full cursor-crosshair opacity-0"
                aria-label={metric === "profit" ? "Explore daily profit" : "Explore daily margin"}
                aria-valuetext={label}
                min={0}
                max={daily.length - 1}
                value={active}
                onChange={(e) => select(e.target.valueAsNumber)}
                onBlur={() => select(null)}
              />
            </div>
          </div>
          <div className="muted flex justify-between text-xs">
            <span>{date(daily[0].date)}</span>
            {points.includes(null) && <span>Striped days are N/A</span>}
            {daily.length > 1 && <span>{date(daily.at(-1)!.date)}</span>}
          </div>
        </>
      )}
    </div>
  )
}

function Breakdown({ totals: t }: { totals: Totals }) {
  const entries = [
    ["Gross sales", t.sales],
    ["Refunds", t.refunds],
    ["eBay fees", t.fees],
    ["Product costs", t.costs],
    ...expenseKeys.map((k) => [expenseLabels[k], t.expensesRecorded ? t[k] : null] as const),
  ] as const
  return (
    <section className="panel flex flex-col gap-3 p-5">
      <h2>Profit breakdown</h2>
      <dl className="grid gap-2 text-[13px]">
        {entries.map(([label, amount]) => (
          <div key={label} className="item">
            <dt className="muted">{label}</dt>
            <dd className="font-medium">{gbp(amount)}</dd>
          </div>
        ))}
        <div className="item border-t pt-3">
          <dt>Profit after recorded costs</dt>
          <dd>
            <ProfitValue amount={t.profit} />
          </dd>
        </div>
      </dl>
      <p className="muted text-xs leading-relaxed">
        Expenses recorded for {num(t.expensesRecorded)} of {num(t.orders)} orders. Unrecorded expenses,
        overheads and tax adjustments are excluded.
      </p>
    </section>
  )
}

function Pager({ page, count, set }: { page: number; count: number; set: (page: number) => void }) {
  if (count <= 20 && page === 1) return null
  return (
    <div className="pagination">
      <span>
        Page {page} of {num(Math.ceil(count / 20))}
      </span>
      <Button size="sm" variant="outline" disabled={page === 1} onClick={() => set(page - 1)}>
        <ChevronLeft />
        Previous
      </Button>
      <Button size="sm" variant="outline" disabled={page * 20 >= count} onClick={() => set(page + 1)}>
        Next
        <ChevronRight />
      </Button>
    </div>
  )
}

function SearchField({
  term,
  change,
  placeholder,
}: {
  term: string
  change: (value: string) => void
  placeholder: string
}) {
  return (
    <div className="inline-search">
      <Search size={15} />
      <Input
        value={term}
        maxLength={96}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => change(e.target.value)}
      />
    </div>
  )
}

function OrderTable() {
  const { data, staff, scope, show, attention } = useApp()
  const [editing, edit] = useState<Order>()
  const [page, setPage] = useState(1)
  const [term, search] = useState("")
  const filters = { all: "All sales", loss: "Losses", pending: "Incomplete", unrecorded: "Expenses missing" }
  const [profit, filter] = useState<keyof typeof filters>(attention ? "loss" : "all")
  const [result, setResult] = useState<{ orders: Order[]; total: number }>()
  const [error, setError] = useState("")
  const params = query({ ...scope, page, profit, q: term })
  useEffect(() => {
    let active = true
    setResult(undefined)
    setError("")
    const timer = setTimeout(
      () =>
        api<{ orders: Order[]; total: number }>("/api/platform/orders?" + params)
          .then((r) => {
            if (active) {
              if (page > 1 && !r.orders.length) setPage(Math.max(1, Math.ceil(r.total / 20)))
              else setResult(r)
            }
          })
          .catch((e) => {
            if (active) setError(e.message)
          }),
      term ? 220 : 0,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [data, params, term, page])
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 px-5 pb-4">
        <Menu label={filters[profit]}>
          {(Object.keys(filters) as (keyof typeof filters)[]).map((key) => (
            <Choice
              key={key}
              active={profit === key}
              onClick={() => {
                filter(key)
                setPage(1)
              }}
            >
              {filters[key]}
            </Choice>
          ))}
        </Menu>
        <SearchField
          term={term}
          change={(v) => {
            search(v)
            setPage(1)
          }}
          placeholder="Order ID or product"
        />
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Store</th>
              <th>Sales</th>
              <th>Fees</th>
              <th>Product costs</th>
              <th>Expenses</th>
              <th>Margin</th>
              <th>Profit</th>
            </tr>
          </thead>
          <tbody>
            {result?.orders.map((o) => {
              const expenses = o.version ? gbp(o.shipping! + o.packaging! + o.advertising!) : "Unrecorded"
              return (
                <tr key={o.id}>
                  <td data-label="Order">
                    <button className="link" onClick={() => show({ kind: "order", order: o })}>
                      {o.order_ref}
                    </button>
                    <small>{date(o.ordered_at)}</small>
                  </td>
                  <td data-label="Store">{data.stores.find((s) => s.id === o.store_id)?.name}</td>
                  <td data-label="Sales">
                    {gbp(o.total)}
                    {!!o.refund && <small>{gbp(o.refund)} refunded</small>}
                  </td>
                  <td data-label="Fees">{gbp(o.fee)}</td>
                  <td data-label="Product costs">{gbp(o.cost)}</td>
                  <td data-label="Expenses">
                    {staff ? (
                      <button
                        className="link"
                        aria-label={"Edit expenses for " + o.order_ref}
                        onClick={() => edit(o)}
                      >
                        {o.version ? expenses : "Add expenses"}
                        <Pencil size={13} />
                      </button>
                    ) : (
                      expenses
                    )}
                  </td>
                  <td data-label="Margin">{margin(o.profit, o.total)}</td>
                  <td data-label="Profit">
                    <ProfitValue amount={o.profit} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {error ? (
          <Empty alert>{error}</Empty>
        ) : !result ? (
          <Empty>Loading orders</Empty>
        ) : (
          !result.total && <Empty>No matching orders</Empty>
        )}
      </div>
      {result && <Pager page={page} count={result.total} set={setPage} />}
      {editing && <Expenses order={editing} close={() => edit(undefined)} />}
    </>
  )
}

function ProductTable({ calculate }: { calculate: (product: Product) => void }) {
  const { data, staff, show } = useApp()
  const [term, search] = useState("")
  const [page, setPage] = useState(1)
  const [direction, sort] = useState(1)
  const rows = data
    .dashboard!.products.filter(
      (p) => p.orders > 0 && (p.title + " " + p.sku).toLowerCase().includes(term.toLowerCase()),
    )
    .sort((a, b) =>
      a.profit == null
        ? b.profit == null
          ? 0
          : 1
        : b.profit == null
          ? -1
          : direction * (a.profit - b.profit),
    )
  const current = Math.min(page, Math.ceil(rows.length / 20) || 1)
  return (
    <>
      <div className="flex flex-wrap gap-3 px-5 pb-4">
        <Menu label={direction === 1 ? "Lowest profit" : "Highest profit"}>
          {[1, -1].map((i) => (
            <Choice
              key={i}
              active={direction === i}
              onClick={() => {
                sort(i)
                setPage(1)
              }}
            >
              {i === 1 ? "Lowest profit" : "Highest profit"}
            </Choice>
          ))}
        </Menu>
        <SearchField
          term={term}
          change={(v) => {
            search(v)
            setPage(1)
          }}
          placeholder="Product or SKU"
        />
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Units</th>
              <th>Sales share</th>
              <th>Unit cost</th>
              <th>Margin</th>
              <th>Profit</th>
              <th>Pricing</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice((current - 1) * 20, current * 20).map((p) => (
              <tr key={JSON.stringify([p.storeId, p.sku, p.title])}>
                <td data-label="Product">
                  <div className="max-w-72 truncate" title={p.title}>
                    {p.title}
                  </div>
                  <small>
                    {p.sku || "No SKU"} · {data.stores.find((s) => s.id === p.storeId)?.name}
                  </small>
                </td>
                <td data-label="Units">{num(p.units)}</td>
                <td data-label="Sales share">{gbp(p.allocatedSales)}</td>
                <td data-label="Unit cost">
                  {staff ? (
                    <button className="link" onClick={() => show({ kind: "cost", product: p })}>
                      {p.unitCost == null ? "Add cost" : gbp(p.unitCost)}
                      <Pencil size={13} />
                    </button>
                  ) : (
                    gbp(p.unitCost)
                  )}
                </td>
                <td data-label="Margin">{margin(p.profit, p.allocatedSales)}</td>
                <td data-label="Profit">
                  <ProfitValue amount={p.profit} />
                  <small>
                    {p.expensesRecorded}/{p.orders} expensed
                  </small>
                </td>
                <td data-label="Pricing">
                  <button className="link" onClick={() => calculate(p)}>
                    Break-even
                    <ChevronRight size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>No matching product sales</Empty>}
      </div>
      <Pager page={current} count={rows.length} set={setPage} />
      <p className="muted border-t px-5 py-4 text-xs leading-relaxed">
        Product profit is allocated. We split order sales, fees, refunds and expenses by item value, or by
        quantity for free orders. Each product keeps its own cost. Orders without line items are excluded
        here.
      </p>
    </>
  )
}

function StoreTable() {
  const { data } = useApp()
  const stores = data.dashboard!.perStore
  return (
    <div className="table-area">
      <table>
        <thead>
          <tr>
            <th>Store</th>
            <th>Sales</th>
            <th>Refunds</th>
            <th>Fees</th>
            <th>Product costs</th>
            <th>Expenses</th>
            <th>Margin</th>
            <th>Profit</th>
          </tr>
        </thead>
        <tbody>
          {stores.map((s) => (
            <tr key={s.id}>
              <td data-label="Store">
                {s.name}
                <small>
                  {s.reconciled}/{s.orders} reconciled
                </small>
              </td>
              <td data-label="Sales">{gbp(s.sales)}</td>
              <td data-label="Refunds">{gbp(s.refunds)}</td>
              <td data-label="Fees">{gbp(s.fees)}</td>
              <td data-label="Product costs">{gbp(s.costs)}</td>
              <td data-label="Expenses">
                {s.expensesRecorded ? gbp(s.shipping + s.packaging + s.advertising) : "—"}
                <small>
                  {s.expensesRecorded}/{s.orders} recorded
                </small>
              </td>
              <td data-label="Margin">{margin(s.profit, s.sales)}</td>
              <td data-label="Profit">
                <ProfitValue amount={s.profit} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!stores.length && <Empty>No stores in this selection</Empty>}
    </div>
  )
}

function ProfitReport() {
  const { data, show, staff } = useApp()
  const d = data.dashboard!,
    t = d.totals
  const needsCosts =
    staff &&
    d.perStore.length > 0 &&
    (t.costed < t.orders || d.products.some((product) => product.unitCost == null))
  const [tab, setTab] = useState("Orders")
  const [calculator, calculate] = useState<Product | true>()
  return (
    <div className="stack tabular-nums">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(300px,1fr)]">
        <section className="panel flex flex-col p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>Profit trend</h2>
            <div className="flex flex-wrap gap-2">
              {needsCosts && (
                <Button size="sm" onClick={() => show({ kind: "cost-import" })}>
                  <FileSpreadsheet />
                  Import costs
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => calculate(true)}>
                <Calculator />
                Break-even calculator
              </Button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="text-3xl font-semibold tracking-tight">
              <ProfitValue amount={t.profit} />
            </span>
            {d.change.profit != null && <Delta value={d.change.profit} />}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="muted">
              Margin on sales <b>{margin(t.profit, t.sales)}</b>
            </span>
            <span className="muted">
              Prior period <b>{gbp(d.previous.profit)}</b>
            </span>
            <button className="link" onClick={() => show({ kind: "coverage" })}>
              {num(t.reconciled)} of {num(t.orders)} reconciled
              <ChevronRight size={14} />
            </button>
          </div>
          <Trend daily={d.daily} />
        </section>
        <Breakdown totals={t} />
      </div>
      <section className="panel table-panel">
        <div className="panel-title wrap">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              {["Orders", "Products", "Stores"].map((key) => (
                <TabsTrigger key={key} value={key}>
                  {key}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <span className="muted">Profit excludes unpaid and cancelled orders</span>
        </div>
        {tab === "Orders" ? (
          <OrderTable />
        ) : tab === "Stores" ? (
          <StoreTable />
        ) : (
          <ProductTable calculate={calculate} />
        )}
      </section>
      {calculator && (
        <PriceCalculator
          product={calculator === true ? undefined : calculator}
          close={() => calculate(undefined)}
        />
      )}
    </div>
  )
}

export function Profit() {
  const { scope, data, attention } = useApp()
  if (!data.dashboard) return null
  return <ProfitReport key={query({ ...scope, attention })} />
}
