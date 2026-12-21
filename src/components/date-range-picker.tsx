"use client"

/**
 * Design reference: “Range Calendar With Presets” by Sean Hello (@sean0205),
 * ReUI c-calendar-16, MIT License. Independent implementation for this portal.
 * https://preview.21st.dev/%40sean0205/components/c-calendar-16
 * https://reui.io/components/calendar/c-calendar-16?base=radix
 */
import { useRef, useState, useSyncExternalStore } from "react"
import { enGB } from "date-fns/locale/en-GB"
import { addMonths, startOfMonth, startOfYear, subDays, subMonths } from "date-fns"
import { ArrowRight, Check, ChevronLeft, ChevronRight } from "lucide-react"
import { DayPicker, TZDate } from "react-day-picker"
import { today } from "@/lib/models"
import { dateKey, period } from "@/reporting/period"
import { date, useApp } from "./shared"
import { Button } from "./ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog"
import { Input } from "./ui/input"

const desktop = "(min-width: 790px)"
const earliest = "1970-01-01"
const latest = "9999-12-30"
const utc = (key: string) => new TZDate(key + "T00:00:00Z", "UTC")
const supported = (key: string) => key.length === 10 && key >= earliest && key <= latest

function watchSize(update: () => void) {
  const media = window.matchMedia(desktop)
  media.addEventListener("change", update)
  return () => media.removeEventListener("change", update)
}

function presets(now: Date) {
  const month = startOfMonth(now)
  const year = startOfYear(now)
  const yesterday = subDays(now, 1)
  function option(label: string, from: Date, to = now) {
    return { label, start: dateKey(from), end: dateKey(to) }
  }
  return [
    option("Today", now),
    option("Yesterday", yesterday, yesterday),
    option("Last 7 days", subDays(now, 6)),
    option("Last 30 days", subDays(now, 29)),
    option("Month to date", month),
    option("Last month", subMonths(month, 1), subDays(month, 1)),
    option("Year to date", year),
    option("Last year", subMonths(year, 12), subDays(year, 1)),
  ]
}

function comparison(start: string, end: string) {
  if (!start || !end)
    return { hint: start ? "Choose an end date or select the same day again." : "Choose a start date." }
  if (!supported(start) || !supported(end)) return { error: "Use dates from 1 January 1970 onwards." }
  if (start > end) return { error: "End date must be on or after the start date." }
  try {
    return { range: period(start, end) }
  } catch {
    return { error: "Select a range of up to 366 days." }
  }
}

export function DateRangePicker() {
  const { scope, route, page, show, attention } = useApp()
  const heading = useRef<HTMLHeadingElement>(null)
  const wide = useSyncExternalStore(
    watchSize,
    () => window.matchMedia(desktop).matches,
    () => false,
  )
  const [start, setStart] = useState(scope.start)
  const [end, setEnd] = useState(scope.end)
  const [lastMonth, setLastMonth] = useState<Date>(() => startOfMonth(utc(scope.end)))
  const [hover, setHover] = useState<Date>()
  const now = utc(today())
  const choices = presets(now)
  const active = choices.findIndex((item) => item.start === start && item.end === end)
  const { range, error, hint } = comparison(start, end)
  const from = supported(start) ? utc(start) : undefined
  const to = range ? utc(end) : undefined
  const preview =
    from && !end && hover ? { from: from < hover ? from : hover, to: from < hover ? hover : from } : undefined

  function choose(index: number) {
    const choice = choices[index]
    if (!choice) return
    setStart(choice.start)
    setEnd(choice.end)
    setLastMonth(startOfMonth(utc(choice.end)))
    setHover(undefined)
  }

  function edit(key: string, first: boolean) {
    if (first) setStart(key)
    else setEnd(key)
    setHover(undefined)
    if (!supported(key)) return
    const month = startOfMonth(utc(key))
    setLastMonth(first && wide ? addMonths(month, 1) : month)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) show(null)
      }}
    >
      <DialogContent
        className="date-range-dialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          heading.current?.focus()
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (range) route(page, { start, end }, attention)
          }}
        >
          <header className="dr-header">
            <div>
              <DialogTitle ref={heading} tabIndex={-1} className="outline-none">
                Select dates
              </DialogTitle>
              <DialogDescription>Both dates are included in UTC.</DialogDescription>
            </div>
            <div className="dr-fields">
              <Input
                aria-label="Start date"
                type="date"
                name="start"
                required
                min={earliest}
                max={latest}
                value={start}
                onChange={(event) => edit(event.target.value, true)}
              />
              <ArrowRight size={15} aria-hidden="true" />
              <Input
                aria-label="End date"
                type="date"
                name="end"
                required
                min={earliest}
                max={latest}
                value={end}
                onChange={(event) => edit(event.target.value, false)}
              />
            </div>
          </header>
          <div className="dr-layout">
            {wide ? (
              <div className="dr-presets" role="group" aria-label="Date presets">
                {choices.map(({ label }, i) => (
                  <Button
                    key={label}
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-pressed={i === active}
                    onClick={() => choose(i)}
                  >
                    {label}
                    {i === active && <Check aria-hidden="true" />}
                  </Button>
                ))}
              </div>
            ) : (
              <select
                className="dr-shortcuts"
                aria-label="Date presets"
                value={active}
                onChange={(event) => choose(Number(event.target.value))}
              >
                <option value="-1" disabled>
                  Custom dates
                </option>
                {choices.map(({ label }, i) => (
                  <option key={label} value={i}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            <DayPicker
              className="dr-calendar"
              mode="range"
              timeZone="UTC"
              locale={enGB}
              weekStartsOn={1}
              fixedWeeks
              required
              resetOnSelect
              numberOfMonths={wide ? 2 : 1}
              month={wide ? subMonths(lastMonth, 1) : lastMonth}
              startMonth={utc(earliest)}
              endMonth={utc(latest)}
              onMonthChange={(month) => setLastMonth(wide ? addMonths(month, 1) : month)}
              selected={{ from, to }}
              modifiers={{ preview }}
              modifiersClassNames={{ preview: "dr-preview" }}
              onDayMouseEnter={(day) => {
                if (!end) setHover(day)
              }}
              onDayMouseLeave={() => setHover(undefined)}
              onSelect={(next) => {
                setStart(next.from ? dateKey(next.from) : "")
                setEnd(next.to ? dateKey(next.to) : "")
                setHover(undefined)
              }}
              components={{
                Chevron: ({ orientation }) =>
                  orientation === "left" ? (
                    <ChevronLeft size={16} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={16} aria-hidden="true" />
                  ),
              }}
            />
          </div>
          <footer className="dr-footer">
            <div role="status" aria-live="polite" aria-atomic="true">
              {range ? (
                <>
                  <strong>
                    {range.days} {range.days === 1 ? "day" : "days"}
                  </strong>
                  <span className="dr-compare">
                    Previous period {date(range.previousStart, true)}
                    {range.days > 1 && " – " + date(range.previousEnd, true)}
                  </span>
                </>
              ) : (
                <span className={error ? "dr-error" : ""}>{error || hint}</span>
              )}
            </div>
            <div className="dr-actions">
              <Button type="button" variant="outline" onClick={() => show(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!range}>
                Apply dates
              </Button>
            </div>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}
