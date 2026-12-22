"use client"
import { flushSync } from "react-dom"
import { useTheme } from "next-themes"
import { useReducedMotion } from "motion/react"
import { Button } from "../ui/button"

/** Follows the device until someone chooses. */
export function useThemeSwitch() {
  const { resolvedTheme, setTheme } = useTheme()
  const still = useReducedMotion()
  return () => {
    const next = resolvedTheme === "dark" ? "light" : "dark"
    const apply = () => {
      document.documentElement.classList.toggle("dark", next === "dark")
      document.documentElement.classList.toggle("light", next === "light")
      flushSync(() => setTheme(next))
    }
    if (still || !document.startViewTransition) apply()
    else document.startViewTransition(apply)
  }
}

/** The sun slides behind the moon. */
export function ThemeButton() {
  const flip = useThemeSwitch()
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={flip}
      aria-label="Switch between light and dark"
      className="theme-button"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        aria-hidden
        className="size-4.5!"
      >
        <mask id="theme-moon">
          <rect width="24" height="24" fill="white" />
          <circle className="theme-shade" cx="16.5" cy="7.5" r="6" fill="black" />
        </mask>
        <circle
          className="theme-disc"
          cx="12"
          cy="12"
          r="4.4"
          fill="currentColor"
          stroke="none"
          mask="url(#theme-moon)"
        />
        <g className="theme-rays">
          <path d="M12 2.8v1.6M12 19.6v1.6M2.8 12h1.6M19.6 12h1.6M5.5 5.5l1.1 1.1M17.4 17.4l1.1 1.1M5.5 18.5l1.1-1.1M17.4 6.6l1.1-1.1" />
        </g>
      </svg>
    </Button>
  )
}
