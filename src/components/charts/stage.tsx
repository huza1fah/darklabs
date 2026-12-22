"use client"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { animate, useReducedMotion } from "motion/react"
import { date } from "@/lib/format"
import { useSize } from "../bits"
import { blend, resample, scale, type Frame, type Values } from "./path"

export type Shape = Record<string, Values>

/** Moves every line, band and bar to its new values together. Nothing re-renders while it runs. */
export function useMorph(target: Shape, paint: (shape: Shape) => void) {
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

type Spot = { date: string; end: string }

/** What every chart over time stands on: one axis that keeps zero, and a point to read by mouse, touch or keys. */
export function useStage({
  points,
  values,
  height,
  slots = false,
}: {
  points: Spot[]
  /** Everything drawn, so the axis covers it. */
  values: Values
  height: number
  /** A line runs from edge to edge. A bar stands in the middle of a slot of its own. */
  slots?: boolean
}) {
  const [box, { width }] = useSize<HTMLDivElement>()
  const svg = useRef<SVGSVGElement>(null)
  const [at, setAt] = useState<number | null>(null)
  const { ticks, bottom, top } = useMemo(() => scale(values), [values])
  const pad = { left: width > 520 ? 48 : 40, right: 6, top: 10, bottom: 26 }
  const inner = { w: Math.max(1, width - pad.left - pad.right), h: height - pad.top - pad.bottom }
  const last = points.length - 1
  const frame: Frame = {
    x: (i) =>
      pad.left + (slots ? ((i + 0.5) * inner.w) / points.length : last ? (i * inner.w) / last : inner.w / 2),
    y: (v) => pad.top + (1 - v) * inner.h,
    base: pad.top + (1 - (0 - bottom) / (top - bottom)) * inner.h,
  }
  useEffect(() => setAt(null), [points])
  /** Values are held as a share of the axis, so a change of scale moves with the marks. */
  const share = (v: number | null) => (v === null ? null : (v - bottom) / (top - bottom))
  return {
    box,
    svg,
    points,
    width,
    height,
    pad,
    inner,
    frame,
    ticks,
    share,
    slots,
    at,
    setAt,
    level: (v: number) => frame.y((v - bottom) / (top - bottom)),
  }
}
type Stage = ReturnType<typeof useStage>

export function ChartStage({
  stage,
  label,
  axis,
  tip,
  said,
  children,
}: {
  stage: Stage
  label: string
  axis: (n: number) => string
  /** What the point under the pointer has to say. */
  tip: ReactNode
  /** The same in a sentence, for screen readers. */
  said?: string
  children: ReactNode
}) {
  const { points, width, height, pad, inner, frame, slots, at, setAt } = stage
  const last = points.length - 1
  const count = Math.min(points.length, Math.max(2, Math.floor(inner.w / 96)))
  const marks = [
    ...new Set(Array.from({ length: count }, (_, i) => Math.round((i * last) / (count - 1 || 1)))),
  ]
  const x = at === null ? 0 : frame.x(at)
  const flip = x > pad.left + inner.w * 0.58
  const keep = (i: number) => setAt(Math.min(last, Math.max(0, i)))
  return (
    <div
      ref={stage.box}
      className="plot"
      style={{ height }}
      role="group"
      tabIndex={0}
      aria-roledescription="chart"
      aria-label={`${label} from ${points[0] ? date(points[0].date) : ""} to ${points[last] ? date(points[last].end) : ""}. Use the arrow keys to read each point.`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault()
          const step = e.key === "ArrowRight" ? 1 : -1
          keep((at ?? (step > 0 ? -1 : last + 1)) + step)
        } else if (e.key === "Escape") setAt(null)
      }}
      onBlur={() => setAt(null)}
      onPointerMove={(e) => {
        const share = (e.clientX - e.currentTarget.getBoundingClientRect().left - pad.left) / inner.w
        keep(slots ? Math.floor(share * points.length) : Math.round(share * last))
      }}
      onPointerLeave={() => setAt(null)}
    >
      <svg ref={stage.svg} width={width} height={height} aria-hidden>
        {stage.ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={stage.level(tick)}
              y2={stage.level(tick)}
              className={tick === 0 ? "axis-zero" : "axis-line"}
            />
            <text
              x={pad.left - (width > 520 ? 10 : 8)}
              y={stage.level(tick) + 4}
              textAnchor="end"
              className="axis-text"
            >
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
              slots || points.length === 1
                ? "middle"
                : j === 0
                  ? "start"
                  : j === marks.length - 1
                    ? "end"
                    : "middle"
            }
            className="axis-text"
          >
            {date(points[i].date)}
          </text>
        ))}
        {children}
      </svg>
      {at !== null && points[at] && (
        <div
          className="plot-tip glass glass-solid"
          style={{ transform: `translate(${x}px, 0) translateX(${flip ? "calc(-100% - 14px)" : "14px"})` }}
        >
          {tip}
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
    </div>
  )
}
