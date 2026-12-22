import { gbp, plural, sentence, spokenDates } from "./format"
import { type Effect, type Kind, type Rule, type RuleConfig, noLimit, rolling } from "./rule-types"

/** Everything people read about an automation. The rules themselves live in `rules.ts`. */
type KindWords = {
  /** What a new rule is called until somebody renames it. It becomes the title of its tasks and reports. */
  name: string
  /** What it watches for, as an answer to that question. */
  about: string
  /** What the team usually wants done about it. */
  effect: Effect
  /** Follows "When". */
  when: string
  /** Between the number and the store, for a number that is a share of something. */
  of?: string
  note: string
}
export const ruleKinds: Record<Kind, KindWords> = {
  stock: {
    name: "Restock low inventory",
    about: "Low stock",
    effect: "task",
    when: "stock falls below",
    note: "Looks at every listing whose stock eBay reports.",
  },
  sales: {
    name: "Investigate a sales drop",
    about: "A drop in sales",
    effect: "report",
    when: "sales fall by at least",
    note: "Compared with the same number of days before. Days are UTC, and today counts once it’s over.",
  },
  feedback: {
    name: "Review negative feedback",
    about: "Negative feedback",
    effect: "task",
    when: "negative feedback arrives",
    note: "Looks at feedback nobody has marked as reviewed on Account health.",
  },
  dispatch: {
    name: "Resolve late dispatches",
    about: "Late dispatches",
    effect: "notify",
    when: "a dispatch deadline passes",
    note: "Looks at orders still waiting to be sent after the time eBay gave.",
  },
  margin: {
    name: "Check order margins",
    about: "A thin profit margin",
    effect: "notify",
    when: "the profit margin falls below",
    note: "After every recorded expense, so it waits while fees or product costs are missing. Days are UTC, and today counts once it’s over.",
  },
  refunds: {
    name: "Investigate refunds",
    about: "A lot of refunds",
    effect: "task",
    when: "refunds reach",
    of: "of sales",
    note: "Days are UTC, and today counts once it’s over.",
  },
  target: {
    name: "Celebrate a monthly milestone",
    about: "A monthly sales target",
    effect: "report",
    when: "sales this month reach",
    note: "Starts again on the first of each month.",
  },
}

export const ruleEffects: Record<Effect, { does: string; note: string }> = {
  task: {
    does: "create a task",
    note: "Only your team sees the task. It’s high priority and due the next day.",
  },
  notify: { does: "notify", note: "The message waits under their bell." },
  report: { does: "draft a report", note: "The report stays private until somebody publishes it." },
}

const amount = (kind: Kind, limit: number) =>
  kind === "stock" ? plural(limit, "unit") : kind === "target" ? gbp(limit, limit % 100 ? 2 : 0) : limit + "%"

/** A part of a rule's sentence. The parts somebody chose stand out in it. */
export type Word = { text: string; chosen?: boolean; store?: boolean }

/** The whole rule as one sentence. */
export function ruleWords(rule: RuleConfig, store?: string, person?: string): Word[] {
  const { trigger_kind: kind, effect } = rule
  const { when, of } = ruleKinds[kind]
  const words: Word[] = [{ text: "When " + when }]
  if (!noLimit(kind)) words.push({ text: " " }, { text: amount(kind, rule.threshold), chosen: true })
  if (of) words.push({ text: " " + of })
  if (rolling(kind)) words.push({ text: " over " }, { text: plural(rule.period_days, "day"), chosen: true })
  if (store) words.push({ text: " at " }, { text: store, chosen: true, store: true })
  words.push({ text: ", " + ruleEffects[effect].does })
  if (effect === "report") return [...words, { text: "." }]
  // Somebody who leaves takes their membership with them. The rule pauses itself at its next check.
  words.push(
    { text: effect === "task" ? " for " : " " },
    { text: person ?? "someone who has left", chosen: true },
  )
  return person?.endsWith(".") ? words : [...words, { text: "." }]
}

export type Reading = { label: string; tone: "good" | "warn" | "brand" | "plain"; detail: string }
const readings: Record<string, Omit<Reading, "detail">> = {
  "No match": { label: "All clear", tone: "good" },
  Waiting: { label: "Can’t tell yet", tone: "warn" },
  "Already handled": { label: "Already handled", tone: "plain" },
  "Task already open": { label: "Its task is still open", tone: "plain" },
  "Task created": { label: "Task created", tone: "brand" },
  "Notification sent": { label: "Teammate notified", tone: "brand" },
  "Draft created": { label: "Report drafted", tone: "brand" },
}

/** What the last check came to. */
export function lastReading(rule: Pick<Rule, "last_result" | "trigger_kind">): Reading | null {
  const text = rule.last_result
  if (!text) return null
  const [, reason] = /^Paused because (.+)$/.exec(text) ?? []
  if (reason) return { label: "Paused by itself", tone: "warn", detail: sentence(reason) }
  const cut = text.indexOf(" · ")
  const known = readings[text.slice(0, cut)]
  if (!known) return { label: "Checked", tone: "plain", detail: spokenDates(text) }
  const detail = spokenDates(text.slice(cut + 3))
  // Being short of a sales target is no all-clear.
  if (known.tone === "good" && rule.trigger_kind === "target")
    return { ...known, label: "Not yet", tone: "plain", detail }
  return { ...known, detail }
}
