import { z } from "zod"
import type { Tx } from "../db"
import { check, id, type Access } from "../lib/server"
import { dateBefore, today } from "../lib/models"
import { billable, expenseJoin, orderProfit } from "./profit"
import { resolveScope } from "./dashboard"

const header = "date,campaign,spend_gbp,promoted_sales_gbp"
type Entry = { day: string; campaign: string; spend: number; promoted_sales: number }
function entry(day: string, campaign: string, spend: string, sales: string, line: number): Entry {
  const where = "Row " + line + " needs "
  check(
    z.iso.date().safeParse(day).success && day >= "1970-01-01" && day <= today(),
    where + "a past or current date in YYYY-MM-DD format.",
    400,
  )
  check(
    campaign.length > 0 && campaign.length <= 120 && !/[\p{Cc}\p{Cf}\uFFFD]|^[=+@\-]/u.test(campaign),
    where + "a plain campaign name of up to 120 characters.",
    400,
  )
  function amount(s: string) {
    const parts = /^£?(\d{1,8})(?:\.(\d{1,2}))?$/.exec(s)
    check(parts, where + "non-negative GBP values with at most two decimal places.", 400)
    const n = Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"))
    check(n <= 2147483647, where + "a smaller amount.", 400)
    return n
  }
  return { day, campaign, spend: amount(spend), promoted_sales: amount(sales) }
}

export function parseAdvertising(csv: string) {
  check(Buffer.byteLength(csv) <= 30000, "Choose a CSV of 30 KB or less.", 413)
  const lines = csv.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/)
  const csvRow =
    /^("(?:[^"]|"")*"|[^",]*),("(?:[^"]|"")*"|[^",]*),("(?:[^"]|"")*"|[^",]*),("(?:[^"]|"")*"|[^",]*)$/
  const rows: Entry[] = []
  const seen = new Set<string>()
  lines.forEach((raw, i) => {
    if (!raw.trim() && i > 0) return
    const cells = raw.length <= 600 && csvRow.exec(raw)
    check(cells, "Row " + (i + 1) + " needs four CSV fields on a single line.", 400)
    const values = cells
      .slice(1)
      .map((c) => (c.startsWith('"') ? c.slice(1, -1).replaceAll('""', '"') : c).trim())
    if (i === 0) {
      check(
        values.join(",").toLowerCase().replaceAll(" ", "_") === header,
        "Use the CSV header " + header + ".",
        400,
      )
      return
    }
    check(rows.length < 500, "Use up to 500 daily campaign records per import.", 413)
    const row = entry(values[0], values[1], values[2], values[3], i + 1)
    const key = row.day + row.campaign.toLowerCase()
    check(!seen.has(key), "Row " + (i + 1) + " repeats the same campaign and day.", 400)
    seen.add(key)
    rows.push(row)
  })
  check(rows.length, "Add daily campaign figures below the header.", 400)
  return rows
}

async function write(tx: Tx, ctx: Access, form: Record<string, unknown>) {
  const { agencyId, clientId, storeId } = ctx
  check(
    ctx.staff &&
      clientId &&
      storeId &&
      form.agencyId === agencyId &&
      form.clientId === clientId &&
      form.storeId === storeId,
  )
  const scope = [agencyId, clientId, storeId]
  check(
    (await tx.query("select 1 from stores where agency_id=$1 and client_id=$2 and id=$3", scope)).rowCount,
  )
  if (form.action === "remove") {
    const amount = z.number().int().nonnegative()
    const deleted = await tx.query(
      `delete from advertising_campaigns where agency_id=$1 and client_id=$2 and store_id=$3
      and id=$4 and spend=$5 and promoted_sales=$6`,
      [...scope, id.parse(form.id), amount.parse(form.spend), amount.parse(form.promoted_sales)],
    )
    check(deleted.rowCount, "This record changed. Refresh before removing it.", 409)
    return { removed: true }
  }
  check(form.action === "import" || form.action === "add", "Choose a campaign action.", 400)
  const field = z.string().trim()
  const entries =
    form.action === "import"
      ? parseAdvertising(z.string().parse(form.csv))
      : [
          entry(
            field.parse(form.day),
            field.parse(form.campaign),
            field.parse(form.spend),
            field.parse(form.sales),
            1,
          ),
        ]
  const changed = await tx.query(
    `insert into advertising_campaigns as prior(agency_id,client_id,store_id,day,campaign,spend,promoted_sales)
    select $1,$2,$3,r.day,r.campaign,r.spend,r.promoted_sales
    from jsonb_to_recordset($4::jsonb) r(day date,campaign text,spend integer,promoted_sales integer)
    order by day,lower(campaign)
    on conflict(store_id,day,lower(campaign)) do update set spend=excluded.spend,promoted_sales=excluded.promoted_sales
      where $5::boolean or (prior.spend,prior.promoted_sales)=(excluded.spend,excluded.promoted_sales)`,
    [...scope, JSON.stringify(entries), form.replace === true],
  )
  // The route transaction rolls the entire batch back if any row conflicts.
  check(
    changed.rowCount === entries.length,
    "Existing campaign figures differ. Review the file or allow replacements.",
    409,
  )
  return { saved: entries.length }
}

