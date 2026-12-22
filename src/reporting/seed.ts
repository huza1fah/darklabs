import type { Tx } from "../db"
import type { SellerProfile } from "../ebay/health-sync"
import { dateKey, shiftDate } from "./period"
import { seedAdvertising } from "./advertising-finance"
import { sampleContent, sampleDrafts } from "./sample-listings"
import { sampleOrders, shops, type SampleOrder, type SampleShop } from "./sample-orders"

const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" })

/**
 * Saves sample orders in one round trip, preserving the same foreign keys and reconciliation evidence as a
 * background import.
 */
export async function saveSampleOrders(
  tx: Tx,
  scope: readonly [string, string, string],
  rows: SampleOrder[],
) {
  await tx.query(
    `with batch as materialized (
       select * from jsonb_to_recordset($4::jsonb) as i(
         id text,ref text,sku text,title text,quantity int,total int,refund int,fee int,
         cost int,status text,ordered timestamptz,reconciled timestamptz,attention bool)
     ), incoming as (
       insert into orders (agency_id,client_id,store_id,id,order_ref,ordered_at,status,
                           total,refund,fee,cost,reconciled_at,needs_attention,ship_by)
       select $1,$2,$3,id,ref,ordered,status,total,refund,fee,cost,reconciled,attention,
              case when status='awaiting_dispatch'
                then date_trunc('day',ordered at time zone 'UTC') at time zone 'UTC' + interval '1 day -1 second' end
       from batch returning id
     ), lines as (
       insert into order_items (agency_id,client_id,store_id,order_id,sku,title,quantity,amount)
       select $1,$2,$3,id,sku,title,quantity,total from batch join incoming using(id)
     )
     insert into finance_transactions
       (agency_id,client_id,store_id,transaction_id,order_ref,kind,amount,fee,occurred_at)
       select $1,$2,$3,id,ref,'SALE',total,fee,ordered from batch where fee is not null
       union all
       select $1,$2,$3,id || '-refund',ref,'REFUND',-refund,0,ordered + interval '1 day'
       from batch where refund > 0 and fee is not null`,
    [...scope, JSON.stringify(rows)],
  )
}

type Level = SellerProfile["level"]
type Rating = { level: Level; metrics: SellerProfile["metrics"] }
const rating = (level: Level, orders: number, defects: number, late: number, tracked: number): Rating => ({
  level,
  metrics: [
    { name: "Transaction defect rate", value: `${defects} / ${orders}`, level: "TOP_RATED" },
    {
      name: "Late shipment rate",
      value: `${late} / ${orders}`,
      level: late / orders > 0.03 ? "ABOVE_STANDARD" : "TOP_RATED",
    },
    {
      name: "Tracking uploaded on time and validated",
      value: `${tracked} / ${orders}`,
      level: tracked / orders < 0.95 ? "ABOVE_STANDARD" : "TOP_RATED",
    },
    { name: "Cases closed without seller resolution", value: `0 / ${orders}`, level: "TOP_RATED" },
  ],
})
const ratings = {
  rising: [rating("ABOVE_STANDARD", 1162, 5, 27, 1094), rating("TOP_RATED", 1186, 4, 25, 1131)],
  falling: [rating("TOP_RATED", 1019, 3, 28, 978), rating("ABOVE_STANDARD", 1043, 4, 36, 1001)],
} satisfies Record<string, [now: Rating, next: Rating]>

/** Stands in for eBay's seller ratings, which a real store's owner allows separately. */
export async function saveSampleRating(
  tx: Tx,
  scope: readonly [string, string, string],
  course: keyof typeof ratings,
) {
  const [now, next] = ratings[course]
  await tx.query("update stores set can_analyse=true where id=$1", [scope[2]])
  await tx.query(
    `insert into health_snapshots (agency_id,client_id,store_id,feed,state,synced_at,profile)
     values ($1,$2,$3,'feedback','ok',now(),null), ($1,$2,$3,'current','ok',now(),$4::jsonb),
            ($1,$2,$3,'projected','ok',now(),$5::jsonb)
     on conflict (store_id,feed) do update set state='ok',checked_at=now(),synced_at=now(),profile=excluded.profile`,
    [...scope, JSON.stringify(now), JSON.stringify(next)],
  )
}

