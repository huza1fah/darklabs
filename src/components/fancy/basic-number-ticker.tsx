"use client"

// Adapted from @fancy/basic-number-ticker, Daniel Petho (MIT, see LICENSE.txt).
import { useEffect } from "react"
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react"

// Store currency as integer minor units throughout. The first render, printouts
// and screen readers always show the final value, even mid-transition.
export function NumberTicker({ target, format }: { target: number; format: (value: number) => string }) {
  const reduce = useReducedMotion()
  const count = useMotionValue(target)
  const rounded = useTransform(count, (latest) => format(Math.round(latest)))
  useEffect(() => {
    if (reduce) {
      count.jump(target)
      return
    }
    if (count.get() === target) return
    const controls = animate(count, target, { duration: 0.38, type: "tween", ease: "easeOut" })
    return () => controls.stop()
  }, [count, target, reduce])
  return (
    <>
      <span className="sr-only select-none print:not-sr-only">{format(target)}</span>
      <motion.span aria-hidden="true" className="print:hidden">
        {rounded}
      </motion.span>
    </>
  )
}
