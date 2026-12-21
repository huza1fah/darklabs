"use client"
import { useId, useState } from "react"
import {
  ArrowRight,
  ChevronRight,
  PoundSterling,
  ShoppingBag,
  Wallet,
  ChartNoAxesCombined,
  Info,
  ArrowUpRight,
  RefreshCw,
  ArrowDownUp,
  PackageOpen,
} from "lucide-react"
import type { Daily, Dashboard } from "@/reporting/types"
import {
  Choice,
  Delta,
  Empty,
  Logo,
  Menu,
  Status,
  Tip,
  date,
  gbp,
  num,
  relative,
  storeState,
  useApp,
} from "./shared"
import { NumberTicker } from "./fancy/basic-number-ticker"
import { period } from "@/reporting/period"
import { Popover, PopoverTrigger, PopoverContent } from "./ui/popover"
import { Button } from "./ui/button"

const series = [
  { key: "sales", title: "Total sales", Icon: PoundSterling, color: "var(--primary)" },
  { key: "orders", title: "Total orders", Icon: ShoppingBag, color: "#169c85" },
  { key: "profit", title: "Net profit", Icon: Wallet, color: "#3785ec" },
  { key: "aov", title: "Avg. order value", Icon: ChartNoAxesCombined, color: "#f0913b" },
] as const
const palette = ["var(--primary)", "#20b7a1", "#ffa556", "#4e8df0", "#ec6e93", "#576074"]
function line(values: number[], low: number, high: number, w: number, h: number) {
  const points = values.map((v, i) => [
    (w * i) / (values.length - 1 || 1),
    h - ((v - low) * h) / (high - low || 1),
  ])
  if (points.length === 1) return "M0," + points[0][1] + "H" + w
  return points
    .map(([x, y], i) => {
      if (!i) return "M" + x + "," + y
      const [a, b] = points[i - 1],
        dx = (x - a) * 0.34
      const prev = points[i - 2]?.[1] ?? b,
        next = points[i + 1]?.[1] ?? y
      const slope = (u: number, v: number) =>
        u * v <= 0
          ? 0
          : Math.sign(u) * Math.min(Math.abs((u + v) * 0.17), Math.min(Math.abs(u), Math.abs(v)) * 0.6)
      return (
        "C" +
        (a + dx) +
        "," +
        (b + slope(b - prev, y - b)) +
        " " +
        (x - dx) +
        "," +
        (y - slope(y - b, next - y)) +
        " " +
        x +
        "," +
        y
      )
    })
    .join(" ")
}
function Spark({ values, color }: { values: (number | null)[]; color: string }) {
  const id = useId().replaceAll(":", ""),
    raw = values.map((n) => n ?? 0)
  const step = Math.max(1, Math.floor(raw.length / 16)),
    v = raw
      .filter((_, i) => i % step === 0)
      .map(
        (_, i) =>
          raw.slice(i * step, (i + 1) * step).reduce((a, b) => a + b, 0) /
          raw.slice(i * step, (i + 1) * step).length,
      )
  const d = line(v, Math.min(...v), Math.max(...v), 100, 32)
  if (!v.length || values.some((n) => n == null)) return null
  return (
    <svg aria-hidden className="spark" viewBox="0 -2 100 43" preserveAspectRatio="none">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity=".20" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + "L100 41H0Z"} fill={"url(#" + id + ")"} />
      <path
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
        d={d}
      />
    </svg>
  )
}
export function Metrics({ d }: { d: Dashboard }) {
  const { show, scope } = useApp()
  const range = period(scope.start, scope.end)
  const label = (start: string, end: string) =>
    start === end
      ? date(start, true)
      : date(start, start.slice(0, 4) !== end.slice(0, 4)) + " – " + date(end, true)
  return (
    <div className="metrics">
      {series.map(({ key, title, Icon, color }) => {
        const value = d.totals[key]
        const previous = d.previous[key]
        const format = key === "orders" ? num : gbp
        return (
          <article
            className="panel metric"
            key={key}
            style={{ "--metric-color": color } as React.CSSProperties}
          >
            <div className="metric-label">
              <span style={{ color, background: "color-mix(in srgb," + color + " 12%,var(--background))" }}>
                <Icon size={16} />
              </span>
              {title}
              {key === "profit" && (
                <Tip text="Sales less refunds, fees, product costs and recorded shipping, packaging and advertising. View coverage.">
                  <button aria-label="View profit coverage" onClick={() => show({ kind: "coverage" })}>
                    <Info size={14} />
                  </button>
                </Tip>
              )}
            </div>
            <strong>
              {value === null ? (
                "Incomplete"
              ) : (
                <NumberTicker
                  key={[scope.agencyId, scope.clientId, scope.storeId].join("/")}
                  target={value}
                  format={format}
                />
              )}
            </strong>
            <div className="metric-foot">
              {value === null || previous === null ? (
                <Delta value={null} />
              ) : (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="compare-metric"
                      aria-label={"Compare " + title.toLowerCase()}
                    >
                      <Delta value={d.change[key]} />
                      <ChevronRight aria-hidden size={13} />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="metric-comparison"
                    sideOffset={9}
                    collisionPadding={12}
                    align="start"
                    aria-label={title + " comparison"}
                  >
                    <h3>{title}</h3>
                    <dl>
                      <div>
                        <dt>{label(range.start, range.end)}</dt>
                        <dd>{format(value)}</dd>
                      </div>
                      <div>
                        <dt>{label(range.previousStart, range.previousEnd)}</dt>
                        <dd>{format(previous)}</dd>
                      </div>
                      <div>
                        <dt>Change</dt>
                        <dd>
                          {value > previous ? "+" : ""}
                          {format(value - previous)}
                        </dd>
                      </div>
                    </dl>
                  </PopoverContent>
                </Popover>
              )}
              {value !== null && d.change[key] !== null && (
                <Spark values={d.daily.map((day) => day[key])} color={color} />
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}

function bucket(days: Daily[], size: number) {
  const items: { date: string; end: string; sales: number; previousSales: number }[] = []
  for (let i = 0; i < days.length; i += size) {
    const group = days.slice(i, i + size)
    items.push({
      date: group[0].date,
      end: group.at(-1)!.date,
      sales: group.reduce((s, v) => s + v.sales, 0),
      previousSales: group.reduce((s, v) => s + v.previousSales, 0),
    })
  }
  return items
}

function AxisChart({ d }: { d: Dashboard }) {
  const [size, setSize] = useState(1),
    [hover, setHover] = useState<number | null>(null),
    [compare, setCompare] = useState(true)
  const points = bucket(d.daily, size),
    sales = points.map((p) => p.sales),
    prev = points.map((p) => p.previousSales)
  const max = Math.max(100, ...sales, ...(compare ? prev : []))
  const scale = 10 ** Math.floor(Math.log10(max / 4))
  const unit = ([1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => x * scale >= max / 4) || 10) * scale
  const high = unit * 4
  const current = line(sales, 0, high, 640, 200),
    previous = line(prev, 0, high, 640, 200)
  const selected = hover == null ? undefined : points[hover]
  const pct = hover === null ? 0 : points.length === 1 ? 50 : (hover * 100) / (points.length - 1)
  const markCount = Math.min(points.length, 7)
  const ticks = Array.from({ length: markCount }, (_, i) =>
    Math.round((i * (points.length - 1)) / (markCount - 1 || 1)),
  )
  const axis = (v: number) =>
    v >= 100000 ? "£" + Number((v / 100000).toFixed(2)) + "k" : gbp(v, v % 100 ? 2 : 0)
  return (
    <section className="panel chart-panel">
      <div className="panel-title">
        <h2>Sales performance</h2>
        <Menu label={size === 1 ? "Daily" : size === 7 ? "Weekly" : "30 days"} small>
          {[1, 7, 30].map((n) => (
            <Choice
              key={n}
              active={size === n}
              onClick={() => {
                setSize(n)
                setHover(null)
              }}
            >
              {n === 1 ? "Daily" : n === 7 ? "Weekly" : "30 days"}
            </Choice>
          ))}
        </Menu>
      </div>
      <div className="legend">
        <span>
          <i />
          Current period
        </span>
        <button
          aria-pressed={compare}
          onClick={() => setCompare(!compare)}
          className={compare ? "" : "opacity-45 line-through"}
        >
          <i />
          Previous period
        </button>
      </div>
      <div
        className="plot"
        role="img"
        aria-label={
          "Sales performance. Total " +
          gbp(d.totals.sales) +
          " versus " +
          gbp(d.previous.sales) +
          " in the previous period."
        }
      >
        {[4, 3, 2, 1, 0].map((n) => (
          <div key={n} className="gridline" style={{ top: (4 - n) * 25 + "%" }}>
            <span>{axis(n * unit)}</span>
          </div>
        ))}
        <svg viewBox="0 0 640 200" preserveAspectRatio="none">
          <defs>
            <linearGradient id="sales-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--primary)" stopOpacity=".20" />
              <stop offset="100%" stopColor="var(--primary)" stopOpacity=".008" />
            </linearGradient>
          </defs>
          <path d={current + " L640 200H0Z"} fill="url(#sales-fill)" />
          {compare && (
            <path
              d={previous}
              fill="none"
              stroke="#afb4c7"
              strokeWidth="1.9"
              strokeDasharray="5 5"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path
            d={current}
            fill="none"
            stroke="var(--primary)"
            strokeWidth="2.75"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div
          className="plot-overlay"
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setHover(
              Math.min(
                points.length - 1,
                Math.max(0, Math.round(((e.clientX - r.left) * (points.length - 1)) / r.width)),
              ),
            )
          }}
          onPointerLeave={() => setHover(null)}
        />
        {ticks.map((i, j) => (
          <span
            className={"date-tick tick-" + j}
            key={i}
            style={{ left: (points.length > 1 ? (100 * i) / (points.length - 1) : 50) + "%" }}
          >
            {date(points[i].date)}
          </span>
        ))}
        {selected && (
          <div className="crosshair" style={{ left: pct + "%" }}>
            <i style={{ bottom: (100 * selected.sales) / high + "%" }} />
            <div className="point-tip" style={pct > 55 ? { right: 10 } : { left: 10 }}>
              <b>
                {date(selected.date)}
                {selected.end !== selected.date ? " – " + date(selected.end) : ""}
              </b>
              <span>
                Sales <b>{gbp(selected.sales)}</b>
              </span>
              {compare && (
                <span>
                  Previous <b>{gbp(selected.previousSales)}</b>
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
function Breakdown({ d }: { d: Dashboard }) {
  const { client, route } = useApp()
  const byStore = client && d.perStore.length > 1
  const byProduct = client && !byStore
  const segments = byProduct
    ? d.products.map((p) => ({ id: p.sku, name: p.title, sales: p.sales }))
    : byStore
      ? d.perStore
      : d.perClient
  const ranked = [...segments].filter((s) => s.sales > 0).sort((a, b) => b.sales - a.sales)
  const total = ranked.reduce((a, b) => a + b.sales, 0)
  const rows =
    ranked.length > 4
      ? [
          ...ranked.slice(0, 3),
          { id: "", name: "Other", sales: ranked.slice(3).reduce((a, b) => a + b.sales, 0) },
        ]
      : ranked
  let offset = 0
  const [over, setOver] = useState<number | null>(null)
  const item = over == null ? undefined : rows[over]
  function go(id: string) {
    if (byProduct) route("Products")
    else if (id) route("Overview", byStore ? { storeId: id } : { clientId: id, storeId: "" })
    else route(byStore ? "Stores" : "Clients")
  }
  return (
    <section className="panel breakdown">
      <div className="panel-title">
        <h2>Sales by {byProduct ? "product" : byStore ? "store" : "client"}</h2>
        <Tip text="View breakdown">
          <button
            className="subtle-icon"
            aria-label="View sales breakdown"
            onClick={() => route(byProduct ? "Products" : byStore ? "Stores" : "Clients")}
          >
            <ArrowUpRight size={18} />
          </button>
        </Tip>
      </div>
      {rows.length ? (
        <>
          <div className="ring-area">
            <div className="sales-ring">
              <svg viewBox="0 0 180 180" role="img" aria-label="Share of sales">
                {rows.map(({ id, sales }, i) => {
                  const length = (sales / total) * 100,
                    start = offset,
                    gap = rows.length === 1 ? 0 : Math.min(0.65, length * 0.2)
                  offset += length
                  return (
                    <circle
                      key={id + i}
                      cx="90"
                      cy="90"
                      r="77"
                      pathLength="100"
                      fill="none"
                      stroke={palette[i]}
                      strokeWidth={over === i ? 23 : 20}
                      strokeDasharray={length - gap + " " + (100 - length + gap)}
                      strokeDashoffset={-start - gap / 2}
                      transform="rotate(-90 90 90)"
                      opacity={item && over !== i ? 0.45 : 1}
                      onPointerEnter={() => setOver(i)}
                      onPointerLeave={() => setOver(null)}
                      onClick={() => go(id)}
                    />
                  )
                })}
              </svg>
              <div>
                <span>{item ? item.name : byProduct ? "Product sales" : "Total sales"}</span>
                <strong>{gbp(item?.sales ?? total, 0)}</strong>
              </div>
            </div>
          </div>
          <div className="slices">
            {rows.map(({ id, name, sales }, i) => (
              <button
                key={id + i}
                onPointerEnter={() => setOver(i)}
                onPointerLeave={() => setOver(null)}
                onClick={() => go(id)}
              >
                <i style={{ background: palette[i] }} />
                <span className="truncate">{name}</span>
                <b>{gbp(sales, 0)}</b>
                <small>{Math.round((sales / total) * 100)}%</small>
              </button>
            ))}
          </div>
        </>
      ) : (
        <Empty>No sales for this period</Empty>
      )}
    </section>
  )
}
export function ClientTable({ full = false }: { full?: boolean }) {
  const { data, route, show } = useApp(),
    d = data.dashboard!
  const rows = data.clients.filter((c) => !data.clientId || c.id === data.clientId)
  return (
    <section className="panel table-panel clients-table">
      <div className="panel-title">
        <h2>{full ? "Client workspaces" : "Client performance"}</h2>
        {full ? (
          <span className="muted">{rows.length} clients</span>
        ) : (
          <button className="link" onClick={() => route("Clients", { clientId: "", storeId: "" })}>
            View all clients <ArrowRight size={15} />
          </button>
        )}
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Client</th>
              <th>Connection</th>
              <th>Sales</th>
              <th>Orders</th>
              <th>Net profit</th>
              <th>Last sync</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, full ? undefined : 5).map((c) => {
              const s = data.stores.filter((s) => s.client_id === c.id),
                row = d.perClient.find((m) => m.id === c.id)
              const open = () => route("Overview", { clientId: c.id, storeId: "" })
              const editable =
                full &&
                data.role === "admin" &&
                data.internalClients &&
                !data.canInvite &&
                !c.business_confirmed &&
                !data.people.some((m) => m.client_id === c.id) &&
                !data.invitations.some((i) => i.client_id === c.id)
              return (
                <tr key={c.id} onClick={open} className="clickable">
                  <td data-label="Client">
                    <button
                      className="client-name"
                      onClick={(e) => {
                        e.stopPropagation()
                        open()
                      }}
                    >
                      <Logo client={c} size={32} />
                      <span>
                        {c.name}
                        {full && (
                          <small>
                            {[
                              c.contact_email,
                              data.portalOnly
                                ? !data.canInvite &&
                                  !data.people.some((m) => m.client_id === c.id && m.role === "owner")
                                  ? "No owner access"
                                  : ""
                                : !c.business_confirmed
                                  ? "Awaiting confirmation"
                                  : !s.length
                                    ? "Awaiting eBay"
                                    : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        )}
                      </span>
                    </button>
                  </td>
                  <td data-label="Connection">
                    <Status status={storeState(s)} />
                  </td>
                  <td data-label="Sales">
                    <span className="sales-cell">
                      {gbp(row?.sales ?? 0)}
                      {row?.change.sales != null && <Delta value={row.change.sales} />}
                    </span>
                  </td>
                  <td data-label="Orders">{num(row?.orders ?? 0)}</td>
                  <td data-label="Net profit">{gbp(row?.profit)}</td>
                  <td data-label="Last sync" className="muted">
                    {relative(row?.lastSyncedAt || s[0]?.last_synced_at || null)}
                  </td>
                  <td data-label="">
                    {editable ? (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={"Edit " + c.name}
                        onClick={(e) => {
                          e.stopPropagation()
                          show({ kind: "edit-client", client: c })
                        }}
                      >
                        Edit
                      </Button>
                    ) : (
                      <ChevronRight className="muted" size={16} />
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!rows.length && (
          <Empty>
            No clients yet.{" "}
            {data.role === "admin" && (data.canInvite || data.internalClients) && (
              <Button onClick={() => show({ kind: "client" })}>Add your first client</Button>
            )}
          </Empty>
        )}
      </div>
    </section>
  )
}
export function Overview() {
  const { data, client, route, staff, show } = useApp(),
    d = data.dashboard!
  const stores = data.stores.filter((s) => s.client_id === client?.id)
  return (
    <div className="stack">
      {client && (
        <div className="client-strip">
          <Status status={storeState(stores)} />
          <span>
            {stores.length} {stores.length === 1 ? "store" : "stores"}
          </span>
          <span>
            {d.totals.lastSyncedAt ? "Synced " + relative(d.totals.lastSyncedAt) : "Not yet synced"}
          </span>
          <button className="link ml-auto" onClick={() => route("Stores")}>
            View stores <ArrowRight size={14} />
          </button>
        </div>
      )}
      <Metrics d={d} />
      <div className="charts">
        <AxisChart d={d} />
        <Breakdown d={d} />
      </div>
      {!client ? (
        <ClientTable />
      ) : (
        <section className="panel">
          <div className="panel-title">
            <h2>Profit reconciliation</h2>
            <button className="link" onClick={() => show({ kind: "coverage" })}>
              View coverage <ArrowRight size={15} />
            </button>
          </div>
          <div className="totals">
            {[
              ["Sales", d.totals.sales],
              ["Refunds", d.totals.refunds],
              ["Fees", d.totals.fees],
              ["Product costs", d.totals.costs],
              ["Other expenses recorded", d.totals.shipping + d.totals.packaging + d.totals.advertising],
              ["Net profit", d.totals.profit],
            ].map(([label, v]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{v == null ? "Incomplete" : gbp(Number(v))}</b>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="actions-grid">
        <button className="panel" onClick={() => route("Orders", {}, true)}>
          <PackageOpen />
          <span>
            <strong>{d.totals.attention} orders need attention</strong>Review flagged orders in this period
          </span>
          <ChevronRight />
        </button>
        <button className="panel" onClick={() => route("Tasks")}>
          <ArrowDownUp />
          <span>
            <strong>{data.tasks.filter((t) => t.status !== "done").length} open tasks</strong>View upcoming
            deadlines
          </span>
          <ChevronRight />
        </button>
        <button className="panel" onClick={() => route("Updates")}>
          <RefreshCw />
          <span>
            <strong>{staff ? "Notes and updates" : "Client updates"}</strong>
            {data.notes.length} entries
          </span>
          <ChevronRight />
        </button>
      </div>
    </div>
  )
}
