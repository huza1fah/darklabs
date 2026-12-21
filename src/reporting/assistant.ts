import type { Tx } from "../db"
import { getDashboard, resolveScope } from "./dashboard"
import { period } from "./period"
import type { AssistantTool, Dashboard, Scope, Totals } from "./types"

const currency = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" })
const money = (value: number) => currency.format(value / 100)
const count = (n: number) => n.toLocaleString("en-GB")
const signed = (value: number) => (value > 0 ? "+" : "") + money(value)
const direction = (value: number) => (value > 0 ? "rose" : value < 0 ? "fell" : "held steady")

function coverage(d: Dashboard) {
  const { orders, reconciled } = d.totals
  const freshness = d.perStore.map(
    (s) =>
      s.name +
      " · " +
      (s.lastSyncedAt ? s.lastSyncedAt.slice(0, 16).replace("T", " ") + " UTC" : "Awaiting import"),
  )
  return [`${count(reconciled)} of ${count(orders)} imported orders reconciled.`, ...freshness].join("\n")
}

function profitLine(t: Totals) {
  if (t.profit !== null) {
    const expenses = t.shipping + t.packaging + t.advertising
    const coverage =
      t.orders > 0
        ? ` Shipping, packaging and advertising expenses were recorded for ${count(t.expensesRecorded)} of ${count(t.orders)} orders.`
        : ""
    return `Profit after recorded costs was ${money(t.profit)}. Deductions included ${money(t.refunds)} in refunds, ${money(t.fees!)} in fees, ${money(t.costs!)} in product costs${t.expensesRecorded ? " and " + money(expenses) + " in order expenses" : ""}.${coverage}`
  }
  const absent = [
    ...(t.withFees < t.orders ? [`fees for ${count(t.orders - t.withFees)}`] : []),
    ...(t.costed < t.orders ? [`costs for ${count(t.orders - t.costed)}`] : []),
  ]
  return [
    `Refunds totalled ${money(t.refunds)}. Profit is pending reconciliation.`,
    ...(absent.length ? [`Missing order data includes ${absent.join(" and ")}.`] : []),
  ].join(" ")
}

function explainChange(d: Dashboard, scope: Scope) {
  const { previousStart, previousEnd } = period(scope.start, scope.end)
  const { totals: now, previous: prior, change } = d
  if (prior.orders === 0) {
    return `There were no imported sales for ${previousStart} to ${previousEnd}, so a percentage comparison is unavailable.`
  }
  const delta = now.sales - prior.sales
  const magnitude = delta ? ` by ${money(Math.abs(delta))}` : ""
  const percentage = change.sales === null || !delta ? "" : ` (${Math.abs(change.sales)}%)`
  const lines = [
    `Sales ${direction(delta)}${magnitude}${percentage} compared with ${previousStart} to ${previousEnd}.`,
  ]
  if (now.orders > 0) {
    // Hold the prior average order value fixed to isolate the effect of volume.
    const volume = Math.round((now.orders - prior.orders) * (prior.sales / prior.orders))
    lines.push(
      `Order volume moved from ${count(prior.orders)} to ${count(now.orders)} (${signed(volume)} at the previous average order value).`,
      `Average order value moved from ${money(prior.aov!)} to ${money(now.aov!)} (${signed(delta - volume)} across current orders).`,
    )
  }
  if (d.perStore.length > 1) {
    const shifts = d.perStore.map((s) => ({ name: s.name, amount: s.sales - s.previous.sales }))
    const largest = shifts.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]
    if (largest.amount) lines.push(`${largest.name} saw the largest change (${signed(largest.amount)}).`)
  }
  return lines.join(" ")
}

async function outstandingTasks(tx: Tx, scope: Scope) {
  const { agencyId, clients } = await resolveScope(tx, scope)
  const clientName = new Map(clients.map((c) => [c.id, c.name]))
  const { rows } = await tx.query<{
    client_id: string
    title: string
    due: string | null
    assignee: string | null
    total: number
  }>(
    `select t.client_id,t.title,t.due_date::text due,u.name assignee,count(*) over()::int total
       from tasks t left join "user" u on u.id=t.assignee_id
      where t.agency_id=$1 and t.client_id=any($2::text[]) and t.status <> 'done'
      order by t.due_date nulls last,(t.priority='high') desc,t.title limit 15`,
    [agencyId, [...clientName.keys()]],
  )
  if (!rows.length) return "No open tasks for the selected workspaces."
  const label =
    rows[0].total > rows.length ? `Showing the first ${rows.length} of ${rows[0].total}` : `${rows.length}`
  return [
    `${label} open ${rows.length === 1 ? "task" : "tasks"}`,
    ...rows.map((row) =>
      [clientName.get(row.client_id), row.title, row.assignee, row.due ? "Due " + row.due : "No due date"]
        .filter(Boolean)
        .join(" · "),
    ),
  ].join("\n")
}

/** Fixed, read-only tools. No SQL, prompts, network calls or actions from the request. */
export async function assistant(tx: Tx, scope: Scope, tool: AssistantTool): Promise<string> {
  if (tool === "tasks") return outstandingTasks(tx, scope)
  if (!["performance", "changes", "draft"].includes(tool)) throw new RangeError("Unknown tool.")
  const d = await getDashboard(tx, scope, tool === "changes" ? "none" : "top")
  if (!d.perStore.length) return "Connect an eBay store to start reporting."
  const t = d.totals
  const label = scope.storeId
    ? d.perStore[0].name
    : d.perClient.length === 1
      ? d.perClient[0].name
      : `${d.perClient.length} client workspaces`
  const heading = `${label} · ${scope.start} to ${scope.end} UTC`
  const sales = t.orders
    ? `Gross sales totalled ${money(t.sales)} across ${count(t.orders)} ${t.orders === 1 ? "order" : "orders"}. Average order value was ${money(t.aov!)}.`
    : "No sales have been imported for this period."
  const lines = [heading, sales]
  if (tool !== "performance") lines.push(explainChange(d, scope))
  if (tool !== "changes" && t.orders) {
    lines.push(profitLine(t))
    const top = d.products[0]
    if (top?.units > 0) {
      lines.push(
        `${top.title} led product sales with ${money(top.sales)} across ${count(top.units)} ${top.units === 1 ? "unit" : "units"}.`,
      )
    }
    if (t.attention)
      lines.push(`${t.attention} ${t.attention === 1 ? "order needs" : "orders need"} attention.`)
  }
  lines.push(coverage(d))
  return lines.join("\n\n")
}
