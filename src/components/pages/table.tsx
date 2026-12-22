"use client"
import { useState, type ReactNode } from "react"
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Search, X } from "lucide-react"
import { num } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { Input } from "../ui/input"

export type Sort<K extends string> = { key: K; down: boolean }

/** Sorts by one column at a time. Rows without a value always go last. */
export function useSort<T, K extends string>(
  rows: T[],
  read: Record<K, (row: T) => string | number | null>,
  first: Sort<NoInfer<K>>,
) {
  const [sort, setSort] = useState<Sort<K>>(first)
  const value = read[sort.key]
  const sorted = [...rows].sort((a, b) => {
    const x = value(a),
      y = value(b)
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    const order = typeof x === "string" ? x.localeCompare(String(y), "en-GB") : x - Number(y)
    return sort.down ? -order : order
  })
  const head = (key: K, label: ReactNode, { num = false, className = "" } = {}) => (
    <th
      aria-sort={sort.key === key ? (sort.down ? "descending" : "ascending") : undefined}
      className={cn(num && "num", className)}
    >
      <button
        type="button"
        onClick={() => setSort((s) => (s.key === key ? { key, down: !s.down } : { key, down: num }))}
      >
        {label}
        {sort.key === key &&
          (sort.down ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden />)}
      </button>
    </th>
  )
  return { sorted, head }
}

export function SearchField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  className?: string
}) {
  return (
    <span className={cn("relative block", className)}>
      <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-3" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={96}
        className="h-9! rounded-full! pr-9! pl-9! text-sm!"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute top-1/2 right-1.5 grid size-6.5 -translate-y-1/2 place-items-center rounded-full text-ink-3 hover:bg-well-2 hover:text-ink"
          onClick={() => onChange("")}
        >
          <X size={14} />
        </button>
      )}
    </span>
  )
}

/** One choice out of several, for a filter with more words than a row of segments has room for. */
export function Pick<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Record<T, string>
  onChange: (value: T) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" aria-label={`${label}: ${options[value]}`}>
          {options[value]}
          <ChevronDown className="size-3.5! text-ink-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {(Object.keys(options) as T[]).map((key) => (
          <DropdownMenuItem key={key} active={key === value} onSelect={() => onChange(key)}>
            {options[key]}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Appears once there is a second page. */
export function Paging({
  page,
  size,
  total,
  more = total !== undefined && page * size < total,
  onPage,
}: {
  page: number
  size: number
  /** Left out where nobody counts them. `more` then says whether there is another page. */
  total?: number
  more?: boolean
  onPage: (page: number) => void
}) {
  if (page === 1 && !more) return null
  return (
    <div className="flex items-center justify-between gap-3 border-t px-5 py-3 text-sm text-ink-2">
      <span className="tabular">
        {total === undefined
          ? `Page ${num(page)}`
          : `${num((page - 1) * size + 1)} to ${num(Math.min(page * size, total))} of ${num(total)}`}
      </span>
      <span className="flex gap-1.5">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Next page"
          disabled={!more}
          onClick={() => onPage(page + 1)}
        >
          <ChevronRight />
        </Button>
      </span>
    </div>
  )
}
