const DAY = 86_400_000

export function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function parseDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new RangeError("Use YYYY-MM-DD dates.")
  const ms = Date.parse(value + "T00:00:00Z")
  if (!Number.isFinite(ms) || dateKey(new Date(ms)) !== value || ms < 0) {
    throw new RangeError("Invalid calendar date.")
  }
  return ms
}

export function shiftDate(value: string, days: number): string {
  const shifted = dateKey(new Date(parseDate(value) + days * DAY))
  if (shifted.length !== 10) throw new RangeError("Unsupported calendar date.")
  return shifted
}

/** Dates in the UI and CSV are inclusive. SQL uses [start, endExclusive) in UTC. */
export function period(start: string, end: string) {
  const days = (parseDate(end) - parseDate(start)) / DAY + 1
  if (days < 1 || days > 366) {
    throw new RangeError("Select a period of 1 to 366 days.")
  }
  return {
    start,
    end,
    days,
    endExclusive: shiftDate(end, 1),
    previousStart: shiftDate(start, -days),
    previousEnd: shiftDate(start, -1),
  }
}

export function percentageChange(current: number | null, previous: number | null) {
  if (current === null || previous === null || previous === 0) return null
  return Math.round(((current - previous) * 1000) / Math.abs(previous)) / 10
}

/** A UTF-8 BOM keeps currency symbols and product names intact in Excel. */
export function encodeCsv(rows: Array<Array<string | number | null>>): string {
  function cell(value: string | number | null) {
    if (value === null) return ""
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new RangeError("Invalid export amount.")
      return String(value)
    }
    // User- and marketplace-provided text must never be parsed as formulas.
    const safe = /^[\s\u0000-\u001f]*[=+@\-\uFF1D\uFF0B\uFF20\uFF0D]|^[\t\r\n]/u.test(value)
      ? "'" + value
      : value
    return '"' + safe.replace(/"/g, '""') + '"'
  }
  return "\ufeff" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n"
}
