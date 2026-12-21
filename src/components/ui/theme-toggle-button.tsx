"use client"

// Adapted from Skiper UI's Theme Toggle, @skiper-ui/skiper26, by Gurvinder Singh.
// https://skiper-ui.com/v1/skiper26 · inspired by rudrodip.
import type { MouseEvent } from "react"
import { flushSync } from "react-dom"
import { motion, useReducedMotion } from "motion/react"
import { useTheme } from "next-themes"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

export function ThemeToggleButton() {
  const { resolvedTheme, setTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const reduce = useReducedMotion()
  const label = isDark ? "Switch to light mode" : "Switch to dark mode"

  function toggleTheme(event: MouseEvent<HTMLButtonElement>) {
    const update = () => flushSync(() => setTheme(isDark ? "light" : "dark"))
    if (
      !document.startViewTransition ||
      reduce ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      update()
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const style = document.documentElement.style
    style.setProperty("--switch-x", rect.left + rect.width / 2 + "px")
    style.setProperty("--switch-y", rect.top + rect.height / 2 + "px")
    // A second click can skip the previous transition while it is being prepared.
    void document.startViewTransition(update).ready.catch(() => {})
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label={label}>
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 240 240"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <motion.g
              initial={false}
              animate={{ rotate: isDark ? -180 : 0 }}
              transition={{ ease: "easeInOut", duration: reduce ? 0 : 0.36 }}
            >
              <path
                d="M120 67.5C149.25 67.5 172.5 90.75 172.5 120C172.5 149.25 149.25 172.5 120 172.5"
                fill="currentColor"
              />
              <path
                d="M120 67.5C90.75 67.5 67.5 90.75 67.5 120C67.5 149.25 90.75 172.5 120 172.5"
                fill="var(--background)"
              />
            </motion.g>
            <motion.path
              initial={false}
              animate={{ rotate: isDark ? 180 : 0 }}
              transition={{ ease: "easeInOut", duration: reduce ? 0 : 0.36 }}
              d="M120 3.75C55.5 3.75 3.75 55.5 3.75 120C3.75 184.5 55.5 236.25 120 236.25C184.5 236.25 236.25 184.5 236.25 120C236.25 55.5 184.5 3.75 120 3.75ZM120 214.5V172.5C90.75 172.5 67.5 149.25 67.5 120C67.5 90.75 90.75 67.5 120 67.5V25.5C172.5 25.5 214.5 67.5 214.5 120C214.5 172.5 172.5 214.5 120 214.5Z"
              fill="currentColor"
            />
          </svg>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}
