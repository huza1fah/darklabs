"use client"
import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react"
import NumberFlow from "@number-flow/react"
import { motion } from "motion/react"
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  LoaderCircle,
  type LucideIcon,
} from "lucide-react"
import type { Client, Store } from "@/lib/models"
import { mark, isHex, onColour } from "@/lib/color"
import { initials, percent } from "@/lib/format"
import { cn } from "@/lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip"
import { useApp } from "./app"

/** Exposes a client's colour as `--tone`, adjusted for whichever theme is showing. */
export function tone(colour: string | undefined): CSSProperties {
  const hex = colour && isHex(colour) ? colour : "#8a879a"
  const light = mark(hex, false),
    dark = mark(hex, true)
  return {
    "--tone-light": light,
    "--tone-dark": dark,
    "--on-tone-light": onColour(light),
    "--on-tone-dark": onColour(dark),
    "--tone-raw": hex,
    "--on-tone-raw": onColour(hex),
  } as CSSProperties
}

export function Mark({ url, name, size = 28 }: { url?: string | null; name?: string; size?: number }) {
  if (url)
    return (
      <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-[28%] object-contain" />
    )
  if (name && name !== "DarkLabs")
    return (
      <span
        aria-hidden
        className="grid shrink-0 place-items-center rounded-[30%] bg-fill font-semibold text-on-fill"
        style={{ width: size, height: size, fontSize: size * 0.42 }}
      >
        {initials(name)}
      </span>
    )
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden className="shrink-0 fill-(--logo)">
      <path d="M4 3.5h13C27.3 3.5 34 10 34 18S27.3 32.5 17 32.5H2L7.3 24H17c4.2 0 7-2.4 7-6s-2.8-6-7-6H4Z" />
      <path d="M3.5 15.2h12.7L3.5 32.5Z" />
    </svg>
  )
}

/** Marks for the sample businesses. Real clients show their initials. */
const samples: Record<string, ReactNode> = {
  form: <path d="M4 5a2 2 0 0 1 2-2h15l-4 5H4zm0 5h12l-4 5H4zm0 7h7l-4 5H4z" />,
  north: <path d="M2 20 10 4l3 6-5 10zm8 0 6-12 6 12h-5l-1-3-1.5 3z" />,
  orbit: (
    <g fill="none" stroke="white">
      <circle cx="12" cy="12" r="6.5" strokeWidth="2.5" />
      <ellipse cx="12" cy="12" rx="11" ry="3.4" strokeWidth="1.5" transform="rotate(-38 12 12)" />
    </g>
  ),
}
export function Logo({ client, size = 28 }: { client?: Client; size?: number }) {
  return (
    <span
      aria-hidden
      className="tone relative grid shrink-0 place-items-center overflow-hidden rounded-[30%] bg-(--tone-raw) font-semibold text-(--on-tone-raw) shadow-[inset_0_1px_0_rgb(255_255_255/.35),inset_0_-1px_0_rgb(0_0_0/.1)]"
      style={{ ...tone(client?.avatar_color), width: size, height: size, fontSize: size * 0.4 }}
    >
      {client && samples[client.id] ? (
        <svg viewBox="0 0 24 24" className="size-[62%] fill-white">
          {samples[client.id]}
        </svg>
      ) : (
        initials(client?.name || "?")
      )}
    </span>
  )
}

/** The same logo on a card and at the top of the page it opens. It travels between the two. */
export function TravellingLogo({ client, size }: { client: Client; size: number }) {
  return (
    <motion.span
      layoutId={"logo-" + client.id}
      className="relative z-1 block shrink-0"
      style={{ borderRadius: size * 0.3 }}
      transition={{ type: "spring", stiffness: 380, damping: 36, mass: 0.9 }}
    >
      <Logo client={client} size={size} />
    </motion.span>
  )
}

export function ClientName({ id, size = 22 }: { id: string; size?: number }) {
  const { data } = useApp()
  const client = data.clients.find((c) => c.id === id)
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Logo client={client} size={size} />
      <span className="truncate">{client?.name}</span>
    </span>
  )
}

export function Avatar({ name, size = 30, className }: { name: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--ink)_9%,var(--paper))] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]",
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.37 }}
    >
      {initials(name)}
    </span>
  )
}

type Tone = "good" | "warn" | "bad" | "plain" | "brand"
const tones: Record<Tone, string> = {
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  plain: "bg-well-2 text-ink-2",
  brand: "bg-brand-soft text-brand-deep",
}
export function Chip({
  tone: look = "plain",
  icon: Icon,
  spin,
  className,
  children,
  ...props
}: ComponentProps<"span"> & { tone?: Tone; icon?: LucideIcon; spin?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        Icon && "pl-1.5",
        tones[look],
        className,
      )}
      {...props}
    >
      {Icon && <Icon size={14} strokeWidth={2} className={spin ? "animate-spin" : ""} />}
      {children}
    </span>
  )
}

/** The state that needs a person comes first. */
export const storeState = (stores: Store[]) =>
  stores.find((s) => s.status === "reconnect")?.status ||
  stores.find((s) => s.status !== "connected")?.status ||
  stores[0]?.status ||
  "pending"

export function Status({ status, progress }: { status: Store["status"]; progress?: number }) {
  const { data } = useApp()
  if (data.portalOnly)
    return <Chip icon={CircleDashed}>{status === "pending" ? "eBay unavailable" : "Sync paused"}</Chip>
  switch (status) {
    case "connected":
      return (
        <Chip tone="good" icon={CircleCheck}>
          Connected
        </Chip>
      )
    case "reconnect":
      return (
        <Chip tone="bad" icon={CircleAlert}>
          Reconnect
        </Chip>
      )
    case "importing":
      return (
        <Chip tone="brand" icon={LoaderCircle} spin>
          Importing{progress !== undefined ? ` ${progress}%` : ""}
        </Chip>
      )
    default:
      return <Chip icon={CircleDashed}>Not connected</Chip>
  }
}

