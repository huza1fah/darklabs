export type Values = (number | null)[]

/** Round axis steps that keep zero on a gridline. Amounts are whole pence or whole orders, and so is each step. */
export function scale(values: Values, steps = 4) {
  const numbers = values.filter((v): v is number => v !== null)
  const high = Math.max(0, ...numbers)
  const low = Math.min(0, ...numbers)
  const raw = Math.max(1, (high - low || 100) / steps)
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= raw && Number.isInteger(n))!
  const top = Math.max(step, Math.ceil(high / step) * step)
  const bottom = Math.floor(low / step) * step
  const ticks: number[] = []
  for (let v = bottom; v <= top + step / 2; v += step) ticks.push(Math.round(v))
  return { top, bottom, ticks }
}

/** Reads a series at a new number of points, so a 30-day line can turn into a 12-week line. */
export function resample(values: Values, length: number): Values {
  if (values.length === length) return values
  if (!values.length) return Array(length).fill(null)
  return Array.from({ length }, (_, i) => {
    const at = length === 1 ? 0 : (i * (values.length - 1)) / (length - 1)
    const a = values[Math.floor(at)],
      b = values[Math.ceil(at)]
    return a === null || b === null ? null : a + (b - a) * (at % 1)
  })
}

export const blend = (from: Values, to: Values, t: number): Values =>
  to.map((v, i) => (v === null ? null : from[i] == null ? v : from[i]! + (v - from[i]!) * t))

const f = (n: number) => Math.round(n * 100) / 100

/** Monotone cubic segments. The curve never overshoots, so it cannot suggest a peak that did not happen. */
function segments(xs: number[], ys: number[]) {
  const n = xs.length
  const slope: number[] = []
  const tangent: number[] = []
  for (let i = 0; i < n - 1; i++) slope.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i] || 1))
  for (let i = 0; i < n; i++) {
    const a = slope[i - 1] ?? slope[i] ?? 0,
      b = slope[i] ?? slope[i - 1] ?? 0
    tangent.push(a * b <= 0 ? 0 : (2 * a * b) / (a + b))
  }
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => {
    const h = (xs[i + 1] - xs[i]) / 3
    return `C${f(xs[i] + h)},${f(ys[i] + tangent[i] * h)} ${f(xs[i + 1] - h)},${f(ys[i + 1] - tangent[i + 1] * h)} ${f(xs[i + 1])},${f(ys[i + 1])}`
  })
}

export type Frame = { x: (i: number) => number; y: (v: number) => number; base: number }

function runs(values: Values) {
  const result: { from: number; ys: number[] }[] = []
  values.forEach((v, i) => {
    if (v === null) return
    const last = result.at(-1)
    if (last && last.from + last.ys.length === i) last.ys.push(v)
    else result.push({ from: i, ys: [v] })
  })
  return result
}

/** `tail` holds the final step on its own, so a day that is still in progress can be drawn differently. */
export function line(values: Values, { x, y }: Frame, splitTail = false) {
  let body = "",
    tail = ""
  for (const { from, ys } of runs(values)) {
    const xs = ys.map((_, i) => x(from + i)),
      points = ys.map(y)
    const parts = segments(xs, points)
    const start = `M${f(xs[0])},${f(points[0])}`
    if (!parts.length) {
      body += start + "h0.01"
      continue
    }
    const last = splitTail && from + ys.length === values.length ? parts.pop() : undefined
    body += start + parts.join("")
    if (last) tail = `M${f(xs.at(-2)!)},${f(points.at(-2)!)}` + last
  }
  return { body, tail }
}

export function area(values: Values, frame: Frame) {
  return runs(values)
    .map(({ from, ys }) => {
      const xs = ys.map((_, i) => frame.x(from + i)),
        points = ys.map(frame.y)
      return `M${f(xs[0])},${f(frame.base)}L${f(xs[0])},${f(points[0])}${segments(xs, points).join("")}L${f(xs.at(-1)!)},${f(frame.base)}Z`
    })
    .join("")
}

export function band(low: Values, high: Values, frame: Frame) {
  const xs = high.map((_, i) => frame.x(i))
  const top = high.map((v) => frame.y(v ?? 0)),
    bottom = low.map((v) => frame.y(v ?? 0))
  if (!xs.length) return ""
  const back = segments([...xs].reverse(), [...bottom].reverse())
  return `M${f(xs[0])},${f(top[0])}${segments(xs, top).join("")}L${f(xs.at(-1)!)},${f(bottom.at(-1)!)}${back.join("")}Z`
}

/** Upright bars that start at zero and are rounded only at the end that carries the value. */
export function bars(values: Values, { x, y, base }: Frame, width: number) {
  let up = "",
    down = ""
  values.forEach((v, i) => {
    if (v === null) return
    const end = y(v),
      tall = Math.abs(base - end)
    if (tall < 0.4) return
    const left = x(i) - width / 2,
      right = left + width
    const r = Math.min(4, width / 2, tall)
    const inward = end < base ? r : -r
    const d = `M${f(left)},${f(base)}V${f(end + inward)}Q${f(left)},${f(end)} ${f(left + r)},${f(end)}H${f(right - r)}Q${f(right)},${f(end)} ${f(right)},${f(end + inward)}V${f(base)}Z`
    if (end < base) up += d
    else down += d
  })
  return { up, down }
}
