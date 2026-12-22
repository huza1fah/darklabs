"use client"
import { useState } from "react"
import { ChartSpline, Table2 } from "lucide-react"
import type { Daily } from "@/reporting/types"
import { Tip } from "../bits"
import { Segments } from "../glass/liquid"
import { Button } from "../ui/button"

/** Days or weeks. A shop that sells every few days reads better by the week, and so does a long range. */
export function useGrain(daily: Daily[], days: number) {
  const [chosen, choose] = useState<number>()
  const quiet = days > 27 && daily.filter((day) => !day.orders).length > daily.length / 4
  const size = chosen ?? (days > 92 || quiet ? 7 : 1)
  const picker = days > 27 && (
    <Segments
      size="sm"
      label="Group by"
      value={String(size)}
      onChange={(v) => choose(Number(v))}
      options={[
        { value: "1", label: "Day" },
        { value: "7", label: "Week" },
      ]}
    />
  )
  return { size, picker }
}

export function TableButton({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const text = on ? "Show the chart" : "Show as a table"
  return (
    <Tip text={text}>
      <Button variant="ghost" size="icon-sm" aria-label={text} onClick={() => onChange(!on)}>
        {on ? <ChartSpline /> : <Table2 />}
      </Button>
    </Tip>
  )
}