export function Delta({
  value,
  reverse = false,
  quiet = false,
  points = false,
  className,
}: {
  value: number | null
  reverse?: boolean
  quiet?: boolean
  /** The value is itself a percentage, so its change is counted in points. */
  points?: boolean
  className?: string
}) {
  if (value === null) return quiet ? null : <span className="text-xs text-ink-3">No comparison</span>
  const flat = Math.abs(value) < 0.05
  const worse = reverse ? value > 0 : value < 0
  const Icon = value < 0 ? ArrowDownRight : ArrowUpRight
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium tabular",
        flat ? "text-ink-2" : worse ? "text-bad" : "text-good",
        className,
      )}
    >
      {!flat && <Icon size={14} strokeWidth={2.1} aria-hidden />}
      <span className="sr-only">{value < 0 ? "Down" : "Up"}</span>
      {points ? Math.abs(value).toFixed(1) + " pts" : percent(value)}
    </span>
  )
}

/** Digits roll to their new value. Unknown amounts say so and never show as zero. */
export function Figure({
  value,
  kind = "money",
  digits = 0,
  className,
}: {
  value: number | null | undefined
  kind?: "money" | "count" | "percent" | "times"
  digits?: number
  className?: string
}) {
  if (value == null) return <span className={cn("figure text-ink-2", className)}>Incomplete</span>
  const decimals = { minimumFractionDigits: digits, maximumFractionDigits: digits }
  return (
    <NumberFlow
      className={cn("figure", className)}
      value={kind === "money" || kind === "percent" ? value / 100 : value}
      locales="en-GB"
      suffix={kind === "times" ? "×" : undefined}
      format={
        kind === "money"
          ? { style: "currency", currency: "GBP", ...decimals }
          : kind === "percent"
            ? { style: "percent", ...decimals }
            : decimals
      }
      transformTiming={{ duration: 620, easing: "cubic-bezier(0.22, 0.9, 0.24, 1)" }}
      opacityTiming={{ duration: 280, easing: "ease-out" }}
      willChange
    />
  )
}

export function Tip({
  text,
  children,
  side,
}: {
  text: ReactNode
  children: ReactNode
  side?: "top" | "right" | "bottom" | "left"
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{text}</TooltipContent>
    </Tooltip>
  )
}

export function Field({
  label,
  hint,
  optional = false,
  children,
  className,
}: {
  label: ReactNode
  hint?: ReactNode
  optional?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <label className={cn("grid content-start gap-1.5 text-sm font-medium", className)}>
      <span className="flex items-baseline justify-between gap-3">
        {label}
        {optional && <span className="text-xs font-normal text-ink-3">Optional</span>}
      </span>
      {children}
      {hint && <span className="text-xs font-normal text-ink-3">{hint}</span>}
    </label>
  )
}

export function Panel({
  title,
  note,
  actions,
  children,
  className,
  bare = false,
  ...props
}: Omit<ComponentProps<"section">, "title"> & {
  title?: ReactNode
  note?: ReactNode
  actions?: ReactNode
  /** Leaves the padding to the content, for lists and tables that run edge to edge. */
  bare?: boolean
}) {
  return (
    <section className={cn("sheet min-w-0", !bare && "p-5 sm:p-6", className)} {...props}>
      {(title || actions) && (
        <header
          className={cn(
            "flex flex-wrap items-center gap-x-4 gap-y-2",
            bare ? "px-5 pt-5 pb-3 sm:px-6" : "mb-4",
          )}
        >
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">{title}</h2>
            {note && <p className="mt-0.5 text-sm text-ink-3">{note}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  )
}

export function Empty({
  icon: Icon = CircleCheck,
  title,
  children,
  className,
}: {
  icon?: LucideIcon
  title: string
  children?: ReactNode
  className?: string
}) {
  return (
    <div className={cn("grid justify-items-center gap-1 px-6 py-12 text-center", className)}>
      <Icon size={26} strokeWidth={1.4} className="mb-2 text-ink-3" />
      <p className="font-medium">{title}</p>
      {children && (
        <div className="grid max-w-[44ch] justify-items-center gap-4 text-sm text-ink-2">{children}</div>
      )}
    </div>
  )
}

export function Problem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      role="alert"
      className={cn(
        "flex items-start gap-2 rounded-[12px] bg-bad-soft px-3 py-2.5 text-sm text-bad",
        className,
      )}
    >
      <CircleAlert size={16} className="mt-0.5" />
      <span>{children}</span>
    </p>
  )
}

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={cn("skeleton block rounded-md", className)} style={style} />
}

/** A text button that leads somewhere. On hover an arrow slides out beside it, without moving the label. */
export function More({ children, className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "group relative shrink-0 rounded-md text-sm font-medium text-ink-2 transition-colors hover:text-ink",
        className,
      )}
      {...props}
    >
      {children}
      <ArrowRight
        size={14}
        strokeWidth={2}
        className="absolute top-1/2 left-full ml-0.5 -translate-x-1.5 -translate-y-1/2 opacity-0 transition-[translate,opacity] duration-200 ease-glide group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
      />
    </button>
  )
}

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!ref.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize((s) =>
        Math.abs(s.width - width) < 0.5 && Math.abs(s.height - height) < 0.5 ? s : { width, height },
      )
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

export function useMedia(rule: string) {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const media = window.matchMedia(rule)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [rule])
  return matches
}