/** Cases as a team would keep them. References only, as in the real tables. */
async function seedHealth(tx: Tx) {
  await saveSampleRating(tx, ["darklabs", "form", "forma-uk"], "rising")
  await saveSampleRating(tx, ["darklabs", "north", "north-uk"], "falling")
  await tx.query(
    `insert into health_events
       (agency_id,client_id,store_id,kind,reference,source,occurred_at,due_at,resolved_at)
     select 'darklabs',client,store,kind,reference,source,
            day - ago * interval '1 day' + interval '9 hours',
            day + due * interval '1 day' + interval '23:59:59',
            day - reviewed * interval '1 day' + interval '15 hours'
     from (select date_trunc('day',now() at time zone 'UTC') at time zone 'UTC' as day) clock,
          (values ('form','forma-uk','feedback','2261840917025','ebay',5,null::int,null::int),
                  ('form','forma-uk','return','5313092846','staff',3,2,null),
                  ('form','forma-uk','return','5312871155','staff',19,-12,14),
                  ('north','north-uk','dispute','5000182264','staff',4,1,null),
                  ('north','north-uk','feedback','2261733384019','ebay',12,null,10))
          as cases (client,store,kind,reference,source,ago,due,reviewed)`,
  )
}

/** Listing edits part-way through review, each written for the listing as it stands. */
async function seedDrafts(tx: Tx, owner: string) {
  const { snapshot } = await import("../lib/listing-review")
  const { rows } = await tx.query<Parameters<typeof snapshot>[0] & { id: string }>(
    "select id,sku,title,description,condition,aspects from listings where sku=any($1::text[])",
    [sampleDrafts.map((d) => d.sku)],
  )
  for (const { sku, status, title, description, feedback = null } of sampleDrafts) {
    const listing = rows.find((r) => r.sku === sku)!
    const decided = status === "approved" || status === "rejected"
    await tx.query(
      `insert into listing_drafts (id,agency_id,client_id,store_id,source_hash,title,description,status,
                                   version,feedback,reviewed_by,reviewed_at)
       select id,agency_id,client_id,store_id,$2,$3,$4,$5,$6,$7,$8,
              case when $8::text is not null then now() - interval '26 hours' end
       from listings where id=$1`,
      [
        listing.id,
        snapshot(listing),
        title,
        description,
        status,
        { draft: 1, pending: 2, approved: 3, rejected: 3 }[status],
        feedback,
        decided ? owner : null,
      ],
    )
  }
}

async function seedStore(tx: Tx, shop: SampleShop, index: number, now: Date) {
  const { agency, client, store, name, colour, contact, items, offline } = shop
  const { rows, lastSync } = sampleOrders(shop, index, now)
  const scope = [agency, client, store] as const
  await tx.query(
    `insert into clients (agency_id,id,name,contact_email,avatar_color,business_confirmed)
     values ($1,$2,$3,$4,$5,true)`,
    [agency, client, name, contact, colour],
  )
  await tx.query(
    `insert into stores (agency_id,client_id,id,name,status,last_synced_at,progress,seller_id)
     values ($1,$2,$3,$4,$5,$6,100,$7)`,
    [...scope, name + " UK", offline ? "reconnect" : "connected", lastSync, "sample-" + store],
  )
  await tx.query(
    `insert into sync_history (agency_id,client_id,store_id,kind,status,started_at,finished_at)
     select $1,$2,$3,kind,'success',$4::timestamptz - interval '12 seconds',$4::timestamptz
     from unnest(array['orders','listings','finance','reconcile']) kind`,
    [...scope, lastSync],
  )
  if (offline)
    await tx.query(
      `insert into sync_history (agency_id,client_id,store_id,kind,status,started_at,finished_at,error)
     values ($1,$2,$3,'orders','failed',$4::timestamptz + interval '5 minutes',
       $4::timestamptz + interval '5 minutes','Seller authorisation expired. Reconnect eBay.')`,
      [...scope, lastSync],
    )
  for (const [sku, title, price, unitCost, stock] of items) {
    const { description, condition, aspects } = sampleContent[sku] ?? {}
    await tx.query(
      `insert into listings (agency_id,client_id,store_id,sku,title,price,stock,description,condition,aspects)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        ...scope,
        sku,
        title,
        price,
        stock,
        description ?? null,
        condition ?? null,
        aspects ? JSON.stringify(aspects) : null,
      ],
    )
    await tx.query(`insert into costs (agency_id,client_id,store_id,sku,unit_cost) values ($1,$2,$3,$4,$5)`, [
      ...scope,
      sku,
      unitCost,
    ])
  }
  await saveSampleOrders(tx, scope, rows)
  const today = dateKey(now)
  const report = async (days: number, published: boolean) => {
    const start = shiftDate(today, 1 - days)
    const selected = rows.filter((o) => o.ordered.slice(0, 10) >= start)
    const sales = selected.reduce((sum, o) => sum + o.total, 0)
    const refunds = selected.reduce((sum, o) => sum + o.refund, 0)
    const profit = selected.reduce((sum, o) => {
      if (o.fee === null || o.cost === null || !o.reconciled) throw new Error("Incomplete sample report")
      return sum + o.total - o.refund - o.fee - o.cost
    }, 0)
    const body = [
      `${name} recorded ${gbp.format(sales / 100)} in gross sales across ${selected.length} orders.`,
      `Refunds totalled ${gbp.format(refunds / 100)}. Profit after refunds, fees and product costs was ${gbp.format(profit / 100)}.`,
      `All ${selected.length} imported orders were reconciled. Data through ${lastSync.slice(0, 16).replace("T", " ")} UTC.`,
      ...(offline ? ["Reconnect eBay to bring this report up to date."] : []),
    ].join("\n\n")
    await tx.query(
      `insert into reports (agency_id,client_id,title,period_start,period_end,body,published)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [
        agency,
        client,
        days === 7 ? "Weekly performance review" : "Monthly performance review",
        start,
        today,
        body,
        published,
      ],
    )
  }
  await report(30, true)
  if (client === "form") await report(7, false)
}

