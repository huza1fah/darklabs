import type { Daily } from "@/reporting/types"
import { gbp } from "./format"

/** Pounds, or a percentage, as someone typed them. Kept as whole hundredths, so rounding never moves a penny. */
export function hundredths(raw: string) {
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(raw.trim())) return null
  const [whole, fraction = ""] = raw.trim().split(".")
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
  return result <= 2147483647 ? result : null
}

/** An amount in pence as it would be typed. */
export const typed = (n?: number | null) => (n == null ? "" : (n / 100).toFixed(2))

/** The lowest price that covers these costs once a variable fee has taken its share, rounded up to a penny. */
export function breakEven(costs: number[], feeBps: number) {
  if (!costs.length || [...costs, feeBps].some((n) => !Number.isSafeInteger(n) || n < 0) || feeBps >= 10000)
    return null
  const numerator = costs.reduce((sum, n) => sum + n, 0) * 10000
  return Number.isSafeInteger(numerator) ? Math.ceil(numerator / (10000 - feeBps)) : null
}

/** Profit as a percentage of sales. Unknown profit has no margin, and nor do free orders. */
export const kept = (profit: number | null, sales: number) =>
  profit === null || sales <= 0 ? null : (100 * profit) / sales

/** A percentage for a table or a label. An unknown one is a dash, as an unknown amount is. */
export const rate = (n: number | null) => (n === null ? "–" : n.toFixed(1) + "%")

export type Trend = "profit" | "margin"

/** One point per day, with the room each side of zero needs. Days that aren't complete stay empty. */
export function trendSeries(daily: Pick<Daily, "sales" | "profit">[], trend: Trend) {
  const points = daily.map(({ profit, sales }) => (trend === "profit" ? profit : kept(profit, sales)))
  const values = points.filter((n) => n !== null)
  const high = Math.max(...values, 0),
    low = Math.min(...values, 0)
  const span = high - low
  const baseline = span ? (100 * high) / span : 50
  const format = (n: number | null) => (n === null ? "N/A" : trend === "profit" ? gbp(n) : n.toFixed(1) + "%")
  return { points, high, low, span, baseline, format, empty: values.length === 0 }
}
