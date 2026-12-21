"use client"
import { useState, useEffect } from "react"
import {
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  FileText,
  Plus,
  LockKeyhole,
  Check,
  Link2,
  LoaderCircle,
  Search,
  TriangleAlert,
  RefreshCw,
  Pencil,
  Copy,
  Sparkles,
} from "lucide-react"
import { toast } from "sonner"
import { type Order, type Store, roles, today } from "@/lib/models"
import {
  api,
  useApp,
  query,
  Empty,
  Field,
  ClientName,
  Status,
  gbp,
  num,
  date,
  relative,
  initial,
} from "./shared"
import { AnimatedGradient } from "./fancy/animated-gradient"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs"
import { Badge } from "./ui/badge"
import { ownsBusiness } from "./connect-ebay"
import { ActionCentre } from "./action-centre"
import { Advertising } from "./advertising"
import { Listings } from "./listings"
import { AccountHealth } from "./account-health"
import { Automations } from "./automations"
import { Profit } from "./profit"
import { ReportSchedule } from "./report-schedule"
import { MailSettings } from "./mail-setup"

function Orders() {
  const { scope, show, attention, route, data } = useApp()
  const [q, search] = useState(""),
    [page, setPage] = useState(1),
    [result, setResult] = useState<{ total: number; orders: Order[] }>(),
    [error, setError] = useState("")
  const param = query({ ...scope, q, page, attention })
  useEffect(() => {
    let alive = true
    setError("")
    setResult(undefined)
    const t = setTimeout(
      () =>
        api("/api/platform/orders?" + param)
          .then((v) => alive && setResult(v))
          .catch((e) => alive && setError(e.message)),
      q ? 240 : 0,
    )
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [param, data])
  const count = result?.total ?? 0
  return (
    <section className="panel table-panel">
      <div className="panel-title wrap">
        <Tabs
          value={attention ? "attention" : "all"}
          onValueChange={(v) => {
            setPage(1)
            route("Orders", {}, v === "attention")
          }}
        >
          <TabsList>
            <TabsTrigger value="all">All orders</TabsTrigger>
            <TabsTrigger value="attention">Needs attention · {data.dashboard?.totals.attention}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="inline-search">
          <Search size={16} />
          <Input
            value={q}
            onChange={(e) => {
              search(e.target.value)
              setPage(1)
            }}
            placeholder="Order ID or product"
            maxLength={96}
          />
        </div>
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Product</th>
              <th>Client</th>
              <th>Date</th>
              <th>Status</th>
              <th>Total</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {result?.orders.map((o) => (
              <tr key={o.id} className="clickable" onClick={() => show({ kind: "order", order: o })}>
                <td data-label="Order">
                  <button className="font-semibold">{o.order_ref}</button>
                </td>
                <td data-label="Product">
                  <div className="truncate max-w-60">{o.items[0]?.title || "—"}</div>
                </td>
                <td data-label="Client">
                  <ClientName id={o.client_id} />
                </td>
                <td data-label="Date">{date(o.ordered_at)}</td>
                <td data-label="Status">
                  <span className="flex gap-2 items-center capitalize">
                    {o.needs_attention && <TriangleAlert size={15} color="#d88923" />}
                    {o.status.toLowerCase().replaceAll("_", " ")}
                  </span>
                </td>
                <td data-label="Total">{gbp(o.total)}</td>
                <td data-label="">
                  <ChevronRight size={16} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {error ? (
          <Empty alert>{error}</Empty>
        ) : !result ? (
          <div className="empty">
            <LoaderCircle className="animate-spin" />
            Loading orders
          </div>
        ) : !count ? (
          <Empty>No matching orders</Empty>
        ) : null}
      </div>
      {!!count && (
        <div className="pagination">
          <span>
            {num((page - 1) * 20 + 1)}–{num(Math.min(page * 20, count))} of {num(count)} orders
          </span>
          <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
            <ChevronLeft />
            Previous
          </Button>
          <Button size="sm" variant="outline" disabled={page * 20 >= count} onClick={() => setPage(page + 1)}>
            Next
            <ChevronRight />
          </Button>
        </div>
      )}
    </section>
  )
}
function Products() {
  const { data, staff, show } = useApp(),
    [q, search] = useState("")
  const rows = data.dashboard!.products.filter((p) =>
    (p.title + " " + p.sku).toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <section className="panel table-panel">
      <div className="panel-title wrap">
        <h2>Product performance</h2>
        <div className="inline-search">
          <Search size={15} />
          <Input placeholder="Search products or SKUs" value={q} onChange={(e) => search(e.target.value)} />
        </div>
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Client</th>
              <th>Sales</th>
              <th>Units sold</th>
              <th>In stock</th>
              <th>Unit cost</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.storeId + p.sku + i}>
                <td data-label="Product">
                  <span className="font-medium">{p.title}</span>
                  <small>
                    {p.sku || "No SKU"} · {data.stores.find((s) => s.id === p.storeId)?.name}
                  </small>
                </td>
                <td data-label="Client">
                  <ClientName id={p.clientId} />
                </td>
                <td data-label="Sales">{gbp(p.sales)}</td>
                <td data-label="Units sold">{num(p.units)}</td>
                <td data-label="In stock">{p.stock ?? "—"}</td>
                <td data-label="Unit cost">
                  {staff ? (
                    <button onClick={() => show({ kind: "cost", product: p })} className="link">
                      {p.unitCost === null ? "Add cost" : gbp(p.unitCost)}
                      <Pencil size={13} />
                    </button>
                  ) : (
                    gbp(p.unitCost)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>No matching products</Empty>}
      </div>
    </section>
  )
}

export const taskStates = { todo: "To do", in_progress: "In progress", done: "Done" }
function Tasks() {
  const { data, show, staff, mutate, busy } = useApp()
  const [filter, setFilter] = useState("open")
  const rows = data.tasks.filter(
    (t) =>
      filter === "all" ||
      (filter === "open"
        ? t.status !== "done"
        : filter === "mine"
          ? t.assignee_id === data.user.id
          : t.status === filter),
  )
  return (
    <section className="panel table-panel">
      <div className="panel-title">
        <Tabs value={filter} onValueChange={setFilter}>
          <TabsList>
            {["open", ...(staff ? ["mine"] : []), "done", "all"].map((f) => (
              <TabsTrigger key={f} className="capitalize" value={f}>
                {f}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <span className="muted">{rows.length} tasks</span>
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Client</th>
              <th>Status</th>
              <th>Priority</th>
              {staff && <th>Assigned to</th>}
              <th>Due date</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((task) => (
              <tr key={task.id} className="clickable" onClick={() => show({ kind: "view-task", task })}>
                <td data-label="Task">
                  <div className="flex gap-3 items-center">
                    {staff && (
                      <input
                        aria-label={"Complete " + task.title}
                        type="checkbox"
                        disabled={busy}
                        checked={task.status === "done"}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() =>
                          mutate(
                            "task-status",
                            {
                              clientId: task.client_id,
                              id: task.id,
                              status: task.status === "done" ? "todo" : "done",
                            },
                            "Task updated",
                          )
                        }
                      />
                    )}
                    <button className="font-medium">{task.title}</button>
                    {task.internal && <LockKeyhole className="muted" size={13} />}
                  </div>
                </td>
                <td data-label="Client">
                  <ClientName id={task.client_id} />
                </td>
                <td data-label="Status">
                  <Badge variant="secondary">{taskStates[task.status]}</Badge>
                </td>
                <td data-label="Priority">
                  <span className={"priority " + task.priority}>{task.priority}</span>
                </td>
                {staff && (
                  <td data-label="Assigned to">
                    {data.people.find((m) => m.user_id === task.assignee_id)?.name || "Unassigned"}
                  </td>
                )}
                <td
                  data-label="Due date"
                  className={
                    task.due_date && task.due_date < today() && task.status !== "done" ? "text-red-600" : ""
                  }
                >
                  {task.due_date ? date(task.due_date) : "—"}
                </td>
                <td data-label="">
                  <ChevronRight size={16} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>No tasks in this view</Empty>}
      </div>
    </section>
  )
}
function Reports() {
  const { data, show } = useApp()
  return (
    <section className="panel table-panel">
      <div className="panel-title">
        <h2>Performance reports</h2>
        <span className="muted">{data.reports.length} reports</span>
      </div>
      <div className="table-area">
        <table>
          <thead>
            <tr>
              <th>Report</th>
              <th>Client</th>
              <th>Reporting period</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.reports.map((report) => (
              <tr className="clickable" key={report.id} onClick={() => show({ kind: "view-report", report })}>
                <td data-label="Report">
                  <button className="flex items-center gap-3 font-medium">
                    <FileText size={18} className="text-primary" />
                    {report.title}
                  </button>
                </td>
                <td data-label="Client">
                  <ClientName id={report.client_id} />
                </td>
                <td data-label="Reporting period">
                  {date(report.period_start)} – {date(report.period_end, true)}
                </td>
                <td data-label="Status">
                  <span className={"pill " + (report.published ? "connected" : "pending")}>
                    <i />
                    {report.published ? "Published" : "Draft"}
                  </span>
                </td>
                <td data-label="">
                  <ChevronRight size={16} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.reports.length && <Empty>No reports yet</Empty>}
      </div>
    </section>
  )
}

function Updates() {
  const { data, staff } = useApp()
  return (
    <div className="stack">
      {data.notes.map((n) => (
        <article className="panel padded flow" key={n.id}>
          <div className="flex items-center gap-4 flex-wrap">
            <ClientName id={n.client_id} />
            {staff && (
              <Badge variant="secondary">
                {n.internal ? (
                  <>
                    <LockKeyhole />
                    Internal note
                  </>
                ) : (
                  "Client update"
                )}
              </Badge>
            )}
            <span className="ml-auto muted">
              {data.people.find((m) => m.user_id === n.author_id)?.name || data.agency.name} ·{" "}
              {date(n.created_at, true)}
            </span>
          </div>
          <p className="prose-text">{n.body}</p>
        </article>
      ))}
      {!data.notes.length && (
        <section className="panel">
          <Empty>No updates yet</Empty>
        </section>
      )}
    </div>
  )
}

function Team() {
  const { data, show, mutate, busy } = useApp()
  return (
    <div className="stack">
      <section className="panel table-panel">
        <div className="panel-title">
          <h2>Workspace access</h2>
        </div>
        <div className="table-area">
          <table>
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Client access</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.people.map((m) => (
                <tr key={m.id}>
                  <td data-label="Member">
                    <span className="flex items-center gap-3">
                      <span className="avatar">{initial(m.name)}</span>
                      <span>
                        {m.name}
                        <small>{m.email}</small>
                      </span>
                    </span>
                  </td>
                  <td data-label="Role">{roles[m.role]}</td>
                  <td data-label="Client access">
                    {m.client_id ? <ClientName id={m.client_id} /> : "All clients"}
                  </td>
                  <td data-label="">
                    {m.user_id !== data.user.id && (
                      <Button variant="outline" size="sm" onClick={() => show({ kind: "remove", person: m })}>
                        Remove access
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel table-panel">
        <div className="panel-title">
          <h2>Pending invitations</h2>
        </div>
        {!data.canInvite && (
          <p className="px-5 pb-4 muted">
            Configure email delivery to invite members.{" "}
            {data.mailSetup && (
              <button className="link" onClick={() => show({ kind: "mail-setup" })}>
                Set up email
              </button>
            )}
          </p>
        )}
        {data.invitations.length ? (
          <div className="table-area">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Client</th>
                  <th>Expires</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.invitations.map((i) => (
                  <tr key={i.id}>
                    <td data-label="Email">{i.email}</td>
                    <td data-label="Role">{roles[i.role]}</td>
                    <td data-label="Client">
                      {i.client_id ? <ClientName id={i.client_id} /> : "All clients"}
                    </td>
                    <td data-label="Expires">{date(i.expires_at, true)}</td>
                    <td data-label="">
                      {data.mailEnabled && (
                        <Button
                          disabled={busy}
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            mutate("invite", { email: i.email, role: i.role, clientId: i.client_id })
                          }
                        >
                          Resend
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={() => show({ kind: "revoke", invite: i })}>
                        Revoke
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No pending invitations</Empty>
        )}
      </section>
    </div>
  )
}

function StoreFeeds({ store }: { store: Store }) {
  const { data, staff } = useApp()
  const feeds = staff ? data.feeds.filter((f) => f.store_id === store.id) : []
  const finance = feeds.find((f) => f.kind === "finance")
  const needsAccess =
    finance?.status === "consent_required" ||
    (finance?.status === "failed" &&
      (finance.error === "Configure eBay signing keys and reconnect for finance access." ||
        finance.error === "Reconnect eBay to grant finance access."))
  const owner = ownsBusiness(data, store.client_id)
  // Owners without staff access do not receive feed history.
  const suggestReconnect = !finance && owner && store.status !== "importing"
  return (
    <>
      {feeds.length > 0 && (
        <div className="feed-summary">
          {feeds.map((f) => {
            const accessIssue = f === finance && needsAccess
            const failed = f.status === "failed" && !accessIssue
            return (
              <div key={f.kind}>
                <b>{f.kind === "reconcile" ? "Reconciliation" : f.kind}</b>
                <span className={failed ? "error" : "muted"}>
                  {accessIssue
                    ? data.financeConfigured
                      ? "Seller approval needed"
                      : "Fee imports off"
                    : f.status === "running"
                      ? "Importing"
                      : f.status === "success"
                        ? relative(f.finished_at)
                        : f.error || "Sync failed"}
                </span>
                {failed &&
                  f.retry_at &&
                  store.status !== "reconnect" &&
                  (f !== finance || data.financeConfigured) && (
                    <small>Retry {new Date(f.retry_at).toLocaleString("en-GB")}</small>
                  )}
              </div>
            )
          })}
        </div>
      )}
      {data.ebay &&
        data.financeConfigured &&
        (suggestReconnect || needsAccess) &&
        store.status !== "pending" && (
          <div className="flex items-start gap-2 rounded-lg bg-primary/5 p-3 text-sm">
            <RefreshCw className="mt-0.5 size-4 shrink-0 text-primary" />
            <p>
              {suggestReconnect
                ? "If you connected this store before fee imports were enabled, reconnect the original eBay seller account to grant finance access."
                : owner
                  ? "Reconnect eBay with the original seller account to grant finance access."
                  : "Ask the store owner to reconnect the original eBay seller account to grant finance access."}
            </p>
          </div>
        )}
    </>
  )
}

function Stores() {
  const { data, client, show, route } = useApp()
  const list = data.stores.filter((s) => !client || s.client_id === client.id)
  const canStart = data.role === "admin" || data.role === "owner"
  return (
    <div className="stack">
      {canStart && (
        <section className="panel padded flex flex-wrap items-center gap-4">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Link2 size={22} />
          </div>
          <div className="min-w-0 flex-1 basis-52">
            <h2>eBay stores</h2>
            <p className="muted mt-1 text-sm">
              {data.ebay
                ? "Approve each seller account separately on eBay."
                : data.ebaySetup
                  ? "Set up your eBay app once, then connect a seller account."
                  : data.demo
                    ? "Sample stores are shown in this demo."
                    : "Your platform administrator needs to complete eBay setup."}
            </p>
          </div>
          <Button onClick={() => show({ kind: "connect" })}>
            <Plus />
            Connect eBay
          </Button>
        </section>
      )}
      {data.ebay && !data.financeConfigured && (
        <section className="panel padded flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1 basis-52">
            <h2>Optional fee imports</h2>
            <p className="muted mt-1 text-sm">
              {data.ebaySetup
                ? "Add eBay signing keys once for all stores."
                : "Ask your platform administrator to add eBay signing keys."}{" "}
              Each owner then reconnects their store. Net profit stays incomplete until fees are imported.
            </p>
          </div>
          {data.ebaySetup && (
            <Button type="button" variant="outline" onClick={() => show({ kind: "ebay-setup" })}>
              <LockKeyhole />
              Set up fee imports
            </Button>
          )}
        </section>
      )}
      {list.map((s) => (
        <section className="panel padded flow" key={s.id}>
          <div className="flex items-center gap-3 flex-wrap">
            <h2>{s.name}</h2>
            <Status status={s.status} />
            <span className="ml-auto muted">Last sync · {relative(s.last_synced_at)}</span>
          </div>
          <p className="muted">
            {data.portalOnly
              ? "eBay imports are paused. Performance figures reflect the last completed sync."
              : s.status === "reconnect"
                ? !ownsBusiness(data, s.client_id)
                  ? "The client owner must renew eBay access."
                  : "Renew eBay access to resume imports."
                : s.status === "connected"
                  ? "eBay order imports are active."
                  : s.status === "importing"
                    ? "Importing order history · " + s.progress + "%"
                    : "Awaiting eBay approval."}
          </p>
          {!data.portalOnly && <StoreFeeds store={s} />}
          {data.ebay && s.status !== "pending" && (
            <p className="text-xs muted">
              Seller standards {s.can_analyse ? "enabled" : "off"} · Listing publishing{" "}
              {s.can_publish ? "enabled" : "off"}. The business owner can change these permissions by
              reconnecting.
            </p>
          )}
          {!data.portalOnly && s.status === "importing" && (
            <progress className="w-full" max={100} value={s.progress} />
          )}
          <div className="flex gap-3 flex-wrap">
            <Button
              variant="outline"
              onClick={() => route("Overview", { clientId: s.client_id, storeId: s.id })}
            >
              View performance
              <ArrowRight />
            </Button>
            {!data.portalOnly && ownsBusiness(data, s.client_id) && s.status !== "importing" && (
              <Button
                variant={s.status === "reconnect" ? "default" : "outline"}
                onClick={() => show({ kind: "connect", store: s })}
              >
                <RefreshCw />
                Reconnect eBay
              </Button>
            )}
          </div>
        </section>
      ))}
      {!list.length && (
        <section className="panel">
          <Empty>
            {canStart
              ? "No stores connected yet. Your imports and connection status will appear here."
              : "Waiting for the client owner to connect eBay"}
          </Empty>
        </section>
      )}
    </div>
  )
}
export function Onboarding() {
  const { data, client, mutate, busy, show } = useApp(),
    confirmed = client?.business_confirmed
  return (
    <div className="flow onboarding">
      <h1>Set up your workspace</h1>
      <p className="muted">
        {data.portalOnly
          ? "You can use reports, tasks and updates while eBay connections are unavailable."
          : "Connect your store to import orders and start tracking sales."}
      </p>
      <section className="panel padded flow">
        {["Create your login", "Confirm your business", "Connect eBay", "Import order history"]
          .slice(0, data.portalOnly ? 2 : 4)
          .map((step, i) => (
            <div className="step" key={i}>
              <span className={i === 0 || (confirmed && i === 1) ? "complete" : ""}>
                {i === 0 || (confirmed && i === 1) ? <Check size={16} /> : i + 1}
              </span>
              <div className="flow flex-1">
                <h2>{step}</h2>
                {i === 1 && !confirmed && (
                  <form
                    className="flow"
                    onSubmit={(e) => {
                      e.preventDefault()
                      mutate(
                        "confirm",
                        { name: new FormData(e.currentTarget).get("name") },
                        "Business confirmed",
                      )
                    }}
                  >
                    <Field label="Business name">
                      <Input name="name" required maxLength={160} defaultValue={client?.name} />
                    </Field>
                    <Button className="self-start" disabled={busy}>
                      Confirm business
                      <ArrowRight />
                    </Button>
                  </form>
                )}
                {i === 2 && confirmed && (
                  <>
                    <p className="muted">
                      Sign in on eBay to approve read access. Your eBay password stays with eBay.
                    </p>
                    <Button onClick={() => show({ kind: "connect" })} className="self-start">
                      <Link2 />
                      Connect eBay
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
      </section>
    </div>
  )
}

function Settings() {
  const { data, mutate, busy, show } = useApp(),
    a = data.agency,
    b = a.branding
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget))
        const { name, logo, color, ...rest } = f
        mutate(
          "brand",
          {
            name,
            logo,
            color,
            branding: {
              ...rest,
              assistant: !!f.assistant,
              weeklyDrafts: data.portalOnly ? undefined : !!f.weeklyDrafts,
              storeLimit: Number(f.storeLimit),
            },
          },
          "Workspace settings saved",
        )
      }}
    >
      {!data.demo && <MailSettings />}
      {data.ebaySetup && (
        <section className="panel padded flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1 basis-52">
            <h2>eBay integration</h2>
            <p className="muted mt-1 text-sm">
              {data.ebay
                ? data.financeConfigured
                  ? "App credentials and signing keys saved. Manage seller accounts in Stores."
                  : "App credentials saved. Add signing keys in eBay setup to import fees."
                : "Register the callback and add your production app keys."}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => show({ kind: "ebay-setup" })}>
            <Link2 />
            {data.ebay ? "View eBay setup" : "Set up eBay"}
          </Button>
        </section>
      )}
      <section className="panel padded flow">
        <h2>Brand identity</h2>
        <div className="form-grid">
          <Field label="Agency name">
            <Input name="name" defaultValue={a.name} required maxLength={160} />
          </Field>
          <Field label="Brand colour">
            <Input className="p-1" name="color" type="color" defaultValue={a.brand_color} />
          </Field>
          <Field label="Logo URL">
            <Input type="url" placeholder="https://" name="logo" defaultValue={a.logo_url || ""} />
          </Field>
          <Field label="Favicon URL">
            <Input name="favicon" type="url" placeholder="https://" defaultValue={b.favicon} />
          </Field>
          <Field label="Support email">
            <Input name="support" type="email" defaultValue={b.support} />
          </Field>
          <Field label="Terms and privacy URL">
            <Input name="legal" type="url" placeholder="https://" defaultValue={b.legal} />
          </Field>
        </div>
        <p className="muted">
          {a.domain_verified
            ? "Verified domain · " + a.domain
            : "This workspace uses the central portal domain."}
        </p>
        {!data.demo && <small className="muted">Agency ID · {a.id}</small>}
      </section>
      <section className="panel padded flow">
        <h2>Portal preferences</h2>
        <div className="form-grid">
          <Field
            label={
              data.canInvite
                ? "Invitation email introduction"
                : "Invitation email introduction (delivery paused)"
            }
          >
            <Textarea name="inviteTemplate" maxLength={1000} defaultValue={b.inviteTemplate} />
          </Field>
          <Field label="Report introduction">
            <Textarea name="reportTemplate" maxLength={1000} defaultValue={b.reportTemplate} />
          </Field>
          <Field label="Stores per client · 0 for unlimited">
            <Input type="number" min={0} max={5000} name="storeLimit" defaultValue={b.storeLimit || 0} />
          </Field>
          <label className="checkline">
            <input type="checkbox" name="assistant" defaultChecked={b.assistant !== false} />
            Enable read-only assistant
          </label>
        </div>
        <label className="checkline">
          <input
            type="checkbox"
            disabled={data.portalOnly}
            name="weeklyDrafts"
            defaultChecked={!data.portalOnly && !!b.weeklyDrafts}
          />
          Prepare private weekly reports every Monday
        </label>
        <p className="muted text-xs">
          {data.portalOnly
            ? "Weekly scheduling is unavailable without the background worker. You can still create reports manually."
            : data.demo
              ? "Scheduling requires the PostgreSQL worker on the hosted portal."
              : "Requires the assistant and a running worker. Only fully connected clients receive drafts. Your team reviews each draft before publication."}
        </p>
      </section>
      <div>
        <Button disabled={busy}>Save changes</Button>
      </div>
    </form>
  )
}

function Assistant() {
  const { scope, staff, show, client, data } = useApp()
  const hasStores = !!data.dashboard?.perStore.length
  const [answer, setAnswer] = useState(""),
    [tool, setTool] = useState(""),
    [loading, setLoading] = useState(false)
  if (!data.clients.length)
    return (
      <Empty>
        {data.role === "admin" ? "Add a client to start using the assistant." : "No clients assigned."}
      </Empty>
    )
  const prompts = [
    ["performance", "Summarise performance"],
    ["changes", "Explain sales changes"],
    ["tasks", "List outstanding tasks"],
    ["draft", "Draft a performance report"],
  ].filter(([key]) => hasStores || key === "tasks")
  return (
    <section className="panel padded flow">
      <div className="assistant-intro">
        <AnimatedGradient speed={24} />
        <div className="flex gap-3 items-center">
          <Sparkles size={20} className="text-primary" />
          <h2>{client?.name || "All authorised clients"}</h2>
        </div>
        <p>
          {hasStores
            ? "Choose an analysis based on your workspace data. All tools are read-only."
            : "You can review outstanding tasks. Sales analysis and performance drafts require store data."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {prompts.map(([key, label]) => (
          <Button
            key={key}
            disabled={loading}
            variant={tool === key ? "default" : "outline"}
            onClick={async () => {
              setLoading(true)
              setTool(key)
              setAnswer("")
              try {
                setAnswer((await api("/api/platform/assistant?" + query({ ...scope, tool: key }))).text)
              } catch (e) {
                toast.error((e as Error).message)
              } finally {
                setLoading(false)
              }
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      {loading && <LoaderCircle className="animate-spin" />}
      {answer && (hasStores || tool === "tasks") && (
        <>
          <div className="prose-text assistant-output">{answer}</div>
          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={() =>
                navigator.clipboard
                  .writeText(answer)
                  .then(() => toast.success("Copied"))
                  .catch(() => toast.error("Select the text to copy it."))
              }
            >
              <Copy />
              Copy
            </Button>
            {tool === "draft" && staff && client && (
              <Button onClick={() => show({ kind: "report", text: answer })}>
                Edit draft
                <ArrowRight />
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
export function Sections() {
  const { page, scope, data } = useApp()
  switch (page) {
    case "Advertising":
      return <Advertising key={query(scope)} />
    case "Listings":
      return <Listings key={query(scope)} />
    case "Account health":
      return <AccountHealth key={query(scope)} />
    case "Automations":
      return <Automations key={query(scope)} />
    case "Profit":
      return <Profit key={query(scope)} />
    case "Action centre":
      return <ActionCentre key={query(scope)} />
    case "Assistant":
      return <Assistant key={query(scope)} />
    case "Orders":
      return <Orders />
    case "Products":
      return <Products />
    case "Tasks":
      return <Tasks />
    case "Reports":
      return (
        <div className="stack">
          {data.role === "admin" && <ReportSchedule key={scope.agencyId + ":" + scope.clientId} />}
          <Reports />
        </div>
      )
    case "Team":
      return <Team />
    case "Settings":
      return <Settings />
    case "Updates":
      return <Updates />
    case "Stores":
      return <Stores />
    default:
      return null
  }
}
