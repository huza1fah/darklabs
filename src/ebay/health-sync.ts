import { z } from "zod"
import { withStore, type Tx } from "../db"
import { config, EbayError, grant, read, scope, scopeRoot, type Store } from "./protocol"

export type HealthState = "ok" | "consent" | "permissions" | "limited" | "unavailable"
type Result<T> = { state: "ok"; data: T } | { state: Exclude<HealthState, "ok"> }
type Feedback = { reference: string; entered: string | null }
const level = z.enum(["TOP_RATED", "ABOVE_STANDARD", "BELOW_STANDARD"])
const profileSchema = z.object({
  standardsLevel: level,
  metrics: z
    .array(
      z.object({
        metricKey: z.string().max(120),
        name: z.string().max(160).optional(),
        value: z.unknown(),
        level: z.string().max(60).optional(),
      }),
    )
    .max(100)
    .optional(),
})
const fraction = z.object({ numerator: z.number(), denominator: z.number().positive() })
export type SellerProfile = ReturnType<typeof profile>

// Retain only the performance fields we display. An unfamiliar metric value is
// unavailable, not a zero, and never becomes an unbounded upstream JSON blob.
function profile(raw: unknown) {
  const data = profileSchema.parse(raw)
  return {
    level: data.standardsLevel,
    metrics: (data.metrics ?? [])
      .map((m) => {
        const ratio = fraction.safeParse(m.value)
        const value = ratio.success
          ? ratio.data.numerator + " / " + ratio.data.denominator
          : typeof m.value === "number" && Number.isFinite(m.value)
            ? String(m.value)
            : typeof m.value === "boolean"
              ? m.value
                ? "Yes"
                : "No"
              : null
        return {
          name: m.name || m.metricKey.replaceAll("_", " "),
          value,
          level: level.safeParse(m.level).data ?? null,
        }
      })
      .filter((m) => m.value != null || m.level != null),
  }
}

const feedbackPage = z.object({
  pagination: z.object({
    count: z.number().int().nonnegative(),
    offset: z.number().int().nonnegative(),
    limit: z.number().int().positive().max(200),
  }),
  feedbackEntries: z
    .array(
      z.object({
        feedbackId: z
          .string()
          .min(1)
          .max(160)
          .regex(/^[a-zA-Z0-9._*-]+$/),
        commentType: z.literal("NEGATIVE"),
        feedbackEnteredDate: z.iso.datetime({ offset: true }).optional(),
        feedbackState: z.string().optional(),
        feedbackComment: z.object({ state: z.string().optional() }).optional(),
        providerUserDetail: z.object({ role: z.string().optional() }).optional(),
      }),
    )
    .max(200)
    .optional(),
})

async function negativeFeedback(seller: string, access: string, signal?: AbortSignal): Promise<Feedback[]> {
  // eBay's immutable identity ID is not necessarily a public Feedback API ID.
  // Resolve the current username from this grant, never a mutable store label.
  const identity = z
    .object({ userId: z.string().min(1), username: z.string().trim().min(1) })
    .parse(await read(new URL("/commerce/identity/v1/user", config().apiz), access, false, signal))
  if (identity.userId !== seller) throw new EbayError("The connected seller has changed.", 403)
  const token = await grant(
    { grant_type: "client_credentials", scope: scopeRoot + "/commerce.feedback.readonly" },
    signal,
  )
  const url = new URL("/commerce/feedback/v1/feedback", config().api)
  url.search = new URLSearchParams({
    user_id: identity.username,
    feedback_type: "FEEDBACK_RECEIVED",
    filter: "commentType:NEGATIVE,period:30,role:BUYER",
    sort: "TIME",
    limit: "100",
  }).toString()
  const seen = new Set<string>(),
    records: Feedback[] = []
  // Never follow external links or replace known results with a partial scan.
  for (let offset = 0; offset < 2000;) {
    signal?.throwIfAborted()
    url.searchParams.set("offset", String(offset))
    const { pagination: p, feedbackEntries: entries = [] } = feedbackPage.parse(
      await read(url, token.access_token, false, signal),
    )
    if (p.offset !== offset || entries.length > p.limit || entries.length > p.count)
      throw new Error("Invalid feedback page")
    for (const item of entries) {
      if (seen.has(item.feedbackId)) throw new Error("Unstable feedback page")
      seen.add(item.feedbackId)
      if (item.providerUserDetail?.role && item.providerUserDetail.role !== "BUYER") continue
      if (
        [item.feedbackState, item.feedbackComment?.state].some(
          (s) => s === "WITHDRAWN" || s === "HIDDEN" || s === "REMOVED",
        )
      )
        continue
      records.push({ reference: item.feedbackId, entered: item.feedbackEnteredDate ?? null })
    }
    offset += entries.length
    if (entries.length < p.limit) {
      if (offset < p.count) throw new Error("Incomplete feedback page")
      return records
    }
  }
  throw new Error("Feedback page limit")
}

