import { isDemo, withAdmin, withStore } from "../db"
import { catalogues, sampleOrders, type SampleOrder } from "../reporting/sample-orders"
import { saveSampleOrders, saveSampleRating } from "../reporting/seed"
import { EbayError, owner } from "./index"

const day = 86_400_000
type Scope = readonly [agencyId: string, clientId: string, storeId: string]

/**
 * The demo has no eBay application. This stands in for the seller's approval and the import that follows, so
 * onboarding can be walked through with sample orders. It keeps the rules of a real connection: only the
 * owner of a confirmed business can approve, a new store never replaces another one, reading the seller level
 * is a choice made each time, and progress counts orders that have been saved.
 */
export async function connectSample(
  userId: string,
  {
    agencyId,
    clientId,
    storeId,
    analytics = false,
  }: { agencyId: string; clientId: string; storeId?: string; analytics?: boolean },
  pause = 620,
) {
  if (!isDemo()) throw new EbayError("Unknown action.", 404)
  const now = new Date()
  const { scope, orders } = await withAdmin(async (tx) => {
    const { agency } = await owner(tx, userId, clientId, storeId ?? null)
    if (agency !== agencyId) throw new EbayError("Store unavailable.", 404)
    const {
      rows: [client],
    } = await tx.query<{ name: string; stores: number; everywhere: number }>(
      `select c.name,(select count(*) from stores where client_id=c.id)::int stores,
              (select count(*) from stores)::int everywhere from clients c where c.id=$1`,
      [clientId],
    )
    if (storeId) {
      const {
        rows: [store],
      } = await tx.query<{ status: string; last_synced_at: Date | string | null }>(
        "select status,last_synced_at from stores where id=$1 and client_id=$2",
        [storeId, clientId],
      )
      if (store.status === "importing") throw new EbayError("This store is already importing.", 409)
      const { rows: items } = await tx.query<{
        sku: string
        title: string
        price: number
        cost: number | null
      }>(
        `select l.sku,l.title,l.price,c.unit_cost cost from listings l
         left join costs c on c.store_id=l.store_id and c.sku=l.sku where l.store_id=$1 order by l.sku`,
        [storeId],
      )
      await tx.query("update stores set status='importing',progress=0,can_analyse=$2 where id=$1", [
        storeId,
        analytics,
      ])
      const since = store.last_synced_at ? new Date(store.last_synced_at).getTime() : now.getTime() - 89 * day
      const missed = history(
        client.everywhere,
        now,
        items.map((i) => [i.sku, i.title, i.price ?? 2500, i.cost ?? 0, 0] as const),
      ).filter((o) => Date.parse(o.ordered) > since)
      const costs = new Map(items.map((i) => [i.sku, i.cost]))
      return {
        scope: [agency, clientId, storeId] as const,
        orders: missed.map((o) => {
          const unit = costs.get(o.sku) ?? null
          return {
            ...o,
            cost: unit === null ? null : unit * o.quantity,
            reconciled: unit === null ? null : o.reconciled,
          }
        }),
      }
    }
    const items = catalogues[client.everywhere % catalogues.length]
    const {
      rows: [{ id }],
    } = await tx.query<{ id: string }>(
      `insert into stores (agency_id,client_id,name,seller_id,status,progress)
       values ($1,$2,$3,'sample-' || gen_random_uuid(),'importing',0) returning id`,
      [agency, clientId, client.stores ? `${client.name} store ${client.stores + 1}` : `${client.name} UK`],
    )
    for (const [sku, title, price, , stock] of items)
      await tx.query(
        `insert into listings (agency_id,client_id,store_id,sku,title,price,stock)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [agency, clientId, id, sku, title, price, stock],
      )
    return {
      scope: [agency, clientId, id] as const,
      // eBay doesn't know what a product cost to buy, so profit stays incomplete until someone enters it.
      orders: history(client.everywhere, now, items).map((o) => ({ ...o, cost: null, reconciled: null })),
    }
  })
  // The import carries on after the reply, as it would in the worker. The dashboard polls for its progress.
  return { storeId: scope[2], imported: importHistory(scope, orders, now, pause, analytics) }
}

/** The last 89 days, which is as far back as a first import from eBay goes. */
function history(index: number, now: Date, items: (typeof catalogues)[number]) {
  if (!items.length) return []
  const shop = { agency: "", client: "", store: "", name: "", colour: "", contact: "", orders: 148, items }
  return sampleOrders(shop, index, now).rows.filter((o) => Date.parse(o.ordered) > now.getTime() - 89 * day)
}

async function importHistory(
  scope: Scope,
  orders: SampleOrder[],
  now: Date,
  pause: number,
  analytics: boolean,
) {
  const [agencyId, clientId, storeId] = scope
  const pages = 11
  const size = Math.max(1, Math.ceil(orders.length / pages))
  const wait = () => new Promise((resolve) => setTimeout(resolve, pause))
  await withStore(agencyId, clientId, storeId, (tx) =>
    tx.query(
      "insert into sync_history (agency_id,client_id,store_id,kind,status) values ($1,$2,$3,'orders','running')",
      [...scope],
    ),
  )
  for (let page = 0; page < pages; page++) {
    await wait()
    const rows = orders
      .slice(page * size, (page + 1) * size)
      .map((o) => ({ ...o, id: `${storeId}-${o.ref}-${now.getTime()}` }))
    await withStore(agencyId, clientId, storeId, async (tx) => {
      if (rows.length) await saveSampleOrders(tx, scope, rows)
      await tx.query("update stores set progress=$2 where id=$1 and status='importing'", [
        storeId,
        Math.floor((99 * (page + 1)) / pages),
      ])
    })
  }
  await wait()
  await withStore(agencyId, clientId, storeId, async (tx) => {
    await tx.query(
      "update sync_history set status='success',finished_at=now() where store_id=$1 and status='running'",
      [storeId],
    )
    await tx.query(
      `insert into sync_history (agency_id,client_id,store_id,kind,status,finished_at)
       select $1,$2,$3,kind,'success',now() from unnest(array['listings','finance','reconcile']) kind`,
      [...scope],
    )
    if (analytics) await saveSampleRating(tx, scope, "rising")
    else
      await tx.query(
        `update health_snapshots set state='consent',checked_at=now(),synced_at=null,profile=null
         where store_id=$1 and feed<>'feedback'`,
        [storeId],
      )
    await tx.query("update stores set status='connected',progress=100,last_synced_at=now() where id=$1", [
      storeId,
    ])
  })
}
