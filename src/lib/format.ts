/** All amounts are pence and all dates are UTC, as in the reporting service. */
const pounds = new Map<number, Intl.NumberFormat>()

export function gbp(n: number | null | undefined, digits = 2) {
  if (n == null) return "–"
  let format = pounds.get(digits)
  if (!format) {
    format = new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: "GBP",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    pounds.set(digits, format)
  }
  return format.format(n / 100)
}

/** Axis ticks and tight spaces: £850, £1.2k, £34k. */
export function shortGbp(n: number) {
  const value = n / 100
  const size = Math.abs(value)
  const sign = value < 0 ? "−" : ""
  if (size >= 1_000_000) return sign + "£" + trim(size / 1_000_000) + "m"
  if (size >= 1000) return sign + "£" + trim(size / 1000) + "k"
  return sign + "£" + trim(size)
}
const trim = (n: number) => String(Number(n.toFixed(n < 10 ? 2 : n < 100 ? 1 : 0)))

export const num = (n: number) => n.toLocaleString("en-GB")

export const percent = (n: number, digits = 1) => Math.abs(n).toFixed(digits) + "%"

export const plural = (n: number, one: string, many = one + "s") => num(n) + " " + (n === 1 ? one : many)

export const date = (s: string, year = false) =>
  new Date(s).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: year ? "numeric" : undefined,
    timeZone: "UTC",
  })

export function dateRange(start: string, end: string, year = false) {
  if (start === end) return date(start, year)
  const crossesYear = start.slice(0, 4) !== end.slice(0, 4)
  return date(start, crossesYear) + " to " + date(end, year || crossesYear)
}

export const time = (s: string) =>
  new Date(s).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })

const iso = /(\d{4}-\d{2}-\d{2})(?: to (\d{4}-\d{2}-\d{2})| (\d{2}:\d{2}) UTC)?/g
/** Stored text carries ISO dates. On screen "2026-11-22 to 2026-12-21" reads "22 Nov to 21 Dec 2026". */
export const spokenDates = (text: string) =>
  text.replace(iso, (all, from: string, to?: string, at?: string) => {
    if (Number.isNaN(Date.parse(from)) || (to && Number.isNaN(Date.parse(to)))) return all
    return to ? dateRange(from, to, true) : at ? `${date(from)} at ${at} UTC` : date(from, true)
  })

export function relative(s: string | null | undefined, now = Date.now()) {
  if (!s) return "never"
  const minutes = Math.max(0, Math.floor((now - new Date(s).getTime()) / 60000))
  if (minutes < 1) return "just now"
  if (minutes < 60) return minutes + " min ago"
  if (minutes < 1440) return Math.floor(minutes / 60) + " hr ago"
  const days = Math.floor(minutes / 1440)
  return days === 1 ? "yesterday" : days + " days ago"
}

export function due(s: string, today: string) {
  const days = Math.round((Date.parse(s) - Date.parse(today)) / 86400000)
  if (days === 0) return "Due today"
  if (days === 1) return "Due tomorrow"
  if (days === -1) return "1 day overdue"
  if (days < 0) return -days + " days overdue"
  return "Due " + date(s)
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((part) => /^[\p{L}\p{N}]/u.test(part))
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()

/** Ends a sentence once, including one that finishes with a name such as "North & Co." */
export const stop = (s: string) => (/[.!?]$/.test(s) ? s : s + ".")

export const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
/** Marketplace statuses arrive as AWAITING_DISPATCH. */
export const status = (s: string) => sentence(s.toLowerCase().replaceAll("_", " "))
