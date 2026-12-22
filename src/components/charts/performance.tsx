"use client"
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { animate, useReducedMotion } from "motion/react"
import { ChartSpline, Table2 } from "lucide-react"
import type { Dashboard } from "@/reporting/types"
import { updated } from "@/lib/insight"
import { today, type Client } from "@/lib/models"
import { series, type Measure, type Point } from "@/lib/narrow"
import { date, dateRange, gbp, num, plural, shortGbp } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Delta, Figure, Tip, tone, useSize } from "../bits"
import { Segments, useLiquid } from "../glass/liquid"
import { Button } from "../ui/button"
import { Coverage } from "./coverage"
import { area, band, blend, line, resample, scale, type Frame, type Values } from "./path"

export const measures: Record<
  Measure,
  {
    label: string
    kind: "money" | "count"
    digits: number
    format: (n: number) => string
    axis: (n: number) => string
  }
> = {
  sales: { label: "Sales", kind: "money", digits: 0, format: gbp, axis: shortGbp },
  orders: { label: "Orders", kind: "count", digits: 0, format: num, axis: num },
  profit: { label: "Net profit", kind: "money", digits: 0, format: gbp, axis: shortGbp },
  aov: { label: "Average order", kind: "money", digits: 2, format: gbp, axis: shortGbp },
}

type Party = Pick<Client, "id" | "name" | "avatar_color">
type Shape = Record<string, Values>

/** Moves every line and band to its new values together. Nothing re-renders while it runs. */
function useMorph(target: Shape, paint: (shape: Shape) => void) {
  const shown = useRef<Shape>(null)
  const still = useReducedMotion()
  useLayoutEffect(() => {
    const before = shown.current
    if (!before || still) {
      shown.current = target
      paint(target)
      return
    }
    const from: Shape = {}
    for (const [key, values] of Object.entries(target))
      from[key] = resample(before[key] ?? values.map((v) => (v === null ? null : 0)), values.length)
    const run = animate(0, 1, {
      duration: 0.62,
      ease: [0.22, 0.9, 0.24, 1],
      onUpdate(t) {
        const next: Shape = {}
        for (const key in target) next[key] = blend(from[key], target[key], t)
        shown.current = next
        paint(next)
      },
    })
    return () => run.stop()
    // `paint` reads the current size through a ref, so only new values start a movement.
  }, [target, still])
  return shown
}

