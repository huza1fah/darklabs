"use client"

import { useEffect, useState } from "react"
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MessageSquareWarning,
  Plus,
  RotateCcw,
  ShieldAlert,
} from "lucide-react"
import type { HealthKind, HealthPage, HealthQueue } from "@/ebay/health"
import { today, type Store } from "@/lib/models"
import { api, Box, Choice, date, Empty, Field, gbp, Menu, num, query, useApp } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

const queues = {
  dispatch: "Dispatch",
  feedback: "Negative feedback",
  return: "Returns",
  dispute: "Disputes",
  refund: "Refunds",
  review: "Order review",
}
const cases = { feedback: "Negative feedback", return: "Return", dispute: "Dispute" }
const explanations = {
  dispatch:
    "Outstanding orders by earliest eBay ship-by time. A missed deadline is a warning based on the last import.",
  feedback:
    "Negative buyer feedback from the last 30 days on eBay, plus staff entries. Reviewing an entry only updates DarkLabs.",
  return: "Staff-recorded return requests. A refund alone does not confirm that a product was returned.",
  dispute: "Payment disputes recorded by staff. Respond in eBay, then mark the case resolved here.",
  refund: "Orders placed in the last 30 days with a partial or full refund.",
  review:
    "An unusual payment status or cancellation request needs review in eBay. These orders do not count as confirmed disputes.",
}
const risk = "var(--loss,#bd3447)"
const time = (s: string) => date(s, true) + " · " + new Date(s).toISOString().slice(11, 16) + " UTC"
const states = {
  ok: "Synced",
  consent: "Reconnect for analytics",
  limited: "eBay rate limit",
  permissions: "Access unavailable",
  unavailable: "Update unavailable",
}
const levels = { TOP_RATED: "Top Rated", ABOVE_STANDARD: "Above Standard", BELOW_STANDARD: "Below Standard" }
type Snapshot = HealthPage["snapshots"][number]

