"use client"
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ChartNoAxesColumn } from "lucide-react"
import type { Dashboard } from "@/reporting/types"
import { date, dateRange, gbp, num, plural, shortGbp } from "@/lib/format"
import { updated } from "@/lib/insight"
import { today } from "@/lib/models"
import { series } from "@/lib/narrow"
import { kept, rate, trendSeries, type Trend } from "@/lib/profit"
import { cn } from "@/lib/utils"
import { Delta, Empty, Figure } from "../bits"
import { useLiquid } from "../glass/liquid"
import { TableButton, useGrain } from "./controls"
import { Coverage, CoverageRoom } from "./coverage"
import { bars } from "./path"
import { ChartStage, useMorph, useStage, type Shape } from "./stage"

type Day = {
  date: string
  end: string
  days: number
  /** Pence, or hundredths of a percent. Whole numbers keep the axis on round steps. */
  value: number | null
  profit: number | null
  previous: number | null
  sales: number | null
  orders: number | null
}
const names: Record<Trend, string> = { profit: "Profit", margin: "Margin" }
const amount = { profit: gbp, margin: (n: number) => rate(n / 100) }
const missing = (p: Day, trend: Trend) =>
  p.sales === null ? "Not known" : trend === "margin" && p.sales <= 0 ? "No sales" : "Incomplete"

