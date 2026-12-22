"use client"
import { useLayoutEffect, useRef, type ReactNode } from "react"
import { taskFor } from "@/lib/insight"
import { cn } from "@/lib/utils"
import { siblings, useApp } from "../app"
import { pageName } from "./icons"
import { DateScope, StorePicker } from "./scope"

export function PageHead({
  title,
  detail,
  leading,
  children,
}: {
  title: ReactNode
  detail?: ReactNode
  leading?: ReactNode
  children?: ReactNode
}) {
  const { data, page, staff } = useApp()
  const shared = siblings(page, data).length > 1
  return (
    <header className="page-head">
      {/* Names that share a heading have the whole width, so buttons beside the detail don't cut them off. */}
      {shared && <Heading title={title} />}
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
        {leading}
        <div className="min-w-0">
          {!shared && <Heading title={title} />}
          {detail && (
            <div className="mt-2 max-w-[76ch] text-base text-pretty text-ink-2 sm:text-lg">{detail}</div>
          )}
        </div>
      </div>
      <div className="relative flex flex-wrap items-center gap-2 not-has-[button,a]:hidden">
        {/* The toolbar carries the date range on wide staff screens. */}
        <span className={cn("empty:hidden", staff && "date-narrow")}>
          <DateScope menu />
        </span>
        <StorePicker header />
        {children}
      </div>
    </header>
  )
}

/** Pages that share a place in the menu share a heading as well. The other names lead there. */
function Heading({ title }: { title: ReactNode }) {
  const { data, staff, page, route } = useApp()
  const family = siblings(page, data)
  const strip = useRef<HTMLDivElement>(null)
  /** On a small phone the names can still run wider than the screen. A soft edge says there are more. */
  const trim = () => {
    const s = strip.current
    if (!s) return
    s.toggleAttribute("data-before", s.scrollLeft > 2)
    s.toggleAttribute("data-after", s.scrollLeft + s.clientWidth < s.scrollWidth - 2)
  }
  useLayoutEffect(() => {
    const s = strip.current
    const current = s?.querySelector("h1")
    if (!s || !current) return
    // The page being read is never the name that is cut off.
    s.scrollLeft = current.offsetLeft - (s.clientWidth - current.offsetWidth) / 2
    trim()
    const observer = new ResizeObserver(trim)
    observer.observe(s)
    return () => observer.disconnect()
  }, [page, family.length])
  const look = "font-semibold tracking-[-0.024em] sm:text-3xl"
  if (family.length < 2) return <h1 className={cn("text-2xl [overflow-wrap:anywhere]", look)}>{title}</h1>
  const waiting = data.actions.filter((a) => !taskFor(a, data.tasks)).length
  return (
    <div
      ref={strip}
      className={cn("page-switch text-[clamp(17px,5.4vw,24px)] max-sm:leading-8", look)}
      onScroll={trim}
    >
      {family.map((p) =>
        p === page ? (
          <h1 key={p}>{title}</h1>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => route(p)}
            aria-label={p === "Action centre" && waiting ? `Action centre, ${waiting} new` : undefined}
          >
            {p === "Stores" && !staff ? "eBay connection" : pageName(p, staff)}
            {p === "Action centre" && waiting > 0 && <small>{waiting}</small>}
          </button>
        ),
      )}
    </div>
  )
}
