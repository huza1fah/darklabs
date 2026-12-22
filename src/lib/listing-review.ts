import { z } from "zod"
import type { Tx } from "@/db"
import { period, encodeCsv } from "@/reporting/period"
import { billable } from "@/reporting/profit"
import { check, digest, id, type Access } from "./server"
import { dateBefore, today } from "./models"
import { listingQuality, type ListingCopy, type ListingSource } from "./listing-copy"
import { listingAiEnabled } from "./listing-suggest"
export { suggestListing } from "./listing-suggest"

type Status = "draft" | "pending" | "approved" | "rejected" | "published"
type Draft = ListingCopy & {
  status: Status
  feedback: string | null
  reviewedAt: string | null
  version: number
  sourceHash: string
}
type Row = ListingSource & {
  id: string
  storeId: string
  clientId: string
  sku: string
  stock: number | null
  owner: boolean
  draft: Draft | null
  canPublish: boolean
  reviewerActive: boolean
}
type Performance = { units: number; previous: number; incomplete: boolean; underperforming: boolean }
type Summary = {
  total: number
  weak: number
  pending: number
  approved: number
  matched: number
  partial: number
}
export type ListingRow = Row &
  Performance &
  ReturnType<typeof listingQuality> & { hash: string; stale: boolean }
export type ListingPage = Summary & { rows: ListingRow[]; pageSize: number; ai: boolean }

const fields = `l.id,l.client_id "clientId",l.store_id "storeId",l.sku,l.title,l.description,l.condition,l.aspects,l.stock,
  l.client_id in (select darklabs.clients('owner')) as owner,
  s.can_publish and s.status='connected' as "canPublish",
  exists(select 1 from memberships m where m.agency_id=l.agency_id and m.client_id=l.client_id
    and m.user_id=d.reviewed_by and m.role='owner') as "reviewerActive",
  case when d.id is not null then jsonb_build_object('status',d.status,'feedback',d.feedback,
    'version',d.version,'reviewedAt',d.reviewed_at,'sourceHash',d.source_hash,'title',d.title,'description',d.description) end as draft`
const tables = `listings l join stores s on s.id=l.store_id left join listing_drafts d on d.id=l.id`
const source = ({ title, description, aspects, condition }: ListingSource) => ({
  title,
  description,
  aspects,
  condition,
})
/** Identifies the exact listing a draft was written for. */
export function snapshot(row: ListingSource & { sku: string }) {
  const aspects =
    row.aspects === null ? null : Object.entries(row.aspects).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return digest(JSON.stringify([row.sku, row.title, row.description, row.condition, aspects]))
}
const pageSize = 12
async function list(tx: Tx, ctx: Access, p: URLSearchParams): Promise<ListingPage> {
  const dates = period(p.get("start") || dateBefore(30), p.get("end") || today())
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(1000000)
    .parse(p.get("page") || 1)
  const search = z
    .string()
    .trim()
    .max(160)
    .parse(p.get("q") || "")
  const filter = z
    .enum(["all", "underperforming", "pending", "approved", "draft", "rejected", "published"])
    .parse(p.get("filter") || "all")
  // Aggregate only exact SKU matches in the same store. Suppress declines if
  // either window has unassigned order lines, or the last sync precedes the end date.
  const { rows } = await tx.query<Row & Performance & Summary>(
    `with sales as (
      select o.store_id,i.sku,
        coalesce(sum(i.quantity) filter(where o.ordered_at >= $5::timestamptz),0)::float8 units,
        coalesce(sum(i.quantity) filter(where o.ordered_at < $5::timestamptz),0)::float8 previous
      from orders o left join order_items i on i.order_id=o.id and i.store_id=o.store_id
      where o.agency_id=$1 and ($2::text is null or o.client_id=$2) and ($3::text is null or o.store_id=$3)
        and ${billable} and o.ordered_at >=$4::timestamptz and o.ordered_at <$6::timestamptz
      group by o.store_id,i.sku
    ), inventory as (
      select l.id,l.sku,l.title,d.status,coalesce(q.units,0) units,coalesce(q.previous,0) previous,
        (s.status<>'connected' or s.last_synced_at is null or s.last_synced_at<$7::timestamptz
          or s.id in (select store_id from sales where nullif(trim(sku),'') is null)) incomplete,
        coalesce(l.stock,0)>0 available
      from ${tables} left join sales q on q.store_id=l.store_id and q.sku=l.sku
      where l.agency_id=$1 and ($2::text is null or l.client_id=$2) and ($3::text is null or l.store_id=$3)
    ), scored as (
      select *, (not incomplete and available and previous>=3 and units*2<=previous) underperforming
      from inventory
    ), matches as (
      select * from scored where ($8='all' or status=$8 or ($8='underperforming' and underperforming))
        and (strpos(lower(title),lower($9))>0 or strpos(lower(sku),lower($9))>0)
    ), stats as (
      select count(*)::int total,count(*) filter(where underperforming)::int weak,
        count(*) filter(where status='pending')::int pending,count(*) filter(where status='approved')::int approved,
        count(*) filter(where incomplete)::int partial,
        (select count(*)::int from matches) matched from scored
    ), page as (
      select * from matches
      order by (status='pending') desc nulls last,underperforming desc,title,id limit $10 offset $11
    )
    select stats.*,${fields},p.units,p.previous,p.incomplete,p.underperforming
      from stats left join page p on true left join (${tables}) on l.id=p.id
      order by (p.status='pending') desc nulls last,p.underperforming desc,p.title,p.id`,
    [
      ctx.agencyId,
      ctx.clientId ?? null,
      ctx.storeId ?? null,
      dates.previousStart,
      dates.start,
      dates.endExclusive,
      dates.end,
      filter,
      search,
      pageSize,
      (page - 1) * pageSize,
    ],
  )
  const { total, weak, pending, approved, matched, partial } = rows[0]
  return {
    total,
    weak,
    pending,
    approved,
    matched,
    partial,
    pageSize,
    ai: ctx.staff && listingAiEnabled(),
    rows: rows
      .filter((r) => !!r.id)
      .map((r) => {
        const hash = snapshot(r)
        const stale =
          !!r.draft &&
          r.draft.status !== "published" &&
          (r.draft.sourceHash !== hash || (ctx.staff && r.draft.status === "approved" && !r.reviewerActive))
        return { ...r, hash, stale, ...listingQuality(r) }
      }),
  }
}

