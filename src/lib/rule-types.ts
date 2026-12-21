export const conditions = {
  stock: "Stock falls below",
  margin: "Profit margin falls below",
  sales: "Sales fall by at least",
  feedback: "Negative feedback arrives",
  target: "Monthly sales reach",
  refunds: "Refunds reach a share of sales",
  dispatch: "Dispatch deadline passes",
}
export const effects = {
  task: "Create an internal task",
  notify: "Notify a teammate",
  report: "Draft a private report",
}
export type Kind = keyof typeof conditions
export type Effect = keyof typeof effects
export type RuleConfig = {
  name: string
  trigger_kind: Kind
  threshold: number
  period_days: number
  effect: Effect
  member_id: string | null
}
export type Rule = RuleConfig & {
  id: string
  agency_id: string
  client_id: string
  store_id: string
  creator_id: string | null
  enabled: boolean
  revision: number
  checked_at: string | null
  last_result: string | null
}
export type Outcome = { met: boolean | null; message: string }
export type RuleEvent = {
  id: string
  client_id: string
  store_id: string
  summary: string
  effect: Effect
  resource_id: string | null
  created_at: string
}
export type RulesView = { rules: Rule[]; history: RuleEvent[] }
export const rolling = (kind: Kind) => ["sales", "margin", "refunds"].includes(kind)
export const noLimit = (kind: Kind) => kind === "feedback" || kind === "dispatch"
export const defaultLimit: Record<Kind, number> = {
  stock: 10,
  margin: 15,
  sales: 30,
  feedback: 0,
  target: 1000000,
  refunds: 10,
  dispatch: 0,
}
