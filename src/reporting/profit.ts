import { z } from "zod"
import type { Tx } from "../db"
import type { Access } from "../lib/server"

export const billable = "o.status not in ('cancelled', 'unpaid')"
export const expenseJoin = "left join order_expenses e on e.id=o.id"
// A non-existent expense row contributes no recorded expenses. Keep the
// nullable columns and coverage count so this stays distinct from confirmed £0.
export const orderProfit = `(case when o.reconciled_at is not null and ${billable}
  then (o.total::bigint-o.refund-o.fee-o.cost-coalesce(e.shipping,0)
        -coalesce(e.packaging,0)-coalesce(e.advertising,0))::float8 end)`

const minor = z.number().int().min(0).max(2147483647)

export async function saveOrderExpenses(
  tx: Tx,
  ctx: Pick<Access, "staff" | "agencyId" | "clientId" | "storeId">,
  form: unknown,
) {
  // Keep auth initialisation out of read-only reporting and scheduled jobs.
  const server: typeof import("../lib/server") = await import("../lib/server")
  const { id } = server
  server.check(ctx.staff)
  const data = z
    .strictObject({
      agencyId: id,
      clientId: id,
      storeId: id,
      orderId: id,
      shipping: minor,
      packaging: minor,
      advertising: minor,
      version: minor,
    })
    .parse(form)
  server.check(
    data.agencyId === ctx.agencyId &&
      data.clientId === ctx.clientId &&
      (!ctx.storeId || data.storeId === ctx.storeId),
  )
  const values = [
    data.agencyId,
    data.clientId,
    data.storeId,
    data.orderId,
    data.shipping,
    data.packaging,
    data.advertising,
  ]
  const match = `o.agency_id=$1 and o.client_id=$2 and o.store_id=$3 and o.id=$4
      and o.client_id in (select darklabs.clients('staff')) and ${billable}`
  // Do not silently upsert over an edit made after the form was opened.
  const saved =
    data.version === 0
      ? await tx.query(
          `insert into order_expenses (agency_id,client_id,store_id,id,shipping,packaging,advertising)
        select o.agency_id,o.client_id,o.store_id,o.id,$5,$6,$7 from orders o where ${match}
        on conflict (id) do nothing`,
          values,
        )
      : await tx.query(
          `update order_expenses e set shipping=$5,packaging=$6,advertising=$7
        from orders o where ${match} and e.id=o.id and e.version=$8`,
          [...values, data.version],
        )
  server.check(
    saved.rowCount === 1,
    "This order changed or is unavailable. Refresh before editing expenses.",
    409,
  )
}
