import { test } from "node:test"
import assert from "node:assert/strict"
import { conditions, defaultLimit, type Kind, type RuleConfig } from "./rule-types"
import { lastReading, ruleKinds, ruleWords } from "./rule-words"

const rule = (over: Partial<RuleConfig>): RuleConfig => ({
  name: "A rule",
  trigger_kind: "stock",
  threshold: 10,
  period_days: 7,
  effect: "task",
  member_id: "m1",
  ...over,
})
const read = (over: Partial<RuleConfig>, person: string | undefined = "Jamie Lee", store = "Forma UK") =>
  ruleWords(rule(over), store, person)
    .map((w) => w.text)
    .join("")

test("every kind of rule reads as one plain sentence", () => {
  assert.equal(read({}), "When stock falls below 10 units at Forma UK, create a task for Jamie Lee.")
  assert.equal(
    read({ trigger_kind: "sales", threshold: 30, effect: "report" }),
    "When sales fall by at least 30% over 7 days at Forma UK, draft a report.",
  )
  assert.equal(
    read({ trigger_kind: "refunds", threshold: 5, period_days: 30, effect: "notify" }),
    "When refunds reach 5% of sales over 30 days at Forma UK, notify Jamie Lee.",
  )
  assert.equal(
    read({ trigger_kind: "target", threshold: 1000000, effect: "report" }),
    "When sales this month reach £10,000 at Forma UK, draft a report.",
  )
  assert.equal(
    read({ trigger_kind: "feedback", threshold: 0 }),
    "When negative feedback arrives at Forma UK, create a task for Jamie Lee.",
  )
  assert.equal(
    read({ threshold: 1 }, "J. R."),
    "When stock falls below 1 unit at Forma UK, create a task for J. R.",
  )
  for (const kind of Object.keys(conditions) as Kind[])
    assert.match(
      read({ trigger_kind: kind, threshold: defaultLimit[kind], effect: ruleKinds[kind].effect }),
      /^When .+\.$/,
    )
})

test("a rule whose teammate has left says so and still ends properly", () => {
  const text = ruleWords(rule({ member_id: "gone" }), "Forma UK")
  assert.equal(
    text.map((w) => w.text).join(""),
    "When stock falls below 10 units at Forma UK, create a task for someone who has left.",
  )
  assert.ok(text.find((w) => w.text === "someone who has left")?.chosen)
})

test("the last check is read back in the words of the page", () => {
  const last = (last_result: string | null, trigger_kind: Kind = "stock") =>
    lastReading({ last_result, trigger_kind })
  assert.equal(last(null), null)
  assert.deepEqual(last("No match · No listings below 10 units."), {
    label: "All clear",
    tone: "good",
    detail: "No listings below 10 units.",
  })
  assert.equal(last("No match · £900.00 so far this month, against £10,000.00.", "target")?.label, "Not yet")
  assert.deepEqual(last("Paused because the teammate no longer has access."), {
    label: "Paused by itself",
    tone: "warn",
    detail: "The teammate no longer has access.",
  })
  assert.equal(
    last("Waiting · Waiting for orders up to 2026-12-21.")?.detail,
    "Waiting for orders up to 21 Dec 2026.",
  )
  assert.deepEqual(last("Something new"), { label: "Checked", tone: "plain", detail: "Something new" })
})
