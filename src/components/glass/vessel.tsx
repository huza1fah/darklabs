"use client"
import { useEffect, useId, useRef } from "react"
import { useReducedMotion } from "motion/react"

const surface = (level: number, phase: number, swell: number, offset: number) => {
  let d = "M0,100"
  for (let x = 0; x <= 100; x += 4) {
    const wave =
      Math.sin(x * 0.072 + phase + offset) * 0.62 + Math.sin(x * 0.118 - phase * 1.55 + offset * 2) * 0.38
    d += `L${x},${(100 - level * 100 + wave * swell).toFixed(2)}`
  }
  return d + "L100,100Z"
}

/**
 * Import progress as a vessel filling with the client's colour. The liquid only moves to the level the server
 * has reported. It rocks when the level changes and calms down again. Once done, the figure becomes a tick.
 */
export function Vessel({
  value,
  size = 232,
  label,
  done = false,
}: {
  value: number
  size?: number
  label: string
  done?: boolean
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "")
  const front = useRef<SVGPathElement>(null)
  const back = useRef<SVGPathElement>(null)
  const goal = useRef(value / 100)
  goal.current = Math.max(0, Math.min(1, value / 100))
  const still = useReducedMotion()
  useEffect(() => {
    let frame = 0,
      last = 0,
      level = 0,
      speed = 0,
      phase = 0,
      rock = 1
    const draw = (swell: number) => {
      front.current?.setAttribute("d", surface(level, phase, swell, 0))
      back.current?.setAttribute("d", surface(level + 0.012, phase * 0.8, swell * 1.15, 2.1))
    }
    const tick = (now: number) => {
      const step = last ? Math.min(0.034, (now - last) / 1000) : 0.016
      last = now
      speed += ((goal.current - level) * 24 - speed * 7.6) * step
      level += speed * step
      rock += (Math.min(1, Math.abs(speed) * 7) - rock) * Math.min(1, step * 1.6)
      phase += step * (1.5 + rock * 2.4)
      // Full or empty vessels have no surface to ripple.
      draw((1.7 + rock * 4.2) * Math.max(0, Math.min(1, level * 12, (1.002 - level) * 14)))
      frame = requestAnimationFrame(tick)
    }
    if (still) {
      level = goal.current
      draw(0)
    } else frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [still, still ? value : 0])
  const figure = (
    <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="vessel-figure">
      {Math.round(value)}
      <tspan fontSize="11" dx="1">
        %
      </tspan>
    </text>
  )
  return (
    <div
      className="vessel"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      data-done={done || undefined}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 100 100" aria-hidden>
        <defs>
          <clipPath id={id + "round"}>
            <circle cx="50" cy="50" r="50" />
          </clipPath>
          <clipPath id={id + "liquid"}>
            <path ref={front} />
          </clipPath>
          <linearGradient id={id + "depth"} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0.1" className="vessel-shallow" />
            <stop offset="1" className="vessel-deep" />
          </linearGradient>
        </defs>
        <g clipPath={`url(#${id}round)`}>
          <g fill="var(--ink)">{figure}</g>
          <path ref={back} fill="var(--tone)" opacity="0.34" />
          {/* Everything written on the liquid is drawn a second time in white and cut to its surface. */}
          <g clipPath={`url(#${id}liquid)`}>
            <rect width="100" height="100" fill={`url(#${id}depth)`} />
            <g fill="#fff">{figure}</g>
            <path d="M32.5 51.5 45 64l23.5-26.5" pathLength="1" className="vessel-tick" />
          </g>
        </g>
      </svg>
    </div>
  )
}
