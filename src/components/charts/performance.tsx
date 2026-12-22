"use client"
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { Dashboard } from "@/reporting/types"
import { updated } from "@/lib/insight"
import { today, type Client } from "@/lib/models"
import { series, type Measure, type Point } from "@/lib/narrow"
import { date, dateRange, gbp, num, plural, shortGbp } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Delta, Figure, tone } from "../bits"
import { Segments, useLiquid } from "../glass/liquid"
import { TableButton, useGrain } from "./controls"
import { Coverage, CoverageRoom } from "./coverage"
import { area, band, line } from "./path"
import { ChartStage, useMorph, useStage, type Shape } from "./stage"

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
  const { format, axis, label } = measures[measure]
  const values = useMemo(
    () => points.flatMap((p) => (compare ? [p.value, p.previous] : [p.value])),
    [points, compare],
  )
  const stage = useStage({ points, values, height })
  const { svg, width, frame, share, level, pad } = stage
  const current = useRef({ frame, ongoing })
  current.current = { frame, ongoing }

  const target = useMemo(() => {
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
    // The scale follows from the values.
  }, [points, parties, values])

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
    [parties, svg],
  )
  const shown = useMorph(target, paint)
  useLayoutEffect(() => {
    if (shown.current && width) paint(shown.current)
  }, [width, height, paint, shown])

  const at = stage.at === null ? undefined : points[stage.at]
  const x = stage.at === null ? 0 : frame.x(stage.at)
  return (
    <ChartStage
      stage={stage}
      label={label}
      axis={axis}
      said={at && `${dateRange(at.date, at.end)}: ${at.value === null ? "incomplete" : format(at.value)}`}
      tip={
        at && (
          <>
            <p className="text-xs text-ink-2">
              {dateRange(at.date, at.end)}
              {ongoing && stage.at === points.length - 1 && unfinished}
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
          </>
        )
      }
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--series)" stopOpacity="0.26" />
          <stop offset="1" stopColor="var(--series)" stopOpacity="0" />
        </linearGradient>
      </defs>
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
    </ChartStage>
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
  const [table, setTable] = useState(false)
  const [highlight, setHighlight] = useState<string | null>(null)
  const { track, bead } = useLiquid(measure)
  const { size, picker } = useGrain(d.daily, days)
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
                {key === "profit" && value === null ? <CoverageRoom /> : <Delta value={d.change[key]} />}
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
          {picker}
          <TableButton on={table} onChange={setTable} />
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