async function attempt<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<Result<T>> {
  try {
    return { state: "ok", data: await work() }
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof EbayError) {
      if (error.status === 429) return { state: "limited" }
      if (error.status === 401 || error.status === 403) return { state: "permissions" }
    }
    return { state: "unavailable" }
  }
}

/** Called outside the write transaction. Credentials never enter job payloads. */
export async function fetchHealth(
  store: Store,
  auth: { access: string; analytics?: boolean },
  signal?: AbortSignal,
) {
  signal?.throwIfAborted()
  const { api, env } = config()
  const seller = await withStore(...scope(store), async (tx) => {
    const { rows } = await tx.query<{ seller_id: string | null }>(
      "select seller_id from stores where id=$1",
      [store.store_id],
    )
    const prefix = env + ":"
    return rows[0]?.seller_id?.startsWith(prefix) ? rows[0].seller_id.slice(prefix.length) : null
  })
  if (!seller) throw new EbayError("The eBay seller identity is unavailable.", 409)
  const standards = (cycle: "CURRENT" | "PROJECTED"): Promise<Result<SellerProfile>> =>
    auth.analytics
      ? attempt(
          async () =>
            profile(
              await read(
                new URL("/sell/analytics/v1/seller_standards_profile/PROGRAM_UK/" + cycle, api),
                auth.access,
                false,
                signal,
              ),
            ),
          signal,
        )
      : Promise.resolve({ state: "consent" })
  const [feedback, current, projected] = await Promise.all([
    attempt(() => negativeFeedback(seller, auth.access, signal), signal),
    standards("CURRENT"),
    standards("PROJECTED"),
  ])
  signal?.throwIfAborted()
  return { feedback, current, projected }
}

/** Run only under the sync worker's active grant and lease lock. */
export async function saveHealth(tx: Tx, store: Store, result: Awaited<ReturnType<typeof fetchHealth>>) {
  for (const feed of ["feedback", "current", "projected"] as const) {
    const data = result[feed]
    await tx.query(
      `insert into health_snapshots(agency_id,client_id,store_id,feed,state,synced_at,profile)
        values ($1,$2,$3,$4,$5,case when $5='ok' then now() end,$6::jsonb)
        on conflict (store_id,feed) do update set state=excluded.state,checked_at=now(),
        synced_at=case when excluded.state in ('ok','consent') then excluded.synced_at else health_snapshots.synced_at end,
        profile=case when excluded.state in ('ok','consent') then excluded.profile else health_snapshots.profile end`,
      [
        ...scope(store),
        feed,
        data.state,
        data.state === "ok" && feed !== "feedback" ? JSON.stringify(data.data) : null,
      ],
    )
  }
  const batch = result.feedback
  if (batch.state !== "ok") return
  // Missing records in a complete rolling snapshot have aged out or been
  // withdrawn. Never retire a manual case, reopen a review or store buyer text.
  await tx.query(
    `update health_events set withdrawn_at=now()
    where store_id=$1 and kind='feedback' and source='ebay' and withdrawn_at is null
      and not (reference=any($2::text[]))`,
    [store.store_id, batch.data.map((row) => row.reference)],
  )
  if (!batch.data.length) return
  await tx.query(
    `insert into health_events(agency_id,client_id,store_id,kind,reference,source,occurred_at,first_seen_only)
      select $1,$2,$3,'feedback',reference,'ebay',coalesce(entered,now()),entered is null
        from jsonb_to_recordset($4::jsonb) as entries(reference text,entered timestamptz)
      on conflict (store_id,kind,reference) do update set source='ebay',withdrawn_at=null,
        occurred_at=case when excluded.first_seen_only then health_events.occurred_at else excluded.occurred_at end,
        first_seen_only=health_events.first_seen_only and excluded.first_seen_only
      where health_events.source<>'ebay' or health_events.withdrawn_at is not null
        or (not excluded.first_seen_only and (health_events.first_seen_only
               or excluded.occurred_at is distinct from health_events.occurred_at))`,
    [...scope(store), JSON.stringify(batch.data)],
  )
}
