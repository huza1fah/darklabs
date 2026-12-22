import assert from "node:assert/strict"
import { test } from "node:test"
import { due, spokenDates, stop } from "./format"

test("stored ISO dates are shown the way people read them", () => {
  assert.equal(
    spokenDates("Sales rose compared with 2026-10-23 to 2026-11-21."),
    "Sales rose compared with 23 Oct to 21 Nov 2026.",
  )
  assert.equal(spokenDates("Data through 2026-12-21 21:22 UTC."), "Data through 21 Dec at 21:22 UTC.")
  assert.equal(spokenDates("2025-12-22 to 2026-01-20"), "22 Dec 2025 to 20 Jan 2026")
  assert.equal(spokenDates("Listing BX-2026-12 is unchanged"), "Listing BX-2026-12 is unchanged")
})

test("something that only looks like a date is left as it was written", () => {
  assert.equal(spokenDates("Ref 2026-13-45"), "Ref 2026-13-45")
})

test("a sentence ending in a name that has its own full stop gets no second one", () => {
  assert.equal(stop("Visible to North & Co."), "Visible to North & Co.")
  assert.equal(stop("Visible to Harbour"), "Visible to Harbour.")
})

test("deadlines count whole days in either direction", () => {
  assert.equal(due("2026-12-21", "2026-12-21"), "Due today")
  assert.equal(due("2026-12-22", "2026-12-21"), "Due tomorrow")
  assert.equal(due("2026-12-20", "2026-12-21"), "1 day overdue")
  assert.equal(due("2026-12-18", "2026-12-21"), "3 days overdue")
})