/** The embedded database never gathers statistics by itself, and without them it joins these tables the slow way. */
const gatherStatistics = (tx: Tx) =>
  tx.query("analyze orders,order_items,finance_transactions,stores,listings,costs,advertising_campaigns")

/** Called once inside the isolated demo bootstrap transaction. */
export async function seedData(tx: Tx, users: Record<string, string>) {
  const now = new Date()
  await tx.query(
    `insert into agencies (id,name,brand_color)
     values ('darklabs','DarkLabs','#6455e9'), ('harbour','Harbour Commerce','#136e85')`,
  )
  for (const [index, shop] of shops.entries()) await seedStore(tx, shop, index, now)
  await gatherStatistics(tx)
  await seedAdvertising(tx)
  await seedHealth(tx)
  const { admin, operator, owner, viewer, other } = users
  await seedDrafts(tx, owner)
  await tx.query(
    `insert into memberships (agency_id,client_id,user_id,role) values
       ('darklabs',null,$1,'admin'), ('darklabs','form',$2,'operator'),
       ('darklabs','north',$2,'operator'), ('darklabs','form',$3,'owner'),
       ('darklabs','form',$4,'viewer'), ('harbour',null,$5,'admin')`,
    [admin, operator, owner, viewer, other],
  )
  await tx.query(
    `insert into tasks (agency_id,client_id,title,description,assignee_id,status,priority,due_date,internal)
     values
       ('darklabs','orbit','Reconnect eBay account','Ask the store owner to renew eBay access and check the next sync.',$1,'todo','high',$4::date,true),
       ('darklabs','form','Review orders awaiting dispatch','Confirm dispatch dates and upload tracking for open shipments.',$2,'in_progress','high',$4::date,false),
       ('darklabs','north','Follow up on delayed dispatch','Check yesterday’s open order with the warehouse and add tracking when it ships.',$2,'todo','high',$4::date+1,true),
       ('darklabs','form','Confirm cushion stock','Check the units remaining for the washed linen cushion pair.',$3,'todo','medium',$4::date+2,false),
       ('darklabs','north','Review trail jacket pricing','Check margin against the new supplier quote.',$1,'in_progress','medium',$4::date+3,true),
       ('darklabs','form','Publish weekly report','Review the draft with the account lead before publishing.',$1,'todo','low',$4::date+4,true),
       ('darklabs','north','Update product costs','Reconcile the backpack and fleece inventory.',$2,'done','medium',$4::date-2,false),
       ('harbour','sail','Review mooring line inventory','Confirm remaining stock.',$5,'todo','medium',$4::date+1,false)`,
    [admin, operator, owner, dateKey(now), other],
  )
  await tx.query(
    `insert into notes (agency_id,client_id,body,author_id,internal) values
       ('darklabs','form','Check dispatch capacity before increasing promoted listings spend.',$1,true),
       ('darklabs','form','The monthly report is ready. Eight cushion pairs remain in stock. Please confirm the next delivery date.',$2,false),
       ('darklabs','north','The supplier quote is in review. Keep current pricing until costs are confirmed.',$2,true),
       ('darklabs','orbit','Your eBay connection needs attention. Reconnect to resume automatic imports.',$1,false)`,
    [admin, operator],
  )
  await gatherStatistics(tx)
}