const textCopy = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\p{Cc}<>]+$/u, "Use a single plain-text title."),
  description: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .regex(/^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F<>]+$/u, "Use plain text without HTML."),
})
const reference = z.object({
  listingId: id,
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  version: z.number().int().min(0),
})
const operation = z.enum(["save", "submit", "approve", "reject", "export", "publish"])
type Publisher = (
  tx: Tx,
  ctx: Access,
  entry: { sku: string; before: ListingSource; after: ListingCopy },
) => Promise<void>
const changed = "Listing or review changed. Refresh the list and check the latest version."
async function change(tx: Tx, ctx: Access, form: Record<string, unknown>, publish?: Publisher) {
  const op = operation.parse(form.operation)
  check(
    ctx.clientId &&
      ctx.storeId &&
      ctx.agencyId === form.agencyId &&
      ctx.clientId === form.clientId &&
      ctx.storeId === form.storeId,
  )
  const review = op === "approve" || op === "reject"
  check(review || ctx.staff)
  const rows = z
    .array(op === "save" ? reference.extend(textCopy.shape).strict() : reference.strict())
    .min(1)
    .max(op === "publish" ? 1 : pageSize)
    .parse(form.entries)
  const ids = rows.map((row) => row.listingId)
  check(new Set(ids).size === ids.length, "Select each listing once.", 400)
  const scope = [ctx.agencyId, ctx.clientId, ctx.storeId, ids]
  // Only proposals are locked. The publisher separately verifies live marketplace content.
  await tx.query(
    `select id from listing_drafts where agency_id=$1 and client_id=$2 and store_id=$3
      and id=any($4::text[]) order by id for update`,
    scope,
  )
  const entries = await tx.query<Row>(
    `select ${fields} from ${tables}
    where l.agency_id=$1 and l.client_id=$2 and l.store_id=$3 and l.id=any($4::text[])`,
    scope,
  )
  check(entries.rows.length === ids.length)
  const csv = [["SKU", "Approved title", "Approved description", "Approved at (UTC)"]]
  for (const row of entries.rows) {
    const entry = rows.find((r) => r.listingId === row.id)!
    const d = row.draft
    if (review) check(row.owner, "Only an owner of this client can review listing changes.")
    check((d?.version ?? 0) === entry.version && snapshot(row) === entry.hash, changed, 409)
    if (op === "save") {
      const copy = textCopy.parse(entry)
      check(
        copy.title !== row.title || copy.description !== row.description,
        "The proposed copy is unchanged for " + row.sku + ".",
        400,
      )
      const args = [row.id, ctx.agencyId, ctx.clientId, ctx.storeId, entry.hash, copy.title, copy.description]
      if (!d)
        await tx.query(
          `insert into listing_drafts(id,agency_id,client_id,store_id,source_hash,title,description)
        values($1,$2,$3,$4,$5,$6,$7)`,
          args,
        )
      else
        await tx.query(
          `update listing_drafts set source_hash=$5,title=$6,description=$7,status='draft',feedback=null
        where id=$1 and agency_id=$2 and client_id=$3 and store_id=$4`,
          args,
        )
      if (form.requestReview === true) {
        const submitted = await tx.query(
          "update listing_drafts set status='pending' where id=$1 and status='draft' returning id",
          [row.id],
        )
        check(submitted.rowCount, changed, 409)
      }
      continue
    }
    check(d && d.sourceHash === entry.hash, changed, 409)
    const required = review ? "pending" : op === "submit" ? "draft" : "approved"
    check(d.status === required, "This action requires " + required + " copy.", 409)
    if (required === "approved") {
      check(d.reviewedAt && row.reviewerActive, "Request a new decision from a current client owner.", 409)
      if (op === "export") {
        csv.push([row.sku, d.title, d.description, new Date(d.reviewedAt).toISOString()])
        continue
      }
      check(form.confirm === true, "Confirm the eBay change.", 400)
      check(row.canPublish, "This store needs eBay publishing permission.", 409)
      const send = publish ?? (await import("@/ebay/publish")).publishListing
      await send(tx, ctx, {
        sku: row.sku,
        before: source(row),
        after: { title: d.title, description: d.description },
      })
    }
    const status = {
      submit: "pending",
      approve: "approved",
      reject: "rejected",
      publish: "published",
      export: "",
    }[op]
    const feedback = op === "reject" ? z.string().trim().min(1).max(500).parse(form.feedback) : null
    const result = await tx.query(
      "update listing_drafts set status=$1, feedback=$2 where id=$3 and version=$4 returning id",
      [status, feedback, row.id, d.version],
    )
    check(result.rowCount, changed, 409)
  }
  return op === "export" ? { csv: encodeCsv(csv) } : { ok: true, count: rows.length }
}

export async function listingReview(
  tx: Tx,
  ctx: Access,
  params: URLSearchParams | Record<string, unknown>,
  publish?: Publisher,
) {
  check(ctx.staff || ctx.role === "owner")
  return params instanceof URLSearchParams ? list(tx, ctx, params) : change(tx, ctx, params, publish)
}