type Day = {
  store_id: string
  day: string
  sales: number
  promoted: number
  unattributed: number
  manual: number
  embedded: number
  separate: number
  incomplete: boolean
  profit: number | null
  campaign_spend: number | null
  campaign_sales: number | null
}

// Attribute mixed baskets proportionally to their item values, assigning only
// the rounded residual to organic. A legacy NULL is never proof of an organic sale.
const byDay = `with paid as (
  select o.id,o.store_id,o.order_ref,(o.ordered_at at time zone 'UTC')::date as day,
    o.total,coalesce(e.advertising,0) manual,${orderProfit} profit
  from orders o ${expenseJoin}
  where o.agency_id=$1 and o.store_id=any($2::text[]) and ${billable}
    and o.ordered_at>=$3::timestamptz and o.ordered_at<$4::timestamptz
), basket as (
  select p.id,
     case when count(i.promoted)<>count(*) then null
       when bool_and(i.promoted) then p.total
       when not bool_or(i.promoted) then 0
       else round(p.total::numeric*sum(i.amount) filter(where i.promoted)/nullif(sum(i.amount),0)) end promoted
    from paid p left join order_items i on i.order_id=p.id group by p.id,p.total
), fees as (
  select p.id,sum(f.ad_fee) embedded,
    count(*) filter(where f.kind='SALE')>0 and count(f.ad_fee)=count(*) complete
  from paid p left join finance_transactions f on f.store_id=p.store_id and f.order_ref=p.order_ref
    and f.kind in ('SALE','REFUND') group by p.id
), sales as (
  select p.store_id,p.day,sum(p.total) sales,sum(b.promoted) promoted,
    sum(p.total) filter(where b.promoted is null) unattributed,sum(p.manual) manual,
    sum(f.embedded) embedded,bool_and(f.complete) complete,
    case when count(p.profit)=count(*) then sum(p.profit) end profit
    from paid p join fees f on p.id=f.id join basket b on b.id=p.id group by p.store_id,p.day
), charges as (
  select store_id,(occurred_at at time zone 'UTC')::date as day,sum(ad_fee) separate,
    bool_and(ad_fee is not null) complete
  from finance_transactions where agency_id=$1 and store_id=any($2::text[]) and kind='NON_SALE_CHARGE'
    and occurred_at>=$3::timestamptz and occurred_at<$4::timestamptz group by store_id,day
), campaigns as (
  select store_id,day,sum(spend) spend,sum(promoted_sales) promoted_sales from advertising_campaigns
  where agency_id=$1 and store_id=any($2::text[]) and day >= $5::date and day <= $6::date group by store_id,day
)
select store_id,day::text,coalesce(s.sales,0)::float8 sales,coalesce(s.promoted,0)::float8 promoted,
  coalesce(s.unattributed,0)::float8 unattributed,coalesce(s.manual,0)::float8 manual,
  coalesce(s.embedded,0)::float8 embedded,coalesce(c.separate,0)::float8 separate,
  s.complete is false or c.complete is false incomplete,
  case when s.store_id is null then 0 else s.profit end profit,
  a.spend::float8 campaign_spend,a.promoted_sales::float8 campaign_sales
from sales s full join charges c using (store_id,day) full join campaigns a using(store_id,day)
order by store_id,day`

