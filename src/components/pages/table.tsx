"use client"
import { useState, type ReactNode } from "react"
import { ArrowDown, ArrowUp, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"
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
