import type { Dashboard, Product, Totals } from "@/reporting/types"
import type { Client, Report, Store, Task, Workspace } from "./models"
import type { Signal } from "./action-task"
import { date, dateRange, due, gbp, num, percent, plural, relative } from "./format"
import { kept } from "./profit"

/** Plain-language findings. Every sentence is computed from the figures on the page. */
export function headline(
  d: Dashboard,
  { days, names, owner = false }: { days: number; names: Map<string, string>; owner?: boolean },
) {
  const { sales, orders } = d.totals
  const subject = owner ? "Your sales" : "Sales"
  const before = days === 1 ? "the day before" : `the previous ${days} days`
  if (!d.perStore.length)
    return {
      title: owner ? "Connect your store to see sales" : "No stores connected yet",
      detail: "Sales, orders and fees appear here once the first import finishes.",
    }
  if (!orders)
    return {
      title: "No sales in this period",
      detail: d.previous.orders
        ? `There were ${plural(d.previous.orders, "order")} in ${before}.`
        : "Choose a longer date range, or check that the store has finished importing.",
    }
  const amount = `${gbp(sales, 0)} from ${plural(orders, "order")}`
  const change = d.change.sales
  if (change === null)
    return { title: `${gbp(sales, 0)} in sales`, detail: `${amount}. Nothing to compare with yet.` }
  const level = Math.abs(change) < 0.5
  const title = level
    ? `${subject} are level`
    : `${subject} are ${change > 0 ? "up" : "down"} ${percent(change)}`
  const lines = [`${amount}, against ${gbp(d.previous.sales, 0)} in ${before}.`]
  if (d.perClient.length > 1 && !level) {
    const movers = d.perClient
      .map((c) => ({ name: names.get(c.id) ?? c.name, by: c.sales - c.previous.sales }))
      .filter((m) => m.by > 0 === change > 0 && m.by)
      .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
    if (movers[0])
      lines.push(
        change > 0
          ? `${movers[0].name} grew most, by ${gbp(movers[0].by, 0)}.`
          : `${movers[0].name} fell most, by ${gbp(-movers[0].by, 0)}.`,
      )
  }
  return { title, detail: lines.join(" ") }
}

/**
 * The last day with figures when every store in view has lost its connection. Later days are unknown, which is
 * different from a day without sales.
 */
export function knownUntil(stores: Store[]) {
  if (!stores.length || stores.some((s) => s.status !== "reconnect" || !s.last_synced_at)) return null
  return stores
    .map((s) => new Date(s.last_synced_at!).toISOString().slice(0, 10))
    .sort()
    .at(-1)!
}

/** How recent the figures are across the stores in view. A store more than two hours behind is named. */
export function updated(stores: { name: string; lastSyncedAt: string | null }[], now = Date.now()) {
  const synced = stores.filter((s) => s.lastSyncedAt)
  if (!synced.length) return "Waiting for the first import"
  const age = (s: { lastSyncedAt: string | null }) => now - Date.parse(s.lastSyncedAt!)
  const newest = Math.min(...synced.map(age))
  const behind = synced.filter((s) => age(s) - newest > 7200000)
  const oldest = synced.filter((s) => !behind.includes(s)).sort((a, b) => age(b) - age(a))[0]
  const line = "Updated " + relative(oldest.lastSyncedAt, now)
  if (!behind.length) return line
  return behind.length === 1
    ? `${line}, except ${behind[0].name}, which stopped ${relative(behind[0].lastSyncedAt, now)}`
    : `${line}, except ${behind.length} stores that have stopped`
}

/** What staff have recorded for shipping, packaging and advertising. Orders without a record are not in it. */
export const recorded = (t: Pick<Totals, "shipping" | "packaging" | "advertising">) =>
  t.shipping + t.packaging + t.advertising

/**
 * Where sales went, as far as it is known. While some stores wait for a fee or a cost, complete stores keep
 * their own figures and the rest counts as unknown. Nothing missing is treated as zero.
 */