function Plot({
  points,
  measure,
  parties,
  split,
  compare,
  highlight,
  ongoing,
  unfinished,
  height,
}: {
  points: Point[]
  measure: Measure
  parties: Party[]
  split: boolean
  compare: boolean
  highlight: string | null
  /** The last point is still filling up, so its step is drawn dotted. */
  ongoing: boolean
  /** Says why, beside the date. */
  unfinished: string
  height: number
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const [box, { width }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const { format, axis, label } = measures[measure]
  const svg = useRef<SVGSVGElement>(null)
  const { ticks, bottom, top } = useMemo(
    () => scale(points.flatMap((p) => (compare ? [p.value, p.previous] : [p.value]))),
    [points, compare],
  )
  const roomy = width > 520
  const pad = { left: roomy ? 48 : 40, right: 6, top: 10, bottom: 26 }
  const inner = { w: Math.max(1, width - pad.left - pad.right), h: height - pad.top - pad.bottom }
  const frame: Frame = {
    x: (i) => pad.left + (points.length === 1 ? inner.w / 2 : (i * inner.w) / (points.length - 1)),
    y: (v) => pad.top + (1 - v) * inner.h,
    base: pad.top + (1 - (0 - bottom) / (top - bottom)) * inner.h,
  }
  const current = useRef({ frame, ongoing })
  current.current = { frame, ongoing }

  // Values are held as a share of the axis, so a change of scale moves with the line.
  const target = useMemo(() => {
    const share = (v: number | null) => (v === null ? null : (v - bottom) / (top - bottom))
    const shape: Shape = {
      main: points.map((p) => share(p.value)),
      before: points.map((p) => share(p.previous)),
    }
    const running = points.map(() => 0)
    shape["edge-0"] = running.map(share)
    parties.forEach((party, i) => {
      points.forEach((p, j) => (running[j] += p.parts[party.id] ?? 0))
      shape["edge-" + (i + 1)] = running.map(share)
    })
    return shape
  }, [points, parties, bottom, top])

  const paint = useCallback(
    (shape: Shape) => {
      const { frame, ongoing } = current.current
      const set = (name: string, d: string) =>
        svg.current?.querySelector(`[data-path="${name}"]`)?.setAttribute("d", d)
      const main = line(shape.main, frame, ongoing)
      set("main", main.body)
      set("tail", main.tail)
      set("area", area(shape.main, frame))
      set("before", line(shape.before, frame).body)
      parties.forEach((_, i) => {
        const low = shape["edge-" + i],
          high = shape["edge-" + (i + 1)]
        if (low && high) set("band-" + i, band(low, high, frame))
      })
    },
    [parties],
  )
  const shown = useMorph(target, paint)
  useLayoutEffect(() => {
    if (shown.current && width) paint(shown.current)
  }, [width, height, paint, shown])
  useEffect(() => setHover(null), [points])

  const count = Math.min(points.length, Math.max(2, Math.floor(inner.w / 96)))
  const marks = [
    ...new Set(
      Array.from({ length: count }, (_, i) => Math.round((i * (points.length - 1)) / (count - 1 || 1))),
    ),
  ]
  const at = hover === null ? undefined : points[hover]
  const x = hover === null ? 0 : frame.x(hover)
  const level = (v: number) => frame.y((v - bottom) / (top - bottom))
  const flip = x > pad.left + inner.w * 0.58
  const move = (step: number) =>
    setHover((h) => Math.min(points.length - 1, Math.max(0, (h ?? (step > 0 ? -1 : points.length)) + step)))
  const first = points[0],
    last = points.at(-1)
  return (
    <div
      ref={box}
      className="plot"
      style={{ height }}
      role="group"
      tabIndex={0}
      aria-roledescription="chart"
      aria-label={`${label} from ${first ? date(first.date) : ""} to ${last ? date(last.end) : ""}. Use the arrow keys to read each point.`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault()
          move(e.key === "ArrowRight" ? 1 : -1)
        } else if (e.key === "Escape") setHover(null)
      }}
      onBlur={() => setHover(null)}
      onPointerMove={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        const share = (e.clientX - box.left - pad.left) / inner.w
        setHover(Math.min(points.length - 1, Math.max(0, Math.round(share * (points.length - 1)))))
      }}
      onPointerLeave={() => setHover(null)}
    >
      <svg ref={svg} width={width} height={height} aria-hidden>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--series)" stopOpacity="0.26" />
            <stop offset="1" stopColor="var(--series)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={level(tick)}
              y2={level(tick)}
              className={tick === 0 ? "axis-zero" : "axis-line"}
            />
            <text x={pad.left - (roomy ? 10 : 8)} y={level(tick) + 4} textAnchor="end" className="axis-text">
              {axis(tick)}
            </text>
          </g>
        ))}
        {marks.map((i, j) => (
          <text
            key={points[i].date}
            x={frame.x(i)}
            y={height - 6}
            textAnchor={
              points.length === 1 ? "middle" : j === 0 ? "start" : j === marks.length - 1 ? "end" : "middle"
            }
            className="axis-text"
          >
            {date(points[i].date)}
          </text>
        ))}
        <g className="unveil">
          <g className="bands" data-on={split}>
            {parties.map((party, i) => (
              <path
                key={party.id}
                data-path={"band-" + i}
                className="tone"
                data-dim={!!highlight && highlight !== party.id}
                style={{ ...tone(party.avatar_color), transitionDelay: i * 45 + "ms" }}
              />
            ))}
          </g>
          <g className="total" data-on={!split}>
            <path data-path="area" fill={`url(#${id})`} />
            <path data-path="before" className="line-before" data-on={compare} />
            <path data-path="main" className="line-main" />
            <path data-path="tail" className="line-tail" />
          </g>
        </g>
        {at && (
          <g>
            <line x1={x} x2={x} y1={pad.top} y2={height - pad.bottom} className="crosshair" />
            {!split && compare && at.previous !== null && (
              <circle cx={x} cy={level(at.previous)} r="4" className="dot-before" />
            )}
            {!split && at.value !== null && <circle cx={x} cy={level(at.value)} r="5" className="dot-main" />}
          </g>
        )}
      </svg>
      {at && (
        <div
          className="plot-tip glass glass-solid"
          style={{ transform: `translate(${x}px, 0) translateX(${flip ? "calc(-100% - 14px)" : "14px"})` }}
        >
          <p className="text-xs text-ink-2">
            {dateRange(at.date, at.end)}
            {ongoing && hover === points.length - 1 && unfinished}
          </p>
          <p className="figure mt-0.5 text-xl">
            {at.value !== null ? format(at.value) : measure === "profit" ? "Incomplete" : "Not known"}
          </p>
          {split
            ? [...parties].reverse().map((party) => (
                <p key={party.id} className="mt-1 flex items-center gap-2 text-xs">
                  <i className="tone size-2 rounded-[3px] bg-(--tone)" style={tone(party.avatar_color)} />
                  <span className="text-ink-2">{party.name}</span>
                  <b className="ml-auto pl-3 font-medium tabular">{format(at.parts[party.id] ?? 0)}</b>
                </p>
              ))
            : compare && (
                <p className="mt-0.5 text-xs text-ink-2">
                  {at.previous === null ? "Incomplete" : format(at.previous)} previously
                </p>
              )}
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {at && `${dateRange(at.date, at.end)}: ${at.value === null ? "incomplete" : format(at.value)}`}
      </span>
    </div>
  )
}

