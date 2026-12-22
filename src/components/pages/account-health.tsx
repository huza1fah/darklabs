"use client"
import { useEffect, useRef, useState } from "react"
import { useReducedMotion } from "motion/react"
import {
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Clock,
  Gauge,
  Minus,
  Plus,
  Store as StoreIcon,
  TrendingDown,
  TrendingUp,
} from "lucide-react"
import type { HealthKind, HealthPage, HealthQueue } from "@/ebay/health"
import { query } from "@/lib/client"
import { date, gbp, num, percent, plural, relative, sentence, time } from "@/lib/format"
import type { Store } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Chip, Empty, Logo, More, Panel, Problem, Skeleton } from "../bits"
import { ownsBusiness } from "../dialogs/connect-ebay"
import { Segments, useLiquid } from "../glass/liquid"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { useRead } from "../use-read"
import { Paging } from "./table"

type Profile = NonNullable<HealthPage["snapshots"][number]["profile"]>
type Level = Profile["level"]
type Row = HealthPage["rows"][number]
const size = 25
const steps: Level[] = ["BELOW_STANDARD", "ABOVE_STANDARD", "TOP_RATED"]
const levels: Record<Level, string> = {
  BELOW_STANDARD: "Below Standard",
  ABOVE_STANDARD: "Above Standard",
  TOP_RATED: "Top Rated",
}
const tracked = (queue: HealthQueue): queue is HealthKind =>
  queue === "feedback" || queue === "return" || queue === "dispute"
const find = (r: HealthPage, storeId: string, feed: HealthPage["snapshots"][number]["feed"]) =>
  r.snapshots.find((s) => s.store_id === storeId && s.feed === feed)

/** What could cost the seller their standing, worst first. */
function risks(r: HealthPage, stores: Store[]) {
  const { orders: o, cases: c } = r
  const at = (feed: "current" | "projected", level: Level) =>
    stores.filter((s) => find(r, s.id, feed)?.profile?.level === level)
  const below = at("current", "BELOW_STANDARD")
  const heading = at("projected", "BELOW_STANDARD").filter((s) => !below.includes(s))
  const named = (list: Store[]) => (list.length === 1 ? list[0].name : plural(list.length, "store"))
  const be = (n: number) => (n === 1 ? "is" : "are")
  return [
    below.length && `${named(below)} ${be(below.length)} rated Below Standard`,
    heading.length && `${named(heading)} ${be(heading.length)} heading for Below Standard`,
    o.late && `${plural(o.late, "order")} ${be(o.late)} past ${o.late === 1 ? "its" : "their"} ship-by time`,
    c.overdue && `${plural(c.overdue, "case")} ${be(c.overdue)} past the reply date`,
    c.disputes && `${plural(c.disputes, "dispute")} ${be(c.disputes)} open`,
    c.feedback && `${plural(c.feedback, "negative comment")} ${be(c.feedback)} waiting for review`,
  ].filter((s) => typeof s === "string")
}
const together = new Intl.ListFormat("en-GB")

export function AccountHealth() {
  const { data } = useApp()
  const shown = new Set(data.dashboard?.perStore.map((s) => s.id))
  const stores = data.stores.filter((s) => shown.has(s.id))
  if (!stores.length)
    return (
      <>
        <PageHead title="Account health" detail="What could affect a store’s standing with eBay." />
        <Panel>
          <Empty icon={StoreIcon} title="No store to look after yet">
            Late orders, feedback and seller ratings appear once a store is connected.
          </Empty>
        </Panel>
      </>
    )
  return <Health stores={stores} />
}

