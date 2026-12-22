import type { Daily, Dashboard, Totals } from "@/reporting/types"
import type { Workspace } from "./models"

/**
 * Opening a client from the agency view can show most of that client's figures at once, because the agency
 * response already holds them. The server's own answer for the client replaces this a moment later.
 */
export function narrow(data: Workspace, clientId: string): Workspace | null {
  const segment = data.dashboard?.perClient.find((c) => c.id === clientId)
  if (data.clientId || !data.dashboard || !segment) return null
  const mine = <T extends { client_id: string | null }>(rows: T[]) =>
    rows.filter((row) => row.client_id === clientId)
  const { id: _id, name: _name, previous, change, ...totals } = segment
  const perStore = data.dashboard.perStore.filter((s) => s.clientId === clientId)
  const stores = new Set(perStore.map((s) => s.id))
  const dashboard: Dashboard = {
    totals,
    previous,
    change,
    perStore,
    perClient: [segment],
    daily: data.dashboard.daily.map((day) => ({
      date: day.date,
      sales: day.byClient[clientId] ?? 0,
      // Only sales are split by client in the agency response. Callers mark this view as partial, so the
      // placeholders below are never drawn as figures.
      orders: 0,
      profit: null,
      aov: null,
      refunds: 0,
      previousSales: 0,
      previousOrders: 0,
      previousProfit: null,
      previousAov: null,
      byClient: { [clientId]: day.byClient[clientId] ?? 0 },
      byStore: Object.fromEntries(Object.entries(day.byStore).filter(([id]) => stores.has(id))),
    })),
    products: data.dashboard.products.filter((p) => p.clientId === clientId),
  }
  return {
    ...data,
    clientId,
    storeId: undefined,
    dashboard,
    tasks: mine(data.tasks),
    notes: mine(data.notes),
    reports: mine(data.reports),
    notices: mine(data.notices),
    actions: data.actions.filter((a) => a.clientId === clientId),
    edits: mine(data.edits),
    feeds: data.feeds.filter((f) => stores.has(f.store_id)),
  }
}

/** What the client's owner would receive. Used for the staff preview of a client's portal. */
export function asOwner(data: Workspace, clientId: string): Workspace {
  const mine = <T extends { client_id: string | null }>(rows: T[]) =>
    rows.filter((row) => row.client_id === clientId)
  return {
    ...data,
    role: "owner",
    clientId,
    clients: data.clients.filter((c) => c.id === clientId),
    stores: mine(data.stores),
    tasks: mine(data.tasks).filter((t) => !t.internal),
    notes: mine(data.notes).filter((n) => !n.internal),
    reports: mine(data.reports).filter((r) => r.published),
    people: [],
    invitations: [],
    feeds: [],
    notices: [],
    actions: [],
    edits: mine(data.edits),
    ebaySetup: false,
    mailSetup: false,
    canInvite: false,
    agencies: data.agencies.filter((a) => a.id === data.agency.id),
  }
}

export type Point = {
  date: string
  end: string
  /** How many days the point covers. The last one can hold fewer than the rest. */
  days: number
  value: number | null
  previous: number | null
  parts: Record<string, number>
}
export type Measure = "sales" | "orders" | "profit" | "aov"

/** Groups days for longer ranges. A group with any unknown day stays unknown. */
export function series(daily: Daily[], measure: Measure, size: number, until?: string | null): Point[] {
  const total = (values: (number | null)[]) =>
    values.some((v) => v === null) ? null : values.reduce<number>((n, v) => n + v!, 0)
  const average = (sales: number | null, orders: number | null) =>
    sales !== null && orders ? Math.round(sales / orders) : null
  const points: Point[] = []
  for (let i = 0; i < daily.length; i += size) {
    const days = daily.slice(i, i + size)
    const sales = total(days.map((d) => d.sales))
    const orders = total(days.map((d) => d.orders))
    const before = {
      sales: total(days.map((d) => d.previousSales)),
      orders: total(days.map((d) => d.previousOrders)),
    }
    const [value, previous] = {
      sales: [sales, before.sales],
      orders: [orders, before.orders],
      profit: [total(days.map((d) => d.profit)), total(days.map((d) => d.previousProfit))],
      aov: [average(sales, orders), average(before.sales, before.orders)],
    }[measure]
    const parts: Record<string, number> = {}
    if (measure === "sales")
      for (const day of days)
        for (const [id, amount] of Object.entries(day.byClient)) parts[id] = (parts[id] ?? 0) + amount
    points.push({
      date: days[0].date,
      end: days[days.length - 1].date,
      days: days.length,
      value: until && days[0].date > until ? null : value,
      previous,
      parts,
    })
  }
  return points
}

export const known = (t: Totals) => ({
  fees: t.orders ? t.withFees / t.orders : 1,
  costs: t.orders ? t.costed / t.orders : 1,
  reconciled: t.orders ? t.reconciled / t.orders : 1,
  expenses: t.orders ? t.expensesRecorded / t.orders : 1,
})
