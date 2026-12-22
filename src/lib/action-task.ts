import { z } from "zod"
import type { Tx } from "@/db"
import type { Dashboard, Product } from "@/reporting/types"
import { getDashboard } from "@/reporting/dashboard"
import { period, shiftDate } from "@/reporting/period"
import { today } from "./models"
import { type Access, check, id } from "./server"

const pounds = (n: number) => (n / 100).toLocaleString("en-GB", { style: "currency", currency: "GBP" })
const rules = {
  loss: "Review pricing and expenses",
  sales: "Investigate the drop in sales",
  refunds: "Check returns and product quality",
  stock: "Restock affected products",
  costs: "Request missing unit costs",
}
export type Signal = {
  key: string
  rule: keyof typeof rules
  clientId: string
  storeId: string
  store: string
  title: string
  detail: string
  priority: "high" | "medium"
  recommendation: string
  examples: string[]
}

// Both the workspace and task creation use exactly the same, scoped dashboard.
// A summary per rule keeps inventory spikes from obscuring other stores.
export function signals(d: Dashboard) {
  const items: Signal[] = []
  const byStore = new Map<string, Product[]>()
  for (const p of d.products) {
    if (!byStore.has(p.storeId)) byStore.set(p.storeId, [])
    byStore.get(p.storeId)!.push(p)
  }
  for (const s of d.perStore) {
    const products = byStore.get(s.id) ?? []
    function add(
      rule: Signal["rule"],
      high: boolean,
      title: string,
      detail: string,
      examples: string[] = [],
    ) {
      items.push({
        key: rule + "/" + s.id,
        rule,
        clientId: s.clientId,
        storeId: s.id,
        store: s.name,
        title,
        detail,
        priority: high ? "high" : "medium",
        recommendation: rules[rule],
        examples,
      })
    }
    const losses = products
      .filter((p) => p.profit != null && p.profit < 0)
      .sort((a, b) => a.profit! - b.profit!)
    if (losses.length || (s.profit != null && s.profit < 0)) {
      add(
        "loss",
        true,
        losses.length
          ? losses.length + " loss-making product" + (losses.length === 1 ? "" : "s")
          : "Negative store margin",
        (s.profit == null
          ? "Some orders still need reconciliation."
          : "Store profit is " + pounds(s.profit) + ".") +
          (s.expensesRecorded < s.orders ? " Only recorded expenses are deducted." : ""),
        losses.slice(0, 4).map((p) => (p.sku || p.title) + " · " + pounds(p.profit!)),
      )
    }
    const through = d.daily.at(-1)?.date
    if (
      (!through || (s.lastSyncedAt && s.lastSyncedAt.slice(0, 10) >= through)) &&
      s.previous.sales > 0 &&
      s.sales <= s.previous.sales * 0.75
    ) {
      add(
        "sales",
        true,
        "Sales down " + Math.abs(s.change.sales!).toFixed(1) + "%",
        pounds(s.sales) +
          " in sales, compared with " +
          pounds(s.previous.sales) +
          " in the preceding period of the same length.",
      )
    }
    if (s.sales > 0 && s.refunds >= s.sales / 10) {
      add(
        "refunds",
        true,
        "Refunds at " + ((s.refunds / s.sales) * 100).toFixed(1) + "% of sales",
        pounds(s.refunds) +
          " refunded against " +
          pounds(s.sales) +
          " in sales. Review orders for repeated issues.",
      )
    }
    const low = products.filter((p) => p.stock != null && p.stock <= 5).sort((a, b) => a.stock! - b.stock!)
    if (low.length) {
      const none = low.filter((p) => p.stock! <= 0).length
      add(
        "stock",
        none > 0,
        low.length + " product" + (low.length === 1 ? "" : "s") + " low on stock",
        (none ? none + " out of stock. " : "") +
          ("Five units or fewer are left of " + (low.length === 1 ? "it." : "each.")),
        low.slice(0, 4).map((p) => p.sku + " · " + p.stock + " left"),
      )
    }
    const missing = products.filter((p) => p.unitCost == null)
    if (missing.length) {
      const unmapped = missing.filter((p) => !p.sku).length
      add(
        "costs",
        false,
        missing.length + " missing product cost" + (missing.length === 1 ? "" : "s"),
        "Add unit costs to complete profit calculations." +
          (unmapped ? " " + unmapped + " without a SKU can be matched by exact title." : ""),
        missing.slice(0, 4).map((p) => p.sku || p.title),
      )
    }
  }
  return items.sort((a, b) => a.priority.localeCompare(b.priority) || a.store.localeCompare(b.store))
}

export async function createActionTask(tx: Tx, ctx: Access, form: Record<string, unknown>) {
  const { staff, agencyId, clientId, storeId } = ctx
  check(staff && clientId && storeId)
  const { start, end } = period(z.iso.date().parse(form.start), z.iso.date().parse(form.end))
  const assignee = id.parse(form.assignee)
  const key = id.parse(form.key)
  check(
    (
      await tx.query(
        "select 1 from memberships where user_id=$1 and agency_id=$2 and (role='admin' or (client_id=$3 and role='operator'))",
        [assignee, agencyId, clientId],
      )
    ).rowCount,
    "Select a team member with access to this client.",
    400,
  )
  const d = await getDashboard(tx, { agencyId, clientId, storeId, start, end })
  const item = signals(d).find((i) => i.key === key)
  check(item, "This alert has changed. Refresh the action centre.", 409)
  const title = Array.from((item.recommendation + " at " + item.store).replace(/[\p{Cc}]/gu, " "))
    .slice(0, 155)
    .join("")
  const description = [
    item.title,
    item.detail,
    ...item.examples.map((e) => e.replace(" · ", ": ")),
    "Reporting period " + start + " to " + end + " (UTC).",
  ].join("\n")
  const result = await tx.query(
    `insert into tasks(agency_id,client_id,title,description,assignee_id,priority,due_date,internal,action_key)
    values($1,$2,$3,$4,$5,$6,$7,true,$8)
    on conflict (agency_id,client_id,action_key) where action_key is not null and status <> 'done'
    do nothing returning id`,
    [
      agencyId,
      clientId,
      title,
      description,
      assignee,
      item.priority,
      shiftDate(today(), item.priority === "high" ? 1 : 3),
      key,
    ],
  )
  return { ok: true, created: !!result.rowCount }
}