function Health({ stores }: { stores: Store[] }) {
  const { data, staff, scope, show } = useApp()
  const [queue, setQueue] = useState<HealthQueue>("dispatch")
  const [history, setHistory] = useState<"open" | "closed">("open")
  const [page, setPage] = useState(1)
  // The date range has no part in it. Everything here is as of now.
  const place = query({ agencyId: scope.agencyId, clientId: scope.clientId, storeId: scope.storeId })
  useEffect(() => setPage(1), [place])
  const {
    result: r,
    error,
    old,
    again,
  } = useRead<HealthPage>(`/api/platform/account-health?${place}&` + query({ queue, history, page }), {
    after: data,
  })
  // Reviewing the last case on a page leaves nothing to look at there.
  useEffect(() => {
    if (r && !old && page > 1 && !r.rows.length) setPage(page - 1)
  }, [r, old, page])
  const open = (next: HealthQueue) => {
    setQueue(next)
    setHistory("open")
    setPage(1)
  }
  const found = r ? risks(r, stores) : []
  const known = r && !r.orders.undated && stores.every((s) => find(r, s.id, "feedback")?.state === "ok")
  return (
    <>
      <PageHead
        title="Account health"
        detail={
          !r
            ? "Checking orders, cases and ratings."
            : found.length
              ? sentence(together.format(found.slice(0, 3))) + "."
              : known
                ? "Nothing is putting the account at risk."
                : "No risk so far, though eBay hasn’t sent everything yet."
        }
      >
        {staff && (
          <Button
            variant="outline"
            onClick={() =>
              show({ kind: "issue", type: tracked(queue) ? queue : "return", done: (kind) => open(kind) })
            }
          >
            <Plus /> Record an issue
          </Button>
        )}
      </PageHead>
      {error && (
        <Problem className="mb-5">
          {error}{" "}
          <button type="button" className="font-medium underline underline-offset-3" onClick={again}>
            Try again
          </button>
        </Problem>
      )}
      {r ? (
        <>
          <section className="sheet overflow-hidden" aria-label="Orders and cases">
            <Figures r={r} stores={stores} queue={queue} onChange={open} />
            <Records
              r={r}
              queue={queue}
              stores={stores}
              old={old}
              history={history}
              onHistory={(next) => {
                setHistory(next)
                setPage(1)
              }}
            />
            <Paging page={page} size={size} total={total(r, queue, history)} more={r.more} onPage={setPage} />
          </section>
          <Levels r={r} stores={stores} />
        </>
      ) : (
        !error && (
          <div className="sheet grid gap-3.5 p-6" aria-hidden>
            <div className="mb-4 grid grid-cols-2 gap-5 sm:grid-cols-4">
              {[1, 2, 3, 4].map((n) => (
                <Skeleton key={n} className="h-14" />
              ))}
            </div>
            {[1, 2, 3, 4, 5].map((n) => (
              <Skeleton key={n} className="h-9" />
            ))}
          </div>
        )
      )}
    </>
  )
}

/** How many there are in all. eBay's history isn't counted, so there the page number has to do. */
function total({ orders: o, cases: c }: HealthPage, queue: HealthQueue, history: "open" | "closed") {
  if (history === "closed" && tracked(queue)) return undefined
  return {
    dispatch: o.dispatch,
    refund: o.refund,
    review: o.review,
    feedback: c.feedback,
    return: c.returns,
    dispute: c.disputes,
  }[queue]
}

