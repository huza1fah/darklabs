"use client"
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from "react"
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react"
import { cn } from "@/lib/utils"

const quick = { type: "spring", stiffness: 620, damping: 42, mass: 0.8 } as const
const slow = { type: "spring", stiffness: 300, damping: 32, mass: 0.9 } as const

/**
 * A bead that flows between items. Its leading edge arrives before its trailing edge, so it stretches towards
 * where it is going and gathers itself again on arrival.
 */
export function useLiquid(active: string | null, axis: "x" | "y" = "x") {
  // State rather than a ref, so a track that mounts later still gets its bead.
  const [node, track] = useState<HTMLElement | null>(null)
  const start = useMotionValue(0)
  const end = useMotionValue(0)
  const crossStart = useMotionValue(0)
  const crossSize = useMotionValue(0)
  const shown = useMotionValue(0)
  const placed = useRef(false)
  const moved = useRef(0)
  const still = useReducedMotion()
  const size = useTransform(() => Math.max(0, end.get() - start.get()))

  const place = useCallback(
    (instant: boolean) => {
      const item = active && node?.querySelector<HTMLElement>(`[data-bead="${CSS.escape(active)}"]`)
      if (!item) {
        shown.set(0)
        placed.current = false
        return
      }
      // offsetParent is the track itself, which is positioned in glass.css.
      const from = axis === "x" ? item.offsetLeft : item.offsetTop
      const to = from + (axis === "x" ? item.offsetWidth : item.offsetHeight)
      const across = axis === "x" ? item.offsetTop : item.offsetLeft
      const breadth = axis === "x" ? item.offsetHeight : item.offsetWidth
      if (instant || still || !placed.current) {
        start.jump(from)
        end.jump(to)
        crossStart.jump(across)
        crossSize.jump(breadth)
        placed.current = true
        shown.set(1)
        return
      }
      moved.current = performance.now()
      const forward = to > end.get()
      animate(start, from, forward ? slow : quick)
      animate(end, to, forward ? quick : slow)
      animate(crossStart, across, quick)
      animate(crossSize, breadth, quick)
    },
    [node, active, axis, still, start, end, crossStart, crossSize, shown],
  )

  useLayoutEffect(() => place(false), [place])
  useLayoutEffect(() => {
    if (!node) return
    let first = true
    // Items that change width as the bead leaves them resize the track too. The bead then keeps flowing.
    const observer = new ResizeObserver(() => {
      if (first) first = false
      else place(performance.now() - moved.current > 500)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, place])

  const bead = (
    <motion.span
      aria-hidden
      className="bead"
      style={
        axis === "x"
          ? { left: start, width: size, top: crossStart, height: crossSize, opacity: shown }
          : { top: start, height: size, left: crossStart, width: crossSize, opacity: shown }
      }
    />
  )
  return { track, bead }
}

export type Option<T extends string> = { value: T; label: ReactNode; count?: number; title?: string }

/** One choice out of a few, always visible. Arrow keys move the choice, as in a radio group. */
export function Segments<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  size = "default",
  ...props
}: {
  options: readonly Option<T>[]
  value: T | null
  onChange: (value: T) => void
  label: string
  size?: "sm" | "default"
} & Omit<ComponentProps<"div">, "onChange">) {
  const { track, bead } = useLiquid(value)
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const at = options.findIndex((o) => o.value === value)
    const next = options[(at + step + options.length) % options.length]
    onChange(next.value)
    e.currentTarget.querySelector<HTMLElement>(`[data-bead="${CSS.escape(next.value)}"]`)?.focus()
  }
  return (
    <div
      ref={track}
      role="radiogroup"
      aria-label={label}
      data-size={size}
      className={cn("segments", className)}
      onKeyDown={onKey}
      {...props}
    >
      {bead}
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          title={o.title}
          aria-checked={o.value === value}
          tabIndex={o.value === value || (value === null && i === 0) ? 0 : -1}
          data-bead={o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && <span className="count">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}
