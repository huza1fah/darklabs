"use client"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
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
  const { staff } = useApp()
  return (
    <header className="page-head">
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
        {leading}
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.024em] sm:text-3xl">{title}</h1>
          {detail && (
            <div className="mt-2 max-w-[76ch] text-base text-pretty text-ink-2 sm:text-lg">{detail}</div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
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