/** The figures are the way in: each one opens the records behind it. */
function Figures({
  r,
  stores,
  queue,
  onChange,
}: {
  r: HealthPage
  stores: Store[]
  queue: HealthQueue
  onChange: (queue: HealthQueue) => void
}) {
  const { orders: o, cases: c } = r
  const { track, bead } = useLiquid(queue)
  const checked = stores.filter((s) => find(r, s.id, "feedback")?.state === "ok").length
  const byHand = "Recorded by hand"
  // A zero only counts once every store has answered.
  const list: { key: HealthQueue; label: string; value: number | null; note: string; bad?: boolean }[] = [
    {
      key: "dispatch",
      label: "Late dispatch",
      value: o.late || (o.undated ? null : 0),
      note: o.soon
        ? `${num(o.soon)} due within a day`
        : o.undated
          ? `${num(o.undated)} with no ship-by time`
          : o.dispatch
            ? `${num(o.dispatch)} waiting, in time`
            : "Nothing to send",
      bad: o.late > 0,
    },
    {
      key: "feedback",
      label: "Negative feedback",
      value: c.feedback || (checked < stores.length ? null : 0),
      note:
        checked === stores.length
          ? "Last 30 days"
          : checked
            ? `${num(checked)} of ${plural(stores.length, "store")} checked`
            : "Not checked yet",
      bad: c.feedback > 0,
    },
    { key: "return", label: "Open returns", value: c.returns, note: byHand },
    { key: "dispute", label: "Open disputes", value: c.disputes, note: byHand, bad: c.disputes > 0 },
    {
      key: "refund",
      label: "Refunded orders",
      value: o.refund,
      note: o.sales ? `${percent((100 * o.refund) / o.sales)} in 30 days` : "Last 30 days",
    },
    { key: "review", label: "To check on eBay", value: o.review, note: "Unusual payment status" },
  ]
  return (
    <div
      ref={track}
      role="group"
      aria-label="Show records"
      className="measures max-lg:grid-cols-3! max-sm:grid-cols-2!"
      style={{ "--measures": list.length } as React.CSSProperties}
    >
      {bead}
      {list.map(({ key, label, value, note, bad }) => (
        <div key={key} data-bead={key} className="measure">
          <button
            type="button"
            aria-pressed={queue === key}
            onClick={() => onChange(key)}
            className="measure-button"
          >
            <span className="flex items-center gap-1.5 text-sm text-ink-2">
              {label}
              {bad && <CircleAlert size={14} strokeWidth={2.2} className="text-bad" aria-label="At risk" />}
            </span>
            <span className={cn("measure-figure figure", value === null ? "text-xl text-ink-3" : "text-2xl")}>
              {value === null ? "Not known" : num(value)}
            </span>
            <span className="text-xs text-ink-2">{note}</span>
          </button>
        </div>
      ))}
    </div>
  )
}

const titles: Record<HealthQueue, string> = {
  dispatch: "Waiting to be sent",
  feedback: "Negative feedback",
  return: "Returns",
  dispute: "Disputes",
  refund: "Refunded orders",
  review: "To check on eBay",
}
const nothing: Record<HealthQueue, string> = {
  dispatch: "Every order has been sent",
  feedback: "No negative feedback to review",
  return: "No open returns",
  dispute: "No open disputes",
  refund: "No refunds in the last 30 days",
  review: "Nothing to check on eBay",
}

function Records({
  r,
  queue,
  stores,
  old,
  history,
  onHistory,
}: {
  r: HealthPage
  queue: HealthQueue
  stores: Store[]
  old: boolean
  history: "open" | "closed"
  onHistory: (history: "open" | "closed") => void
}) {
  const { data, staff } = useApp()
  const cases = tracked(queue)
  const agency = staff ? "your team" : data.agency.name
  const about: Record<HealthQueue, string> = {
    dispatch: `Soonest ship-by time first, as of the last import. ${num(r.orders.shipped)} of the ${plural(r.orders.sales, "order")} paid for in the last 30 days are marked as sent.`,
    feedback: `What buyers left on eBay in the last 30 days, and anything ${agency} added. Reviewing one changes nothing on eBay.`,
    return: `Kept by ${agency}. A refund alone doesn’t mean that anything came back.`,
    dispute: `Payment disputes kept by ${agency}. Reply on eBay first, then mark the case as reviewed.`,
    refund: "Orders from the last 30 days that were refunded in part or in full.",
    review:
      "Orders with an unusual payment status or a cancellation request. They don’t count as disputes until somebody has looked.",
  }
  // The figures above answer at once. The records follow, so the wrong ones never sit under a new heading.
  const rows = old ? null : r.rows
  return (
    <div className="border-t">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 p-4 pb-3 sm:px-5">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-lg font-semibold">{titles[queue]}</h2>
          <p className="mt-0.5 max-w-[84ch] text-sm text-ink-2">{about[queue]}</p>
        </div>
        {cases && (
          <Segments
            size="sm"
            label="Show"
            value={history}
            onChange={onHistory}
            options={[
              { value: "open", label: "Open" },
              { value: "closed", label: "Closed" },
            ]}
          />
        )}
      </div>
      {rows?.length ? (
        <div className="table-pane @container/table">
          <Table rows={rows} queue={queue} stores={stores} />
        </div>
      ) : rows ? (
        <Empty title={history === "closed" && cases ? "Nothing has been closed yet" : nothing[queue]}>
          {queue === "feedback" &&
            history === "open" &&
            stores.some((s) => find(r, s.id, "feedback")?.state !== "ok") &&
            "eBay hasn’t answered for every store, so there may be some we can’t see."}
        </Empty>
      ) : (
        <div className="grid gap-3 px-5 pt-2 pb-5" aria-hidden>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      )}
    </div>
  )
}