function Status({ snapshot, connected }: { snapshot?: Snapshot; connected: boolean }) {
  const p = snapshot?.profile
  if (!snapshot) return <span className="muted">{connected ? "Awaiting sync" : "Analytics not linked"}</span>
  return (
    <>
      {p && (
        <strong style={{ color: p.level === "BELOW_STANDARD" ? risk : undefined }}>{levels[p.level]}</strong>
      )}
      {snapshot.state !== "ok" && <span className="block text-xs">{states[snapshot.state]}</span>}
      {snapshot.synced_at && (
        <small>
          {snapshot.state === "ok" ? "Updated " : "Last available "}
          {time(snapshot.synced_at)}
        </small>
      )}
      {p && p.metrics.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-primary">View eBay metrics</summary>
          <dl className="mt-2 grid max-w-72 gap-2 whitespace-normal text-xs">
            {p.metrics.map((metric, i) => (
              <div key={i}>
                <dt>{metric.name}</dt>
                <dd className="muted">
                  {[metric.value, metric.level && levels[metric.level]].filter(Boolean).join(" · ")}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </>
  )
}

function Standards({ stores, result }: { stores: Store[]; result: HealthPage }) {
  const { route } = useApp()
  return (
    <section className="panel table-panel">
      <div className="panel-title wrap">
        <h2>eBay UK seller standards</h2>
        <span className="muted">Current rating and next evaluation</span>
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Store</th>
              <th>Current</th>
              <th>Projected</th>
              <th>Feedback feed</th>
              <th>Connection</th>
            </tr>
          </thead>
          <tbody>
            {stores.map((store) => {
              const feed = (name: Snapshot["feed"]) =>
                result.snapshots.find((s) => s.store_id === store.id && s.feed === name)
              const feedback = feed("feedback")
              return (
                <tr key={store.id}>
                  <td data-label="Store">
                    {store.name}
                    <small>
                      Orders {store.last_synced_at ? time(store.last_synced_at) : "awaiting sync"}
                    </small>
                  </td>
                  <td data-label="Current">
                    <Status snapshot={feed("current")} connected={store.can_analyse} />
                  </td>
                  <td data-label="Projected">
                    <Status snapshot={feed("projected")} connected={store.can_analyse} />
                  </td>
                  <td data-label="Feedback feed">
                    {feedback ? states[feedback.state] : "Awaiting sync"}
                    {feedback?.synced_at && <small>Last sync {time(feedback.synced_at)}</small>}
                    {feedback?.state === "permissions" && <small>Check app feedback access</small>}
                  </td>
                  <td data-label="Connection">
                    <button
                      className="link"
                      onClick={() => route("Stores", { clientId: store.client_id, storeId: store.id })}
                    >
                      {store.can_analyse ? "View store" : "Link analytics"}
                      <ChevronRight size={14} />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="muted border-t px-5 py-3 text-xs">
        Store owners can reconnect with seller analytics enabled. A missing rating can also mean eBay has
        insufficient sales history.
      </p>
    </section>
  )
}

function RecordCase({
  stores,
  initial,
  close,
  recorded,
}: {
  stores: Store[]
  initial: HealthKind
  close: () => void
  recorded: (kind: HealthKind) => void
}) {
  const { mutate, busy } = useApp()
  const [storeId, setStore] = useState(stores[0].id)
  const [kind, setKind] = useState(initial)
  const [occurred, when] = useState(today())
  const [due, deadline] = useState("")
  const [reference, identify] = useState("")
  const selected = stores.find((s) => s.id === storeId)
  return (
    <Box
      title="Record an issue"
      description="Track a case or feedback entry in DarkLabs. No reply or request is sent to eBay."
      close={close}
    >
      <form
        className="flow"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!selected || busy) return
          const ok = await mutate(
            "account-health",
            {
              operation: "record",
              storeId,
              clientId: selected.client_id,
              kind,
              reference,
              occurred,
              ...(kind !== "feedback" && due ? { due } : {}),
            },
            "Issue recorded",
          )
          if (ok) recorded(kind)
        }}
      >
        <Field label="Store">
          <select value={storeId} onChange={(e) => setStore(e.target.value)}>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Type">
          <select value={kind} onChange={(e) => setKind(e.target.value as HealthKind)}>
            {(Object.keys(cases) as HealthKind[]).map((k) => (
              <option key={k} value={k}>
                {cases[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={cases[kind] + " ID"}>
          <Input
            required
            maxLength={96}
            value={reference}
            placeholder="eBay reference only"
            onChange={(e) => identify(e.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Received">
            <Input
              required
              type="date"
              value={occurred}
              max={today()}
              onChange={(e) => when(e.target.value)}
            />
          </Field>
          {kind !== "feedback" && (
            <Field label="Due date (optional)">
              <Input type="date" min={occurred} value={due} onChange={(e) => deadline(e.target.value)} />
            </Field>
          )}
        </div>
        <p className="muted text-xs">Leave out buyer names and contact details. Dates use UTC.</p>
        <Button disabled={busy || !selected || !reference.trim()}>Save issue</Button>
      </form>
    </Box>
  )
}

function QueueTable({
  rows,
  queue,
  stores,
}: {
  rows: HealthPage["rows"]
  queue: HealthQueue
  stores: Store[]
}) {
  const { mutate, busy, staff } = useApp()
  const tracking = queue in cases
  const deadline = queue === "dispatch" || queue === "return" || queue === "dispute"
  return (
    <div className="table-area">
      <table>
        <thead>
          <tr>
            <th>{tracking ? "Reference" : "Order"}</th>
            <th>Store</th>
            <th>{tracking ? "Received" : "Ordered"}</th>
            {deadline && <th>Due</th>}
            <th>{queue === "refund" ? "Refund" : "Status"}</th>
            {tracking && staff && <th>Follow-up</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const isOpen = !row.withdrawn_at && !row.resolved_at
            const warning = isOpen && deadline && !!row.due_at && row.overdue
            const status = row.withdrawn_at
              ? "Left eBay feed"
              : row.resolved_at
                ? "Reviewed"
                : warning
                  ? "Overdue"
                  : deadline && row.due_at && row.soon
                    ? "Due within 24h"
                    : queue === "dispatch"
                      ? row.due_at
                        ? "Awaiting dispatch"
                        : "No deadline supplied"
                      : queue === "review"
                        ? "Check in eBay"
                        : queue === "refund"
                          ? gbp(row.refund)
                          : "Open"
            return (
              <tr key={row.id}>
                <td data-label="Reference">
                  <b>{row.reference}</b>
                  <small>{row.source === "staff" ? "Staff entry" : "eBay"}</small>
                </td>
                <td data-label="Store">{stores.find((s) => s.id === row.store_id)?.name}</td>
                <td data-label={tracking ? "Received" : "Ordered"}>
                  {row.first_seen_only && "First seen "}
                  {date(row.occurred_at, true)}
                </td>
                {deadline && (
                  <td data-label="Due">
                    {row.due_at ? (queue === "dispatch" ? time(row.due_at) : date(row.due_at, true)) : "—"}
                  </td>
                )}
                <td
                  data-label={queue === "refund" ? "Refund" : "Status"}
                  style={{ color: warning ? risk : undefined }}
                >
                  {status}
                  {row.resolved_at && <small>{date(row.resolved_at, true)}</small>}
                </td>
                {tracking && staff && (
                  <td data-label="Follow-up">
                    {!row.withdrawn_at && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          mutate(
                            "account-health",
                            {
                              operation: "review",
                              id: row.id,
                              clientId: row.client_id,
                              storeId: row.store_id,
                              version: row.version,
                              resolved: isOpen,
                            },
                            isOpen ? "Marked reviewed" : "Issue reopened",
                          )
                        }
                      >
                        {isOpen ? "Mark reviewed" : "Reopen"}
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {!rows.length && <Empty>No records in this view</Empty>}
    </div>
  )
}

function HealthView({ stores }: { stores: Store[] }) {
  const { data, scope, staff, reload } = useApp()
  const [queue, choose] = useState<HealthQueue>("dispatch")
  const [history, archive] = useState<"open" | "closed">("open")
  const [page, paginate] = useState(1)
  const [adding, add] = useState(false)
  const [error, fail] = useState("")
  const [loaded, set] = useState<{ params: string; result: HealthPage }>()
  const params = query({ ...scope, queue, history, page })
  useEffect(() => {
    let active = true
    fail("")
    api<HealthPage>("/api/platform/account-health?" + params)
      .then((result) => {
        if (!active) return
        if (!result.rows.length && page > 1) paginate(page - 1)
        else set({ params, result })
      })
      .catch((e) => {
        if (active) fail(e.message)
      })
    return () => {
      active = false
    }
  }, [data, params, page])
  function select(q: HealthQueue) {
    choose(q)
    archive("open")
    paginate(1)
  }
  if (error)
    return (
      <section className="panel">
        <Empty alert>
          {error}
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </Empty>
      </section>
    )
  if (!loaded)
    return (
      <section className="panel">
        <Empty>Loading account health</Empty>
      </section>
    )
  const { result } = loaded
  const { orders: o, cases: c, snapshots } = result
  const feedbackCoverage = snapshots.filter((s) => s.feed === "feedback" && s.state === "ok").length
  const riskStores = new Set(
    snapshots.filter((s) => s.profile?.level === "BELOW_STANDARD").map((s) => s.store_id),
  )
  const cards = [
    {
      key: "dispatch",
      name: "Late dispatch",
      value: o.late,
      icon: Clock3,
      hint: o.soon + " due within 24h · " + o.undated + " undated",
    },
    {
      key: "feedback",
      name: "Negative feedback",
      value: c.feedback,
      icon: MessageSquareWarning,
      hint: feedbackCoverage + " of " + stores.length + " feeds synced",
    },
    { key: "return", name: "Open returns", value: c.returns, icon: RotateCcw, hint: "Staff records" },
    { key: "dispute", name: "Open disputes", value: c.disputes, icon: ShieldAlert, hint: "Staff records" },
  ] as const
  const warnings = [
    riskStores.size ? num(riskStores.size) + " stores rated or projected Below Standard" : null,
    o.late ? num(o.late) + " past ship-by" : null,
    c.overdue ? num(c.overdue) + " case deadlines missed" : null,
    c.feedback ? num(c.feedback) + " negative feedback entries to review" : null,
    c.disputes ? num(c.disputes) + " open disputes" : null,
  ].filter(Boolean)
  return (
    <div className="stack tabular-nums">
      {!!warnings.length && (
        <section className="panel flex items-start gap-3 p-4" role="status">
          <AlertTriangle className="size-5 shrink-0" style={{ color: risk }} />
          <div>
            <h2>Account risks</h2>
            <p className="mt-1 text-sm">{warnings.join(" · ")}</p>
          </div>
        </section>
      )}
      <div className="metrics">
        {cards.map(({ key, name, value, icon: Icon, hint }) => (
          <button
            key={key}
            className="panel metric text-left"
            aria-pressed={queue === key}
            onClick={() => select(key)}
            style={{ borderColor: queue === key ? "var(--primary)" : undefined }}
          >
            <div className="metric-label">
              <span className="bg-[var(--pale)] text-primary">
                <Icon size={16} />
              </span>
              {name}
            </div>
            <strong style={{ color: value > 0 && key !== "return" ? risk : undefined }}>
              {!value &&
              ((key === "feedback" && feedbackCoverage < stores.length) ||
                (key === "dispatch" && o.undated > 0))
                ? "—"
                : num(value)}
            </strong>
            <span className="muted text-xs">{hint}</span>
          </button>
        ))}
      </div>
      <section className="panel table-panel">
        <div className="panel-title wrap">
          <div className="flex flex-wrap gap-2">
            <Menu label={queues[queue]}>
              {(Object.keys(queues) as HealthQueue[]).map((q) => (
                <Choice key={q} active={queue === q} onClick={() => select(q)}>
                  {queues[q]}
                </Choice>
              ))}
            </Menu>
            {queue in cases && (
              <Menu label={history === "open" ? "Open" : "History"}>
                <Choice
                  active={history === "open"}
                  onClick={() => {
                    archive("open")
                    paginate(1)
                  }}
                >
                  Open
                </Choice>
                <Choice
                  active={history === "closed"}
                  onClick={() => {
                    archive("closed")
                    paginate(1)
                  }}
                >
                  History
                </Choice>
              </Menu>
            )}
          </div>
          {staff && (
            <Button onClick={() => add(true)}>
              <Plus />
              Record issue
            </Button>
          )}
        </div>
        <p className="muted px-5 pb-4 text-xs leading-relaxed">{explanations[queue]}</p>
        {loaded.params === params ? (
          <QueueTable rows={result.rows} stores={stores} queue={queue} />
        ) : (
          <Empty>Loading records</Empty>
        )}
        {(result.more || page > 1) && (
          <div className="pagination">
            <span>Page {page}</span>
            <Button size="sm" variant="outline" disabled={page === 1} onClick={() => paginate(page - 1)}>
              <ChevronLeft />
              Previous
            </Button>
            <Button size="sm" variant="outline" disabled={!result.more} onClick={() => paginate(page + 1)}>
              Next
              <ChevronRight />
            </Button>
          </div>
        )}
      </section>
      <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2>Order performance</h2>
          <p className="muted mt-1 text-xs">
            Past 30 days · {num(o.sales)} paid orders · {num(o.shipped)} marked shipped
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          <button className="link" onClick={() => select("dispatch")}>
            {num(o.dispatch)} awaiting dispatch
          </button>
          <button className="link" onClick={() => select("refund")}>
            {num(o.refund)} with refunds
          </button>
          <button className="link" onClick={() => select("review")}>
            {num(o.review)} to check in eBay
          </button>
        </div>
      </section>
      <Standards stores={stores} result={result} />
      {adding && (
        <RecordCase
          stores={stores}
          initial={queue in cases ? (queue as HealthKind) : "return"}
          close={() => add(false)}
          recorded={(kind) => {
            add(false)
            select(kind)
          }}
        />
      )}
    </div>
  )
}

export function AccountHealth() {
  const { data, scope } = useApp()
  if (!data.dashboard) return null
  const ids = new Set(data.dashboard.perStore.map((s) => s.id))
  const stores = data.stores.filter((s) => ids.has(s.id))
  if (!stores.length)
    return (
      <section className="panel">
        <Empty>Connect an eBay store to track account health.</Empty>
      </section>
    )
  return <HealthView key={query(scope)} stores={stores} />
}