/** Profit or margin over time. Losses hang below the line, and days still waiting for a fee or a cost are hatched. */
function Bars({
  points,
  trend,
  ongoing,
  height,
}: {
  points: Day[]
  trend: Trend
  ongoing: boolean
  height: number
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const values = useMemo(() => points.map((p) => p.value), [points])
  const stage = useStage({ points, values, height, slots: true })
  const { svg, width, frame, share, pad, inner } = stage
  const slot = inner.w / points.length
  const breadth = Math.max(1.5, Math.min(24, slot > 6 ? Math.min(slot * 0.64, slot - 2) : slot * 0.72))
  const current = useRef({ frame, breadth })
  current.current = { frame, breadth }
  const target = useMemo<Shape>(() => ({ main: values.map(share) }), [values])
  const paint = useCallback(
    (shape: Shape) => {
      const { frame, breadth } = current.current
      const { up, down } = bars(shape.main, frame, breadth)
      svg.current?.querySelector('[data-path="up"]')?.setAttribute("d", up)
      svg.current?.querySelector('[data-path="down"]')?.setAttribute("d", down)
    },
    [svg],
  )
  const shown = useMorph(target, paint)
  useLayoutEffect(() => {
    if (shown.current && width) paint(shown.current)
  }, [width, height, breadth, paint, shown])
  const at = stage.at === null ? undefined : points[stage.at]
  const said = at && (at.value === null ? missing(at, trend) : amount[trend](at.value))
  return (
    <ChartStage
      stage={stage}
      label={names[trend]}
      axis={trend === "profit" ? shortGbp : (n) => n / 100 + "%"}
      said={at && `${dateRange(at.date, at.end)}: ${said}`}
      tip={
        at && (
          <>
            <p className="text-xs text-ink-2">
              {dateRange(at.date, at.end)}
              {ongoing && stage.at === points.length - 1 && " so far"}
            </p>
            <p className={cn("figure mt-0.5 text-xl", at.value !== null && at.value < 0 && "text-bad")}>
              {said}
            </p>
            {at.sales !== null && (
              <p className="mt-0.5 text-xs text-ink-2">
                {at.orders
                  ? trend === "profit"
                    ? `from ${gbp(at.sales)} in sales`
                    : `${at.profit === null ? "Profit incomplete" : gbp(at.profit)} from ${gbp(at.sales)}`
                  : "No orders"}
              </p>
            )}
            {trend === "profit" && at.previous !== null && (
              <p className="text-xs text-ink-2">{gbp(at.previous)} previously</p>
            )}
          </>
        )
      }
    >
      <defs>
        <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="2" height="6" className="hatch" />
        </pattern>
      </defs>
      {stage.at !== null && (
        <rect
          x={frame.x(stage.at) - slot / 2}
          y={pad.top}
          width={slot}
          height={inner.h}
          rx={Math.min(6, slot / 3)}
          className="bar-slot"
        />
      )}
      {points.map(
        (p, i) =>
          p.value === null &&
          p.sales !== 0 && (
            <rect
              key={p.date}
              x={frame.x(i) - breadth / 2}
              y={pad.top}
              width={breadth}
              height={inner.h}
              rx={Math.min(4, breadth / 2)}
              fill={`url(#${id})`}
            />
          ),
      )}
      <g className="unveil">
        <path data-path="up" className="bar-up" />
        <path data-path="down" className="bar-down" />
      </g>
    </ChartStage>
  )
}

export function ProfitTrend({
  d,
  days,
  end,
  until = null,
  partial = false,
}: {
  d: Dashboard
  days: number
  end: string
  /** The last day with figures, for a shop whose connection has expired. */
  until?: string | null
  partial?: boolean
}) {
  const [trend, setTrend] = useState<Trend>("profit")
  const [table, setTable] = useState(false)
  const { size, picker } = useGrain(d.daily, days)
  const { track, bead } = useLiquid(trend)
  const points = useMemo(() => {
    const [profit, sales, orders] = (["profit", "sales", "orders"] as const).map((m) =>
      series(d.daily, m, size, until),
    )
    const { points: values } = trendSeries(
      profit.map((p, i) => ({ profit: p.value, sales: sales[i].value ?? 0 })),
      trend,
    )
    return profit.map<Day>(({ value, parts: _parts, ...p }, i) => ({
      ...p,
      profit: value,
      value: values[i] === null ? null : trend === "margin" ? Math.round(values[i] * 100) : values[i],
      sales: sales[i].value,
      orders: orders[i].value,
    }))
  }, [d, trend, size, until])
  const { totals, previous } = d
  const margin = kept(totals.profit, totals.sales)
  const before = kept(previous.profit, previous.sales)
  const last = points.at(-1)
  const waiting = points.some((p) => p.value === null && p.sales)
  const losses = points.some((p) => p.value !== null && p.value < 0)
  return (
    <section className="sheet performance flex flex-col" aria-busy={partial} aria-label="Profit over time">
      <div
        ref={track}
        role="group"
        aria-label="Measure"
        className="measures"
        style={{ "--measures": 2 } as React.CSSProperties}
      >
        {bead}
        {(["profit", "margin"] as const).map((key) => {
          const value = key === "profit" ? totals.profit : margin
          return (
            <div key={key} data-bead={key} className="measure @container/measure">
              <button
                type="button"
                aria-pressed={trend === key}
                onClick={() => setTrend(key)}
                className="measure-button"
              >
                <span className="text-sm text-ink-2">
                  {key === "profit" ? "Profit after recorded costs" : "Margin on sales"}
                </span>
                <span className="measure-figure text-3xl">
                  <Figure
                    value={value}
                    kind={key === "profit" ? "money" : "percent"}
                    digits={key === "profit" ? 0 : 1}
                    className={cn(value === null && "text-xl", value !== null && value < 0 && "text-bad")}
                  />
                </span>
                {totals.profit === null ? (
                  key === "profit" && <CoverageRoom />
                ) : key === "profit" ? (
                  <Delta value={d.change.profit} />
                ) : (
                  <Delta points value={margin === null || before === null ? null : margin - before} />
                )}
              </button>
              {key === "profit" && <Coverage d={d} />}
            </div>
          )
        })}
      </div>
      <div className="chart-bar">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-2">
          {points.some((p) => p.value !== null && p.value >= 0) && (
            <span className="flex items-center gap-1.5">
              <i className="size-2.5 rounded-[3px] bg-(--brand-mark)" />
              {names[trend]}
            </span>
          )}
          {losses && (
            <span className="flex items-center gap-1.5">
              <i className="size-2.5 rounded-[3px] bg-bad" />
              Loss
            </span>
          )}
          {waiting && (
            <span className="flex items-center gap-1.5">
              <i className="split-key split-unknown" />
              Not complete yet
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {picker}
          <TableButton on={table} onChange={setTable} />
        </div>
      </div>
      <div
        className={cn(
          "flex flex-1 flex-col px-3 pb-4 transition-opacity duration-300 sm:px-5",
          partial && "pointer-events-none opacity-30",
        )}
      >
        {table ? (
          <div
            className="@container/table scroll-quiet scroll-fade h-[268px] flex-1 overflow-auto rounded-md"
            role="region"
            aria-label="Profit by date"
            tabIndex={0}
          >
            <table className="data-table">
              <caption className="sr-only">Sales, profit and margin by date</caption>
              <thead>
                <tr>
                  <th>{size === 1 ? "Date" : "Week"}</th>
                  <th className="num">Sales</th>
                  <th className="num">Profit</th>
                  <th className="num">Margin</th>
                </tr>
              </thead>
              <tbody>
                {[...points].reverse().map((p) => (
                  <tr key={p.date}>
                    <td>{dateRange(p.date, p.end)}</td>
                    <td className="num">{gbp(p.sales)}</td>
                    <td className={cn("num", p.profit !== null && p.profit < 0 && "text-bad")}>
                      {p.profit === null ? missing(p, "profit") : gbp(p.profit)}
                    </td>
                    <td className="num text-ink-2">{rate(kept(p.profit, p.sales ?? 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : points.every((p) => p.value === null) ? (
          <Empty
            icon={ChartNoAxesColumn}
            title={totals.orders ? "No complete days yet" : "Nothing was sold in this period"}
            className="min-h-[268px] flex-1 content-center"
          >
            {totals.orders > 0 &&
              (trend === "margin"
                ? "Margin needs a day with sales whose fees and product costs are all known."
                : "A day appears once every order in it has its eBay fee and product cost.")}
          </Empty>
        ) : (
          <Bars
            points={points}
            trend={trend}
            ongoing={end === today() || (!!last && last.days < size)}
            height={268}
          />
        )}
        <footer className="mt-1.5 flex flex-wrap justify-between gap-x-6 gap-y-1 px-1 text-xs text-ink-3">
          {until && until < end ? (
            <p>Figures stop at {date(until)}, when eBay access expired. Later days are unknown, not zero.</p>
          ) : (
            <p>{updated(d.perStore)}</p>
          )}
          {totals.orders > 0 && (
            <p>
              {num(totals.reconciled)} of {plural(totals.orders, "order")} reconciled
            </p>
          )}
        </footer>
      </div>
    </section>
  )
}