function State({ row, queue }: { row: Row; queue: HealthQueue }) {
  if (row.withdrawn_at) return <Chip>No longer on eBay</Chip>
  if (row.resolved_at)
    return (
      <Chip tone="good" icon={CircleCheck}>
        Reviewed {date(row.resolved_at)}
      </Chip>
    )
  if (row.overdue && row.due_at)
    return (
      <Chip tone="bad" icon={CircleAlert}>
        {queue === "dispatch" ? "Late" : "Overdue"}
      </Chip>
    )
  if (row.soon)
    return (
      <Chip tone="warn" icon={Clock}>
        Within a day
      </Chip>
    )
  if (queue === "review") return <Chip>Check on eBay</Chip>
  return <Chip>{queue === "dispatch" ? "Waiting" : "Open"}</Chip>
}

function Table({ rows, queue, stores }: { rows: Row[]; queue: HealthQueue; stores: Store[] }) {
  const { data, client, staff, mutate, busy } = useApp()
  const cases = tracked(queue)
  const deadline = queue === "dispatch" || queue === "return" || queue === "dispute"
  const by = (row: Row) =>
    !row.due_at
      ? null
      : queue === "dispatch"
        ? `${date(row.due_at)} at ${time(row.due_at)} UTC`
        : date(row.due_at, true)
  const since = (row: Row) => (row.first_seen_only ? "Seen " : "") + date(row.occurred_at, true)
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>{cases ? "Reference" : "Order"}</th>
          <th className="extra">{cases ? "Received" : "Ordered"}</th>
          {deadline && <th className="extra">{queue === "dispatch" ? "Ship by" : "Reply by"}</th>}
          <th className={queue === "refund" ? "num" : undefined}>
            {queue === "refund" ? "Refunded" : "Status"}
          </th>
          {cases && staff && (
            <th className="w-px">
              <span className="sr-only">Follow up</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const store = stores.find((s) => s.id === row.store_id)
          const open = !row.resolved_at
          return (
            <tr key={row.id}>
              <td>
                <span className="flex items-center gap-3">
                  {!client && (
                    <span className="shrink-0 @max-[340px]/table:hidden">
                      <Logo client={data.clients.find((c) => c.id === row.client_id)} size={26} />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-medium tabular">{row.reference}</span>
                    {(stores.length > 1 || queue === "feedback") && (
                      <span className="block truncate text-xs text-ink-3">
                        {stores.length > 1 && store?.name}
                        {queue === "feedback" &&
                          (stores.length > 1
                            ? row.source === "ebay"
                              ? ", from eBay"
                              : ", added by hand"
                            : row.source === "ebay"
                              ? "From eBay"
                              : "Added by hand")}
                      </span>
                    )}
                    <span className="narrow-only text-xs text-ink-2">
                      {deadline
                        ? by(row)
                          ? (queue === "dispatch" ? "Ship by " : "Reply by ") + by(row)
                          : queue === "dispatch"
                            ? "No ship-by time from eBay"
                            : since(row)
                        : since(row)}
                    </span>
                  </span>
                </span>
              </td>
              <td className="extra">{since(row)}</td>
              {deadline && (
                <td className="extra">
                  {by(row) ?? (
                    <span className="text-ink-3">{queue === "dispatch" ? "Not from eBay yet" : "–"}</span>
                  )}
                </td>
              )}
              <td className={queue === "refund" ? "num font-medium" : undefined}>
                {queue === "refund" ? gbp(row.refund) : <State row={row} queue={queue} />}
              </td>
              {cases && staff && (
                <td className="w-px">
                  {!row.withdrawn_at && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      aria-label={`${open ? "Mark as reviewed" : "Open again"}: ${row.reference}`}
                      onClick={() =>
                        void mutate(
                          "account-health",
                          {
                            operation: "review",
                            clientId: row.client_id,
                            storeId: row.store_id,
                            id: row.id,
                            version: row.version,
                            resolved: open,
                          },
                          open ? "Marked as reviewed" : "Opened again",
                        )
                      }
                    >
                      {open ? "Mark reviewed" : "Reopen"}
                    </Button>
                  )}
                </td>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** eBay's own rating of each store, and where the next evaluation is likely to put it. */
function Levels({ r, stores }: { r: HealthPage; stores: Store[] }) {
  // Whoever is in trouble, or about to be, comes first. Stores without a rating come last.
  const rank = (s: Store) => {
    const [now, next] = (["current", "projected"] as const).map((feed) => {
      const level = find(r, s.id, feed)?.profile?.level
      return level ? steps.indexOf(level) : 3
    })
    return Math.min(now, next) - (next < now ? 0.5 : 0)
  }
  const list = [...stores].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  return (
    <Panel
      title="Seller level"
      note="How eBay rates sales to UK buyers, and what it expects at the next evaluation."
      bare
      className="mt-5"
    >
      <ul className="divide-y border-t">
        {list.map((s) => (
          <Standing key={s.id} r={r} store={s} />
        ))}
      </ul>
    </Panel>
  )
}

const reasons = {
  ok: "",
  consent: "",
  limited: "eBay’s request limit was reached. The next import tries again.",
  permissions: "eBay didn’t allow access at the last check.",
  unavailable: "eBay had no rating to give at the last check. A store with few sales may not have one.",
}

function Standing({ r, store: s }: { r: HealthPage; store: Store }) {
  const { data, staff, show, route } = useApp()
  const [open, setOpen] = useState(false)
  const still = useReducedMotion()
  const details = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) details.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" })
  }, [open, still])
  const now = find(r, s.id, "current")
  const next = find(r, s.id, "projected")
  const feedback = find(r, s.id, "feedback")
  const at = now?.profile ? steps.indexOf(now.profile.level) : -1
  const to = next?.profile ? steps.indexOf(next.profile.level) : -1
  const move = at < 0 || to < 0 ? 0 : to - at
  const linked = s.can_analyse || at >= 0
  const owner = ownsBusiness(data, s.client_id)
  const Course = move > 0 ? TrendingUp : move < 0 ? TrendingDown : Minus
  const measures = [...new Set([now, next].flatMap((x) => x?.profile?.metrics.map((m) => m.name) ?? []))]
  const reason = now && s.can_analyse ? reasons[now.state] : ""
  return (
    <li className="px-5 py-5 sm:px-6">
      <div className="grid grid-cols-1 items-center gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_minmax(0,15rem)]">
        <div className="flex min-w-0 items-center gap-3">
          <Logo client={data.clients.find((c) => c.id === s.client_id)} size={34} />
          <div className="min-w-0">
            <h3 className="truncate font-medium">{s.name}</h3>
            <p className="text-xs text-ink-3">
              {feedback?.state === "ok" && feedback.synced_at
                ? `Feedback checked ${relative(feedback.synced_at)}`
                : feedback?.state === "permissions"
                  ? "No access to feedback"
                  : feedback
                    ? "Feedback wasn’t available"
                    : "Feedback not checked yet"}
            </p>
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-0.5">
            <p className={cn("text-lg font-semibold", at < 0 && "font-medium! text-ink-3")}>
              {at >= 0 ? levels[steps[at]] : linked ? "No rating yet" : "Not linked"}
            </p>
            {at >= 0 && to >= 0 && (
              <p className="flex items-center gap-1.5 text-sm text-ink-2">
                <Course
                  size={16}
                  strokeWidth={2.1}
                  className={move > 0 ? "text-good" : move < 0 ? (to ? "text-warn" : "text-bad") : ""}
                />
                {move ? `Heading for ${levels[steps[to]]}` : "Expected to stay the same"}
              </p>
            )}
          </div>
          <div className="level mt-2" data-at={at < 0 ? undefined : steps[at]} aria-hidden>
            {steps.map((step, i) => (
              <i
                key={step}
                data-state={
                  i <= at && (to < 0 || i <= to) ? "on" : i <= at ? "going" : i <= to ? "coming" : undefined
                }
              />
            ))}
          </div>
          {reason && (
            <p className="mt-2 text-xs text-ink-2">
              {reason}
              {now?.synced_at && ` This is from ${date(now.synced_at, true)}.`}
            </p>
          )}
        </div>
        <div className="text-sm text-ink-2 lg:text-right">
          {measures.length > 0 ? (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={open}
              aria-controls={`level-${s.id}`}
              onClick={() => setOpen(!open)}
            >
              What eBay measures
              <ChevronDown className={cn("transition-transform duration-200", open && "rotate-180")} />
            </Button>
          ) : linked ? (
            now ? null : (
              "It arrives with the next import."
            )
          ) : owner && !data.portalOnly && s.status !== "importing" ? (
            <Button variant="outline" size="sm" onClick={() => show({ kind: "connect", store: s })}>
              <Gauge /> Link seller level
            </Button>
          ) : staff ? (
            <More
              className="font-normal whitespace-normal max-lg:text-left lg:mr-5 lg:text-right"
              onClick={() => route("Stores", { clientId: s.client_id, storeId: "" })}
            >
              The store’s owner can link it by reconnecting
            </More>
          ) : null}
        </div>
      </div>
      {open && (
        <div
          id={`level-${s.id}`}
          ref={details}
          className="mt-4 scroll-mb-6 animate-in duration-300 fade-in-0 slide-in-from-top-2"
        >
          <Measures now={now?.profile} next={next?.profile} names={measures} />
        </div>
      )}
    </li>
  )
}

/** eBay sends a rate as "36 / 1043". People read 3.5%. */
function reading(value: string | null) {
  const parts = value?.match(/^(\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?)$/)
  if (!parts) return { main: value ?? "–", rest: "" }
  const [part, whole] = [Number(parts[1]), Number(parts[2])]
  return { main: percent((100 * part) / whole), rest: `${num(part)} of ${num(whole)}` }
}

function Measures({ now, next, names }: { now?: Profile | null; next?: Profile | null; names: string[] }) {
  const cell = (profile: Profile | null | undefined, name: string) => {
    const metric = profile?.metrics.find((m) => m.name === name)
    if (!metric) return <span className="text-ink-3">–</span>
    const { main, rest } = reading(metric.value)
    return (
      <>
        <span className="font-medium">{main}</span>
        {rest && <span className="ml-1.5 text-xs text-ink-3 @max-[560px]/table:hidden">{rest}</span>}
        {metric.level && (
          <span
            className={cn(
              "block text-xs",
              metric.level === "BELOW_STANDARD"
                ? "text-bad"
                : metric.level === "ABOVE_STANDARD"
                  ? "text-warn"
                  : "text-ink-2",
            )}
          >
            {levels[metric.level]}
          </span>
        )}
      </>
    )
  }
  return (
    <div className="@container/table overflow-hidden rounded-[16px] bg-well">
      <table className="data-table">
        <thead>
          <tr>
            <th>Measure</th>
            <th className="num">Now</th>
            <th className="num">Next evaluation</th>
          </tr>
        </thead>
        <tbody>
          {names.map((name) => (
            <tr key={name}>
              <td className="whitespace-normal!">{name}</td>
              <td className="num">{cell(now, name)}</td>
              <td className="num">{cell(next, name)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