export function spending(totals: Totals, stores: Totals[] = []) {
  const sum = (key: "profit" | "costs" | "fees") =>
    totals[key] ?? stores.reduce((n, s) => n + (s[key] ?? 0), 0)
  const profit = sum("profit"),
    costs = sum("costs"),
    fees = sum("fees"),
    expenses = recorded(totals)
  return {
    profit,
    costs,
    fees,
    expenses,
    refunds: totals.refunds,
    unknown:
      totals.profit === null
        ? Math.max(0, totals.sales - totals.refunds - profit - costs - fees - expenses)
        : 0,
    complete: stores.filter((s) => s.profit !== null).length,
  }
}

/** Days until a listing sells out at the pace of the selected period. */
export function cover(p: Product, days: number) {
  if (p.stock === null || p.units <= 0 || days <= 0) return null
  return p.stock / (p.units / days)
}

/** What a product kept from its share of sales, in percent. Its orders' fees and refunds are already out. */
export const margin = (p: Product) => kept(p.profit, p.allocatedSales)

/** eBay leaves the SKU empty on some lines. Those products are told apart by their title. */
export const productKey = (p: Pick<Product, "storeId" | "sku" | "title">) =>
  p.storeId + "/" + (p.sku || p.title)

export const lowStockDays = 7

export type Matter = {
  id: string
  tone: "critical" | "warning" | "info"
  title: string
  detail: string
  clientId?: string
} & (
  | { kind: "store"; store: Store }
  | { kind: "task"; task: Task }
  | { kind: "orders" }
  | { kind: "stock"; product: Product }
  | { kind: "report"; report: Report }
  | { kind: "signal"; signal: Signal }
  | { kind: "edits" }
)

/** The open task somebody already has for an alert. */
export const taskFor = (signal: Signal, tasks: Task[]) =>
  tasks.find((t) => t.action_key === signal.key && t.client_id === signal.clientId && t.status !== "done")

/** Everything waiting on a person, most urgent first. */
export function matters(data: Workspace, { today, days }: { today: string; days: number }): Matter[] {
  if (data.role === "viewer") return []
  const staff = data.role !== "owner"
  const result: Matter[] = []
  for (const store of data.stores) {
    if (data.portalOnly || store.status !== "reconnect") continue
    if (data.clientId && store.client_id !== data.clientId) continue
    result.push({
      id: "store-" + store.id,
      kind: "store",
      tone: "critical",
      store,
      clientId: store.client_id,
      // Staff can't approve access for a client. Their part is to ask.
      title: staff ? `${store.name} is disconnected` : `Reconnect ${store.name}`,
      detail: store.last_synced_at
        ? `eBay access expired. No new orders since ${date(store.last_synced_at)}.`
        : "eBay access expired before the first import finished.",
    })
  }
  const waiting = data.dashboard?.totals.attention ?? 0
  if (waiting) {
    const where = data.dashboard!.perClient.filter((c) => c.attention)
    result.push({
      id: "orders",
      kind: "orders",
      tone: "warning",
      clientId: where.length === 1 ? where[0].id : undefined,
      title: `${plural(waiting, "order")} to dispatch`,
      detail:
        where.length > 1
          ? where.map((c) => `${c.name} ${num(c.attention)}`).join(", ")
          : "Paid and not yet marked as sent.",
    })
  }
  for (const task of data.tasks) {
    if (task.status === "done" || !task.due_date || task.due_date > today) continue
    result.push({
      id: "task-" + task.id,
      kind: "task",
      tone: task.due_date < today ? "critical" : "warning",
      task,
      clientId: task.client_id,
      title: task.title,
      detail: due(task.due_date, today),
    })
  }
  // An edit waits on the client first. Once they approve it, it waits on the agency.
  for (const { client_id: clientId, pending, approved } of data.edits) {
    const count = staff ? approved : pending
    if (!count) continue
    result.push({
      id: "edits-" + clientId,
      kind: "edits",
      tone: staff ? "info" : "warning",
      clientId,
      title: staff
        ? `${plural(count, "approved edit")} to put on eBay`
        : `${plural(count, "listing edit")} to approve`,
      detail: staff
        ? "The client has said yes to the new text."
        : "Nothing changes on eBay before you decide.",
    })
  }
  // Losses, a drop in sales and heavy refunds. Stock and costs have rows and counts of their own.
  for (const signal of staff ? data.actions : [])
    if (["loss", "sales", "refunds"].includes(signal.rule) && !taskFor(signal, data.tasks))
      result.push({
        id: "signal-" + signal.key,
        kind: "signal",
        tone: "warning",
        signal,
        clientId: signal.clientId,
        title: signal.title,
        detail: signal.store,
      })
  const low = (data.dashboard?.products ?? [])
    .map((product) => ({ product, left: cover(product, days) }))
    .filter((p): p is { product: Product; left: number } => p.left !== null && p.left < lowStockDays)
    .sort((a, b) => a.left - b.left)
    .slice(0, 3)
  for (const { product, left } of low)
    result.push({
      id: "stock-" + productKey(product),
      kind: "stock",
      tone: "warning",
      product,
      clientId: product.clientId,
      title: product.title,
      detail: product.stock
        ? `${num(product.stock)} left, about ${plural(Math.max(1, Math.round(left)), "day")} at this pace`
        : "Out of stock",
    })
  if (staff)
    for (const report of data.reports)
      if (!report.published)
        result.push({
          id: "report-" + report.id,
          kind: "report",
          tone: "info",
          report,
          clientId: report.client_id,
          title: `Review “${report.title}”`,
          detail: `Draft for ${dateRange(report.period_start, report.period_end)}`,
        })
  const order = { critical: 0, warning: 1, info: 2 }
  return result.sort((a, b) => order[a.tone] - order[b.tone])
}

