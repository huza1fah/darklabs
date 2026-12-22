"use client"

/**
 * Design reference: “Range Calendar With Presets” by Sean Hello (@sean0205),
 * ReUI c-calendar-16, MIT License. Independent implementation for this portal.
 * https://preview.21st.dev/%40sean0205/components/c-calendar-16
 * https://reui.io/components/calendar/c-calendar-16?base=radix
 */
import { useRef, useState } from "react"
import { enGB } from "date-fns/locale/en-GB"
import { addMonths, startOfMonth, startOfYear, subDays, subMonths } from "date-fns"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { DayPicker, TZDate } from "react-day-picker"
import { dateRange } from "@/lib/format"
import { today } from "@/lib/models"
import { dateKey, period } from "@/reporting/period"
import { useApp } from "../app"
import { useMedia } from "../bits"
import { useLiquid } from "../glass/liquid"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { Input } from "../ui/input"
import "./date-range-picker.css"

const earliest = "1970-01-01"
const latest = "9999-12-30"
const utc = (key: string) => new TZDate(key + "T00:00:00Z", "UTC")
const supported = (key: string) => key.length === 10 && key >= earliest && key <= latest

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
    return { hint: start ? "Choose the last day, or the same day again." : "Choose the first day." }
  if (!supported(start) || !supported(end)) return { error: "Use dates from 1 January 1970 onwards." }
  if (start > end) return { error: "The last day has to come after the first." }
  try {
    return { range: period(start, end) }
  } catch {
    return { error: "Choose 366 days or fewer." }
  }
}

export function DateRangePicker({ open }: { open: boolean }) {
  const { scope, route, page, show, attention } = useApp()
  const heading = useRef<HTMLHeadingElement>(null)
  const wide = useMedia("(min-width: 790px)")
  const [start, setStart] = useState(scope.start)
  const [end, setEnd] = useState(scope.end)
  const [lastMonth, setLastMonth] = useState<Date>(() => startOfMonth(utc(scope.end)))
  const [hover, setHover] = useState<Date>()
  const now = utc(today())
  const choices = presets(now)
  const active = choices.findIndex((item) => item.start === start && item.end === end)
  const { track, bead } = useLiquid(active < 0 ? null : choices[active].label, wide ? "y" : "x")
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
    <Dialog open={open} onOpenChange={(next) => !next && show(null)}>
      <DialogContent
        className="dates"
        onDismiss={() => show(null)}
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
          <header className="dates-head">
            <div>
              <DialogTitle ref={heading} tabIndex={-1} className="pr-0! outline-none">
                Dates
              </DialogTitle>
              <DialogDescription className="mt-0! text-sm!">Days start and end in UTC</DialogDescription>
            </div>
            <div className="dates-fields">
              <Input
                aria-label="First day"
                type="date"
                name="start"
                required
                min={earliest}
                max={latest}
                value={start}
                onChange={(event) => edit(event.target.value, true)}
              />
              <span className="text-ink-3">to</span>
              <Input
                aria-label="Last day"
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
          <div className="dates-body">
            <div className="dates-presets" role="group" aria-label="Quick choices" ref={track}>
              {bead}
              {choices.map(({ label }, i) => (
                <button
                  key={label}
                  type="button"
                  data-bead={label}
                  aria-pressed={i === active}
                  onClick={() => choose(i)}
                >
                  {label}
                </button>
              ))}
            </div>
            <DayPicker
              className="dates-calendar"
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
              modifiersClassNames={{ preview: "dates-preview" }}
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
                    <ChevronLeft size={17} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={17} aria-hidden="true" />
                  ),
              }}
            />
          </div>
          <footer className="dates-foot">
            <p
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={error ? "text-bad" : "text-ink-2"}
            >
              {range ? (
                <>
                  <strong className="font-semibold text-ink">
                    {range.days} {range.days === 1 ? "day" : "days"}
                  </strong>
                  , compared with {dateRange(range.previousStart, range.previousEnd, true)}
                </>
              ) : (
                error || hint
              )}
            </p>
            <div className="flex gap-2 max-sm:*:flex-1">
              <Button type="button" variant="outline" onClick={() => show(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!range}>
                Show these dates
              </Button>
            </div>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}