function summarize(days: Day[], synced: boolean) {
  let sales = 0,
    promoted = 0,
    unattributed = 0,
    manual = 0,
    embedded = 0,
    separate = 0,
    spend = 0,
    profit = 0
  let conflicts = 0,
    missingFees = 0,
    missingCosts = 0,
    unknownSpend = 0,
    covered = 0,
    sourceDays = 0
  for (const d of days) {
    const imported = d.campaign_spend !== null
    const ledger = d.embedded + d.separate
    const overlap = d.manual > 0 && (d.embedded !== 0 || d.separate !== 0)
    const attributed = d.campaign_sales
    const invalid =
      attributed !== null && (attributed < d.promoted || attributed > d.promoted + d.unattributed)
    if (
      (!imported && overlap) ||
      (d.campaign_spend !== null && d.campaign_spend < Math.max(ledger, d.manual)) ||
      invalid
    )
      conflicts++
    if (imported) covered++
    if (d.incomplete) missingFees++
    if (d.profit === null) missingCosts++
    if (d.incomplete && !imported) unknownSpend++
    if (imported || ledger || d.manual || !d.incomplete) sourceDays++
    const total = d.campaign_spend ?? ledger + d.manual
    sales += d.sales
    promoted += attributed !== null && !invalid ? attributed : d.promoted
    unattributed += attributed !== null && !invalid ? 0 : d.unattributed
    manual += d.manual
    embedded += d.embedded
    separate += d.separate
    spend += total
    // Order profit already includes any embedded fee and manually entered
    // advertising. Replace those amounts with the daily total exactly once.
    profit += (d.profit ?? 0) + d.manual + d.embedded - total
  }
  if (![sales, promoted, unattributed, manual, embedded, separate, spend, profit].every(Number.isSafeInteger))
    throw new RangeError("The selected range exceeds supported reporting totals.")
  return {
    sales,
    promoted,
    organic: sales - promoted - unattributed,
    unattributed,
    manual,
    embedded,
    separate,
    covered,
    conflicts,
    missingFees,
    missingCosts,
    synced,
    spend: !sourceDays || conflicts || (unknownSpend && !spend) ? null : spend,
    profit: !synced || !sourceDays || missingFees || missingCosts || conflicts ? null : profit,
    roas: !synced || conflicts || unattributed || unknownSpend || spend <= 0 ? null : promoted / spend,
  }
}

type Campaign = { store_id: string; campaign: string; spend: number; promoted_sales: number; days: number }

async function report(tx: Tx, ctx: Access, params: URLSearchParams) {
  check(ctx.role !== "viewer")
  const { agencyId, clientId, storeId } = ctx
  const start = params.get("start") ?? dateBefore(30),
    end = params.get("end") ?? today()
  const scope = await resolveScope(tx, { agencyId, clientId, storeId, start, end })
  const inputs = [agencyId, scope.storeIds, start, end]
  const { rows: days } = await tx.query<Day>(byDay, [
    agencyId,
    scope.storeIds,
    start + "T00:00:00Z",
    scope.window.endExclusive + "T00:00:00Z",
    start,
    end,
  ])
  const groups = new Map<string, Day[]>()
  for (const day of days) {
    if (!groups.has(day.store_id)) groups.set(day.store_id, [])
    groups.get(day.store_id)!.push(day)
  }
  const stores = scope.stores.map((s) => ({ ...s, ...summarize(groups.get(s.id) ?? [], !!s.lastSyncedAt) }))
  const totals = summarize(days, stores.length > 0 && stores.every((s) => s.synced))
  const where =
    "from advertising_campaigns where agency_id=$1 and store_id=any($2::text[]) and day between $3::date and $4::date"
  type Counts = { campaign_count: number; entry_count: number; waste_count: number; wasted: number }
  const { rows: ranked } = await tx.query<Campaign & Counts>(
    `with grouped as (
    select store_id,min(campaign) campaign,sum(spend)::float8 spend,
    sum(promoted_sales)::float8 promoted_sales,count(*)::int days ${where}
    group by store_id,lower(campaign))
    select *,count(*) over()::int campaign_count,sum(days) over()::int entry_count,
      count(*) filter(where spend>0 and promoted_sales=0) over()::int waste_count,
      coalesce(sum(spend) filter(where promoted_sales=0) over(),0) wasted
    from grouped order by (spend>0 and promoted_sales=0) desc,spend desc,store_id,lower(campaign) limit 100`,
    inputs,
  )
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .parse(params.get("page") ?? 1)
  const { rows: entries } = await tx.query<Entry & { id: string; store_id: string }>(
    `select id,store_id,day::text,campaign,spend,promoted_sales ${where}
    order by day desc,id limit 25 offset $5`,
    [...inputs, (page - 1) * 25],
  )
  return {
    totals,
    stores,
    entries,
    page,
    entryCount: ranked[0]?.entry_count ?? 0,
    campaigns: ranked.map(({ store_id, campaign, spend, promoted_sales, days }) => ({
      store_id,
      campaign,
      spend,
      promoted_sales,
      days,
    })),
    campaignCount: ranked[0]?.campaign_count ?? 0,
    wasted: ranked[0]?.wasted ?? 0,
    wasteCount: ranked[0]?.waste_count ?? 0,
  }
}

export type AdvertisingData = Awaited<ReturnType<typeof report>>
export async function advertising(tx: Tx, ctx: Access, params: URLSearchParams | Record<string, unknown>) {
  return params instanceof URLSearchParams ? report(tx, ctx, params) : write(tx, ctx, params)
}
