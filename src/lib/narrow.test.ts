import assert from "node:assert/strict"
import test from "node:test"
import { area, bars, blend, line, resample, scale } from "@/components/charts/path"
import type { Daily } from "@/reporting/types"
import { series } from "./narrow"

const daily = (n: number, patch: (i: number) => Partial<Daily> = () => ({})): Daily[] =>
  Array.from({ length: n }, (_, i) => ({
    date: `2026-03-${String(i + 1).padStart(2, "0")}`,
    sales: 1000,
    orders: 2,
    profit: 300,
    refunds: 0,
    aov: 500,
    previousSales: 800,
    previousOrders: 1,
    previousProfit: 200,
    previousAov: 800,
    byClient: { a: 600, b: 400 },
    byStore: {},
    ...patch(i),
  }))

test("weeks add up their days and say how many they hold", () => {
  const points = series(daily(10), "sales", 7)
  assert.equal(points.length, 2)
  assert.deepEqual(points[0], {
    date: "2026-03-01",
    end: "2026-03-07",
    days: 7,
    value: 7000,
    previous: 5600,
    parts: { a: 4200, b: 2800 },
  })
  assert.equal(points[1].days, 3)
  assert.equal(points[1].value, 3000)
})

test("average order is worked out from the week's totals, not from daily averages", () => {
  const days = daily(2, (i) => (i ? { sales: 9000, orders: 1 } : { sales: 1000, orders: 9 }))
  assert.equal(series(days, "aov", 2)[0].value, 1000)
  assert.equal(
    series(
      daily(1, () => ({ sales: 0, orders: 0 })),
      "aov",
      1,
    )[0].value,
    null,
  )
})

test("one unknown day makes its week unknown", () => {
  const points = series(
    daily(14, (i) => (i === 3 ? { profit: null } : {})),
    "profit",
    7,
  )
  assert.equal(points[0].value, null)
  assert.equal(points[1].value, 2100)
})

test("days after a connection expired are unknown rather than zero", () => {
  const points = series(
    daily(5, (i) => (i > 2 ? { sales: 0, orders: 0 } : {})),
    "sales",
    1,
    "2026-03-03",
  )
  assert.deepEqual(
    points.map((p) => p.value),
    [1000, 1000, 1000, null, null],
  )
})

test("axes keep zero on a gridline and cover every value", () => {
  for (const values of [[0], [3, 7], [-420, 1310], [99999, 12], [null, 5]]) {
    const { top, bottom, ticks } = scale(values)
    assert.ok(ticks.includes(0))
    for (const v of values) if (v !== null) assert.ok(v <= top && v >= bottom)
  }
})

test("lines break at unknown values and keep an unfinished step apart", () => {
  const frame = { x: (i: number) => i * 10, y: (v: number) => 100 - v, base: 100 }
  const broken = line([1, 2, null, 4, 5], frame)
  assert.equal(broken.body.split("M").length - 1, 2)
  assert.equal(area([1, 2, null, 4, 5], frame).split("Z").length - 1, 2)
  const tail = line([1, 2, 3], frame, true)
  assert.ok(tail.tail.startsWith("M10,98C"))
  assert.equal(line([1, 2, null], frame, true).tail, "")
  assert.deepEqual(resample([0, 10], 3), [0, 5, 10])
  assert.deepEqual(resample([0, null, 10], 5), [0, null, null, null, 10])
  assert.deepEqual(blend([0, null], [10, 4], 0.5), [5, 4])
})

test("a small count gets whole steps, never a tick at one and a half orders", () => {
  assert.deepEqual(scale([0, 1]).ticks, [0, 1])
  assert.deepEqual(scale([10]).ticks, [0, 5, 10])
  for (const high of [1, 3, 7, 10, 99, 1234, 98765]) {
    const { ticks, top } = scale([0, high])
    const step = ticks[1] - ticks[0]
    assert.ok(
      Number.isInteger(step) && ticks.every((t, i) => t === i * step),
      `even whole steps up to ${high}`,
    )
    assert.ok(top >= high && ticks.length <= 6)
  }
})

test("bars leave unknown days out and tell gains from losses", () => {
  const frame = { x: (i: number) => 10 + i * 20, y: (v: number) => 50 - v, base: 50 }
  const { up, down } = bars([10, null, -20, 0], frame, 8)
  assert.equal(up.match(/M/g)?.length, 1)
  assert.match(up, /^M6,50V44Q6,40 /)
  assert.equal(down.match(/M/g)?.length, 1)
  assert.match(down, /^M46,50V66Q46,70 /)
  assert.deepEqual(bars([null, 0], frame, 8), { up: "", down: "" })
})
