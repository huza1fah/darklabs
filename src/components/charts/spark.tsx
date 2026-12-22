import { useId } from "react"
import { area, line, resample, type Values } from "./path"

/** A small trend without axes. Weekly averages keep it readable at this size. */
export function Spark({ values, className }: { values: number[]; className?: string }) {
  const id = "spark" + useId().replace(/[^a-zA-Z0-9]/g, "")
  if (values.length < 2 || !values.some(Boolean)) return <div className={className} />
  const span = Math.max(1, Math.round(values.length / 10))
  const smooth = values.map((_, i) => {
    const near = values.slice(Math.max(0, i - span), i + span + 1)
    return near.reduce((a, b) => a + b, 0) / near.length
  })
  const points = resample(smooth, Math.min(24, smooth.length)) as number[]
  const high = Math.max(...points),
    low = Math.min(...points) * 0.82
  const share: Values = points.map((v) => (v - low) / (high - low || 1))
  const frame = { x: (i: number) => (i * 100) / (points.length - 1), y: (v: number) => 37 - v * 34, base: 40 }
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--tone)" stopOpacity="0.3" />
          <stop offset="1" stopColor="var(--tone)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area(share, frame)} fill={`url(#${id})`} />
      <path
        d={line(share, frame).body}
        fill="none"
        stroke="var(--tone)"
        strokeWidth="2"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