export function Performance({
  d,
  clients,
  days,
  end,
  keys = ["sales", "orders", "profit", "aov"],
  until = null,
  partial = false,
  large = false,
}: {
  d: Dashboard
  clients: Client[]
  days: number
  end: string
  keys?: Measure[]
  /** The last day with figures, for a shop whose connection has expired. */
  until?: string | null
  partial?: boolean
  large?: boolean
}) {
  const [measure, setMeasure] = useState<Measure>(keys[0])
  const [wanted, setWanted] = useState<"total" | "clients">("total")
  const [compare, setCompare] = useState(true)
  const [grain, setGrain] = useState<number>()
  const [table, setTable] = useState(false)
  const [highlight, setHighlight] = useState<string | null>(null)
  const { track, bead } = useLiquid(measure)
  // A shop that sells every few days reads better by the week.
  const quiet = days > 27 && d.daily.filter((day) => !day.orders).length > d.daily.length / 4
  const size = grain ?? (days > 92 || quiet ? 7 : 1)
  const parties = useMemo(() => {
    const sales = new Map(d.perClient.map((c) => [c.id, c.sales]))
    return clients.filter((c) => sales.get(c.id)).slice(0, 8)
  }, [clients, d])
  const points = useMemo(() => series(d.daily, measure, size, until), [d, measure, size, until])
  const last = points.at(-1)
  const short = !!last && last.days < size
  const current = end === today()
  const splittable = measure === "sales" && parties.length > 1
  const split = splittable && wanted === "clients"
  const { format, label } = measures[measure]
  // The narrowed view holds sales only. Other measures wait for the server.
  const waiting = partial && measure !== "sales"
  const stale = !!until && until < end
  const gaps = measure === "profit" && points.some((p) => p.value === null && !(until && p.date > until))
  return (
    <section className={cn("sheet performance", large && "performance-large")} aria-busy={partial}>
      <div
        ref={track}
        role="group"
        aria-label="Measure"
        className="measures"
        style={{ "--measures": keys.length } as React.CSSProperties}
      >
        {bead}
        {keys.map((key) => {
          const { label, kind, digits } = measures[key]
          const value = d.totals[key]
          return (
            <div key={key} data-bead={key} className="measure @container/measure">
              <button
                type="button"
                aria-pressed={measure === key}
                onClick={() => setMeasure(key)}
                className="measure-button"
              >
                <span className="text-sm text-ink-2">{label}</span>
                <span className={cn("measure-figure", large ? "text-3xl" : "text-2xl")}>
                  <Figure
                    value={value}
                    kind={kind}
                    digits={digits}
                    className={value === null ? "text-xl" : undefined}
                  />
                </span>
                {!(key === "profit" && value === null) && <Delta value={d.change[key]} />}
              </button>
              {key === "profit" && <Coverage d={d} />}
            </div>
          )
        })}
      </div>
      <div className="chart-bar">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-2">
          {split ? (
            parties.map((party) => (
              <span
                key={party.id}
                className="flex items-center gap-1.5"
                onPointerEnter={() => setHighlight(party.id)}
                onPointerLeave={() => setHighlight(null)}
              >
                <i className="tone size-2.5 rounded-[3px] bg-(--tone)" style={tone(party.avatar_color)} />
                {party.name}
              </span>
            ))
          ) : (
            <>
              <span className="flex items-center gap-1.5">
                <i className="h-[3px] w-3.5 rounded-full bg-(--brand-mark)" />
                {label}
              </span>
              <button
                type="button"
                aria-pressed={compare}
                onClick={() => setCompare(!compare)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md transition-opacity hover:text-ink",
                  !compare && "opacity-55",
                )}
              >
                <i className="h-[2px] w-3.5 rounded-full bg-ink-3" />
                <span className={compare ? "" : "line-through"}>
                  {days === 1 ? "Day before" : `Previous ${days} days`}
                </span>
              </button>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {splittable && (
            <Segments
              size="sm"
              label="Show sales"
              value={wanted}
              onChange={setWanted}
              options={[
                { value: "total", label: "Total" },
                { value: "clients", label: "By client" },
              ]}
            />
          )}
          {days > 27 && (
            <Segments
              size="sm"
              label="Group by"
              value={String(size)}
              onChange={(v) => setGrain(Number(v))}
              options={[
                { value: "1", label: "Day" },
                { value: "7", label: "Week" },
              ]}
            />
          )}
          <Tip text={table ? "Show the chart" : "Show as a table"}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={table ? "Show the chart" : "Show as a table"}
              onClick={() => setTable(!table)}
            >
              {table ? <ChartSpline /> : <Table2 />}
            </Button>
          </Tip>
        </div>
      </div>
      <div
        className={cn(
          "px-3 pb-4 transition-opacity duration-300 sm:px-5",
          waiting && "pointer-events-none opacity-30",
        )}
      >
        {table ? (
          <div
            className="@container/table scroll-quiet scroll-fade overflow-auto rounded-md"
            style={{ height: large ? 320 : 268 }}
            role="region"
            aria-label={label + " by date"}
            tabIndex={0}
          >
            <table className="data-table">
              <caption className="sr-only">{label} by date</caption>
              <thead>
                <tr>
                  <th>{size === 1 ? "Date" : "Week"}</th>
                  <th className="num">{label}</th>
                  {split ? (
                    parties.map((p) => (
                      <th className="num" key={p.id}>
                        {p.name}
                      </th>
                    ))
                  ) : (
                    <th className="num">Previously</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {[...points].reverse().map((p) => (
                  <tr key={p.date}>
                    <td>{dateRange(p.date, p.end)}</td>
                    <td className="num">
                      {p.value !== null ? format(p.value) : measure === "profit" ? "Incomplete" : "Not known"}
                    </td>
                    {split ? (
                      parties.map((c) => (
                        <td className="num" key={c.id}>
                          {format(p.parts[c.id] ?? 0)}
                        </td>
                      ))
                    ) : (
                      <td className="num text-ink-2">
                        {p.previous === null ? "Incomplete" : format(p.previous)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Plot
            points={points}
            measure={measure}
            parties={parties}
            split={split}
            compare={compare && !split}
            highlight={highlight}
            ongoing={(current || short) && points.length > 1}
            unfinished={
              size === 1 ? " so far" : `, ${plural(last?.days ?? 0, "day")} ${current ? "so far" : "only"}`
            }
            height={large ? 320 : 268}
          />
        )}
        <footer className="mt-1.5 flex flex-wrap justify-between gap-x-6 gap-y-1 px-1 text-xs text-ink-3">
          {stale ? (
            <p>Figures stop at {date(until)}, when eBay access expired. Later days are unknown, not zero.</p>
          ) : (
            <p>{updated(d.perStore)}</p>
          )}
          {gaps && !table && <p>Gaps are dates with orders still waiting for a fee or a product cost.</p>}
        </footer>
      </div>
    </section>
  )
}