/** Target intervals of the background imports, in minutes. */
export const feedTargets: Record<string, { label: string; every: number; cadence: string }> = {
  orders: { label: "Orders", every: 5, cadence: "every 5 min" },
  listings: { label: "Listings", every: 45, cadence: "every 45 min" },
  finance: { label: "Fees", every: 60, cadence: "hourly" },
  reconcile: { label: "Reconciliation", every: 1440, cadence: "nightly" },
}

/** 1 when just synced, 0 once three intervals have been missed. */
export function freshness(kind: string, finishedAt: string | null, now = Date.now()) {
  const target = feedTargets[kind]
  if (!target || !finishedAt) return 0
  const age = (now - new Date(finishedAt).getTime()) / 60000
  return Math.max(0, Math.min(1, 1 - (age - target.every) / (target.every * 3)))
}

export const onboardingSteps = [
  "Invitation",
  "Login",
  "Business details",
  "eBay approval",
  "Order history",
] as const

/**
 * How far a client has got with setup, from what the workspace already knows. A later step counts as proof of
 * the earlier ones, because staff can also add clients that never needed an invitation.
 */
export function onboarding(data: Workspace, client: Client) {
  const stores = data.stores.filter((s) => s.client_id === client.id)
  const owner = data.people.some((p) => p.client_id === client.id && p.role === "owner")
  const invited = data.invitations.some((i) => i.client_id === client.id && i.role === "owner")
  const importing = stores.find((s) => s.status === "importing" && !s.last_synced_at)
  const reached = [
    invited || owner,
    owner,
    client.business_confirmed,
    stores.some((s) => s.status !== "pending"),
    stores.some((s) => !!s.last_synced_at),
  ].slice(0, data.portalOnly ? 3 : 5)
  const done = reached.lastIndexOf(true) + 1
  const total = reached.length
  const label =
    done === total
      ? "Live"
      : importing
        ? `Importing history, ${importing.progress}%`
        : done === 0
          ? data.role === "admin"
            ? "Not invited yet"
            : "No login yet"
          : [
              "Invitation sent",
              "Confirming business details",
              data.portalOnly ? "Live" : "Ready to connect eBay",
              "Waiting for the first import",
            ][done - 1]
  return { done, total, label, complete: done === total, progress: importing?.progress }
}

/**
 * Splits a change in sales into volume and basket size. The previous average order value is held fixed to
 * isolate volume, which is the same arithmetic the reporting service writes about.
 */
export function movement({ totals, previous }: Pick<Dashboard, "totals" | "previous">) {
  if (!previous.orders || !totals.orders) return null
  const change = totals.sales - previous.sales
  const orders = totals.orders - previous.orders
  const volume = Math.round(orders * (previous.sales / previous.orders))
  return { change, orders, volume, basket: change - volume }
}
