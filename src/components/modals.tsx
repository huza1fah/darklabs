"use client"
import { useState, type ReactNode, type FormEvent } from "react"
import {
  Check,
  Copy,
  Download,
  ArrowRight,
  LoaderCircle,
  ShieldCheck,
  Link2,
  FileText,
  Clock3,
} from "lucide-react"
import { toast } from "sonner"
import { personas, roles, today, type Persona, type Role } from "@/lib/models"
import {
  api,
  query,
  Box,
  Field,
  Empty,
  useApp,
  date,
  num,
  gbp,
  initial,
  ClientName,
  relative,
  type Modal,
} from "./shared"
import { ChangePassword } from "./change-password"
import { CostImport } from "./cost-import"
import { MailSetup, VerifyAddress } from "./mail-setup"
import { EbaySetup } from "./ebay-setup"
import { ConnectEbay } from "./connect-ebay"
import { SearchDialog } from "./command-palette"
import { DateRangePicker } from "./date-range-picker"
import { taskStates } from "./sections"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"
import { Badge } from "./ui/badge"

function download(blob: Blob, name: string) {
  const a = document.createElement("a")
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function Modals({ modal: m }: { modal: Modal }) {
  const { data, show, scope, page, route, switchRole, staff, mutate, busy, client } = useApp()
  const workspaceOnly = data.internalClients
  const existing = m.kind === "report" || m.kind === "view-report" ? m.report : undefined
  const [selected, select] = useState(existing?.client_id || scope.clientId || data.clients[0]?.id || "")
  const [role, setRole] = useState<Role>(data.clients.length ? "operator" : "admin")
  const [text, setText] = useState(
    existing?.body || (m.kind === "report" ? m.text : "") || data.agency.branding.reportTemplate || "",
  )
  const [pending, wait] = useState(false)
  const close = () => show(null)
  const box = (title: string, content: ReactNode, description?: string) => (
    <Box title={title} close={close} description={description}>
      {content}
    </Box>
  )
  const footer = (label: string, action?: () => void, destructive = false) => (
    <div className="form-footer">
      <Button type="button" variant="outline" onClick={close}>
        Cancel
      </Button>
      <Button
        type={action ? "button" : "submit"}
        variant={destructive ? "destructive" : "default"}
        disabled={busy || pending}
        onClick={action}
      >
        {(busy || pending) && <LoaderCircle className="animate-spin" />}
        {label}
      </Button>
    </div>
  )
  const choose = (
    <Field label="Client workspace">
      <select
        name="clientId"
        required
        disabled={!!existing}
        value={selected}
        onChange={(e) => {
          select(e.target.value)
          if (m.kind === "report") setText(data.agency.branding.reportTemplate || "")
        }}
      >
        {!data.clients.length && <option value="">Add a client first</option>}
        {data.clients.map((c) => (
          <option value={c.id} key={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </Field>
  )
  const visibility = (
    <label className="checkline">
      <input type="checkbox" name="visible" />
      Visible to the client owner
    </label>
  )
  const submit = (action: string, message?: string) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    mutate(
      action,
      {
        ...fields,
        internal: !fields.visible,
        clientId: fields.clientId || existing?.client_id || "",
        id: existing?.id,
      },
      message,
    )
  }
  const dates = (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Start date">
        <Input name="start" type="date" required defaultValue={existing?.period_start || scope.start} />
      </Field>
      <Field label="End date">
        <Input name="end" type="date" required defaultValue={existing?.period_end || scope.end} />
      </Field>
    </div>
  )
  const d = data.dashboard
  switch (m.kind) {
    case "cost-import":
      return <CostImport />
    case "mail-setup":
      return <MailSetup />
    case "search":
      return <SearchDialog />
    case "roles":
      return box(
        "Switch demo account",
        <div className="picklist">
          {(Object.keys(personas) as Persona[]).map((k) => (
            <button key={k} disabled={busy} onClick={() => switchRole(k)}>
              <span className="avatar">{initial(personas[k])}</span>
              <span>
                {personas[k]}
                <small className="block">{roles[k]}</small>
              </span>
              {data.user.email === k + "@darklabs.test" && <Check className="ml-auto" size={17} />}
            </button>
          ))}
        </div>,
        "Explore the same sample data with different permissions. The second agency has separate clients.",
      )
    case "profile":
      return box(
        "Account",
        <div className="flow">
          <div className="item">
            <span>{data.user.name}</span>
            <b>{roles[data.role]}</b>
          </div>
          <div className="item">
            <span>{data.user.email}</span>
            <b>{data.agency.name}</b>
          </div>
          {data.mailEnabled && <VerifyAddress />}
          {!data.demo && <ChangePassword email={data.user.email} />}
          {data.clients.map((c) => (
            <div className="item" key={c.id}>
              <ClientName id={c.id} />
              <ShieldCheck className="text-primary" size={17} />
            </div>
          ))}
          <small className="ui-credits muted">
            Interface components by{" "}
            <a href="https://skiper-ui.com/components" target="_blank" rel="noreferrer">
              Skiper UI
            </a>
            ,{" "}
            <a href="https://www.fancycomponents.dev/" target="_blank" rel="noreferrer">
              Fancy Components
            </a>{" "}
            and{" "}
            <a href="https://21st.dev/" target="_blank" rel="noreferrer">
              21st.dev
            </a>
            .
          </small>
        </div>,
      )
    case "notice": {
      const offline = data.stores.filter((s) => s.status === "reconnect")
      const due = data.tasks.filter((t) => t.status !== "done" && t.due_date && t.due_date <= today())
      return box(
        "Notifications",
        <div className="picklist">
          {data.notices.map((n) => (
            <button
              key={n.id}
              disabled={busy}
              onClick={() =>
                mutate("rules", { op: "seen", id: n.id, clientId: n.client_id }, "Notification marked read")
              }
            >
              <Check size={16} />
              <span className="min-w-0 break-words">
                {n.summary}
                <small className="block">Mark read · {relative(n.created_at)}</small>
              </span>
            </button>
          ))}
          {!!data.actions.length && (
            <button onClick={() => route("Action centre")}>
              <ShieldCheck size={16} />
              {data.actions.length} alerts in Action centre
              <ArrowRight className="ml-auto" size={16} />
            </button>
          )}
          {offline.map((s) => (
            <button key={s.id} onClick={() => route("Stores", { clientId: s.client_id, storeId: "" })}>
              <Link2 size={16} />
              {s.name} needs to reconnect
              <ArrowRight className="ml-auto" size={16} />
            </button>
          ))}
          {!!d?.totals.attention && (
            <button onClick={() => route("Orders", {}, true)}>
              <FileText size={16} />
              {d.totals.attention} orders need attention
              <ArrowRight className="ml-auto" size={16} />
            </button>
          )}
          {due.map((task) => (
            <button key={task.id} onClick={() => show({ kind: "view-task", task })}>
              <Clock3 size={16} />
              {task.title}
              <small>Due {date(task.due_date!)}</small>
            </button>
          ))}
          {!data.notices.length &&
            !data.actions.length &&
            !offline.length &&
            !due.length &&
            !d?.totals.attention && <Empty>You're up to date</Empty>}
        </div>,
      )
    }
    case "dates":
      return <DateRangePicker />
    case "export":
      return box(
        "Export data",
        <form
          className="flow"
          onSubmit={(e) => {
            e.preventDefault()
            const kind = new FormData(e.currentTarget).get("kind")
            // Let the browser stream the attachment to disk even for large order histories.
            const a = document.createElement("a")
            a.href = "/api/platform/export?" + query({ ...scope, kind })
            a.download = kind + "-" + scope.start + "-" + scope.end + ".csv"
            document.body.appendChild(a)
            a.click()
            a.remove()
            close()
          }}
        >
          <Field label="CSV contents">
            <select
              name="kind"
              defaultValue={page === "Orders" ? "orders" : page === "Products" ? "products" : "summary"}
            >
              <option value="summary">Performance summary</option>
              <option value="orders">Orders and financials</option>
              <option value="products">Product performance</option>
            </select>
          </Field>
          <div className="item">
            <span>{client?.name || "All clients"}</span>
            <b>
              {date(scope.start)} – {date(scope.end, true)}
            </b>
          </div>
          {footer("Download CSV")}
        </form>,
        "Exports include all records for the selected workspace, store and dates, regardless of table search.",
      )
    case "edit-client":
      return box(
        "Edit client",
        <form className="flow" onSubmit={submit("edit-client", "Client details saved")}>
          <input type="hidden" name="clientId" value={m.client.id} />
          <Field label="Business name">
            <Input name="name" required maxLength={160} defaultValue={m.client.name} />
          </Field>
          <Field label="Contact email (optional)">
            <Input type="email" name="email" maxLength={254} defaultValue={m.client.contact_email ?? ""} />
          </Field>
          {footer("Save changes")}
        </form>,
        "These details are for your team. Saving them won’t send an invitation.",
      )
    case "client":
      return box(
        "Add client",
        <form
          className="flow"
          onSubmit={workspaceOnly ? submit("client-only", "Client workspace created") : submit("client")}
        >
          <Field label="Business name">
            <Input name="name" required maxLength={160} placeholder="Company name" />
          </Field>
          <Field label={workspaceOnly ? "Contact email (optional)" : "Client owner email"}>
            <Input type="email" required={!workspaceOnly} name="email" placeholder="owner@example.com" />
          </Field>
          {footer(workspaceOnly ? "Create workspace" : "Create & invite")}
        </form>,
        workspaceOnly
          ? "Only your team will have access. Invite the client owner from Team once email delivery is set up."
          : "Create a private workspace and an invitation for the store owner.",
      )
    case "invite":
      return box(
        "Invite a member",
        <form className="flow" onSubmit={submit("invite")}>
          <Field label="Email address">
            <Input type="email" required name="email" />
          </Field>
          <Field label="Access level">
            <select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {(["operator", "admin", "owner", "viewer"] as Role[]).map((r) => (
                <option key={r} value={r}>
                  {roles[r]}
                </option>
              ))}
            </select>
          </Field>
          {role !== "admin" && choose}
          <p className="muted">
            {
              {
                admin: "Full access to the agency and all clients.",
                operator: "Manage the selected client and internal work.",
                owner: "Manage eBay connections and view the client portal.",
                viewer: "Read published reports only.",
              }[role]
            }
          </p>
          {footer("Create invitation")}
        </form>,
      )
    case "link":
      if (!m.url)
        return box(
          m.sent ? "Invitation sent" : "Delivery failed",
          <Button onClick={() => show(null)}>Close</Button>,
          m.sent
            ? "A private link has been sent to " + m.email + ". It expires in seven days."
            : "The invitation was saved, but email delivery to " +
                m.email +
                " failed. Check the address and mail setup, then invite this person again from Team.",
        )
      return box(
        "Invitation created",
        <div className="flow">
          <Field label="Private invitation link">
            <Input readOnly onFocus={(e) => e.currentTarget.select()} value={m.url} />
          </Field>
          <Button
            onClick={() =>
              navigator.clipboard
                .writeText(m.url!)
                .then(() => toast.success("Invitation link copied"))
                .catch(() => toast.error("Select the invitation link to copy it."))
            }
          >
            <Copy />
            Copy link
          </Button>
        </div>,
        (m.sent ? "Email sent to " : "Email was not sent. Share this private link with ") +
          m.email +
          ". The link expires in seven days.",
      )
    case "remove":
      return box(
        "Remove access",
        footer("Remove access", () => mutate("remove", { id: m.person.id }, "Access removed"), true),
        "Remove " +
          m.person.name +
          " from " +
          (data.clients.find((c) => c.id === m.person.client_id)?.name || data.agency.name) +
          "? This takes effect on their next request.",
      )
    case "revoke":
      return box(
        "Revoke invitation",
        footer("Revoke", () => mutate("revoke", { id: m.invite.id }, "Invitation revoked"), true),
        "The invitation sent to " + m.invite.email + " will stop working immediately.",
      )
    case "note":
      return box(
        "Add note",
        <form className="flow" onSubmit={submit("note", "Note added")}>
          {choose}
          <Field label="Note">
            <Textarea required name="body" className="min-h-32" maxLength={12000} />
          </Field>
          {visibility}
          {footer("Save note")}
        </form>,
        "Notes are internal unless you choose to share them.",
      )
    case "task": {
      const members = Array.from(
        new Map(
          data.people
            .filter((p) => p.role === "admin" || (p.role === "operator" && p.client_id === selected))
            .map((p) => [p.user_id, p]),
        ).values(),
      )
      return box(
        "New task",
        <form className="flow" onSubmit={submit("task", "Task created")}>
          {choose}
          <Field label="Task name">
            <Input name="title" required maxLength={160} />
          </Field>
          <Field label="Details">
            <Textarea name="description" maxLength={12000} />
          </Field>
          <Field label="Assign to">
            <select name="assignee">
              <option value="">Unassigned</option>
              {members.map((p) => (
                <option key={p.id} value={p.user_id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priority">
              <select name="priority" defaultValue="medium">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </Field>
            <Field label="Due date">
              <Input name="due" type="date" />
            </Field>
          </div>
          {visibility}
          {footer("Create task")}
        </form>,
      )
    }
    case "view-task": {
      const t = m.task
      return box(
        t.title,
        <div className="flow">
          <div className="item">
            <ClientName id={t.client_id} />
            <Badge variant="secondary">{t.internal ? "Internal" : "Client visible"}</Badge>
          </div>
          <p className="prose-text">{t.description}</p>
          <div className="item">
            <span className="capitalize">{t.priority} priority</span>
            <b>{t.due_date ? "Due " + date(t.due_date, true) : "No deadline"}</b>
          </div>
          {staff ? (
            <form
              className="flow"
              onSubmit={(e) => {
                e.preventDefault()
                mutate(
                  "task-status",
                  { id: t.id, clientId: t.client_id, status: new FormData(e.currentTarget).get("status") },
                  "Task updated",
                )
              }}
            >
              <Field label="Status">
                <select name="status" defaultValue={t.status}>
                  {Object.entries(taskStates).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              {footer("Save status")}
            </form>
          ) : (
            <Badge>{taskStates[t.status]}</Badge>
          )}
        </div>,
      )
    }
    case "report":
      return box(
        existing ? "Edit draft" : "New report",
        <form className="flow" onSubmit={submit("report", "Draft saved")}>
          {choose}
          <Field label="Report title">
            <Input
              name="title"
              defaultValue={existing?.title || "Performance review"}
              required
              maxLength={160}
            />
          </Field>
          {dates}
          {data.agency.branding.assistant !== false && (
            <Button
              type="button"
              variant="outline"
              disabled={pending || !selected}
              onClick={async (e) => {
                const f = new FormData(e.currentTarget.form!)
                try {
                  wait(true)
                  const r = await api(
                    "/api/platform/assistant?" +
                      query({
                        agencyId: scope.agencyId,
                        clientId: selected,
                        tool: "draft",
                        start: f.get("start"),
                        end: f.get("end"),
                      }),
                  )
                  setText(r.text)
                } catch (e) {
                  toast.error((e as Error).message)
                } finally {
                  wait(false)
                }
              }}
            >
              Generate from this client's data
            </Button>
          )}
          <Field label="Report text">
            <Textarea
              name="body"
              className="min-h-44"
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
              maxLength={12000}
            />
          </Field>
          {footer("Save draft")}
        </form>,
        "Drafts stay private until published.",
      )
    case "view-report": {
      const r = m.report!
      return box(
        r.title,
        <div className="flow">
          <div className="item">
            <ClientName id={r.client_id} />
            <Badge variant="secondary">{r.published ? "Published" : "Draft"}</Badge>
          </div>
          <p className="prose-text">{r.body}</p>
          <div className="form-footer flex-wrap">
            <Button
              variant="outline"
              onClick={() =>
                download(
                  new Blob(
                    [
                      data.agency.name +
                        " · " +
                        r.title +
                        "\n" +
                        r.period_start +
                        " – " +
                        r.period_end +
                        "\n\n" +
                        r.body,
                    ],
                    { type: "text/plain;charset=utf-8" },
                  ),
                  "report-" + r.period_end + ".txt",
                )
              }
            >
              <Download />
              Download
            </Button>
            {staff && (
              <>
                {!r.published && (
                  <Button variant="outline" onClick={() => show({ kind: "report", report: r })}>
                    Edit draft
                  </Button>
                )}
                <Button
                  disabled={busy}
                  onClick={() =>
                    mutate(
                      "publish",
                      { id: r.id, clientId: r.client_id, published: !r.published },
                      r.published ? "Returned to drafts" : "Report published",
                    )
                  }
                >
                  {r.published ? "Unpublish" : "Publish to client"}
                </Button>
              </>
            )}
          </div>
        </div>,
        date(r.period_start, true) + " – " + date(r.period_end, true),
      )
    }
    case "ebay-setup":
      return box(
        "eBay app settings",
        <EbaySetup />,
        "Manage the production connection for this installation.",
      )
    case "connect":
      return box(
        m.store ? "Reconnect eBay" : data.ebaySetup && !data.ebay ? "Set up eBay" : "Connect eBay",
        <ConnectEbay store={m.store} />,
        m.store
          ? "Sign in to the original seller account to renew access."
          : data.ebaySetup && !data.ebay
            ? "Register your app before connecting a seller account."
            : "Choose where to import your seller data.",
      )
    case "cost": {
      const p = m.product
      return box(
        "Update unit cost",
        <form
          className="flow"
          onSubmit={(e) => {
            e.preventDefault()
            mutate(
              "cost",
              {
                clientId: p.clientId,
                storeId: p.storeId,
                sku: p.sku,
                ...(!p.sku
                  ? {
                      match: "title",
                      title: p.title,
                      confirmMatch: new FormData(e.currentTarget).has("confirmMatch"),
                    }
                  : {}),
                cost: Math.round(Number(new FormData(e.currentTarget).get("cost")) * 100),
              },
              "Cost saved and orders reconciled",
            )
          }}
        >
          <Field label="Unit cost in GBP">
            <Input
              name="cost"
              type="number"
              min="0"
              max="999999.99"
              step="0.01"
              defaultValue={p.unitCost == null ? "" : (p.unitCost / 100).toFixed(2)}
              required
            />
          </Field>
          {!p.sku && (
            <label className="checkline">
              <input type="checkbox" required name="confirmMatch" />
              All variations sold under this exact title without a SKU have the same unit cost.
            </label>
          )}
          {footer("Save & reconcile")}
        </form>,
        p.title +
          (p.sku
            ? " · This cost will apply to all imported orders for this SKU, including past sales."
            : " · eBay supplied no SKU. This applies to past and future sales with this exact title and no SKU in this store."),
      )
    }
    case "order": {
      const o = m.order
      return box(
        "Order " + o.order_ref,
        <div className="flow">
          <div className="item">
            <ClientName id={o.client_id} />
            <span className="capitalize">{o.status.replaceAll("_", " ").toLowerCase()}</span>
          </div>
          {o.items.map((i, n) => (
            <div className="item" key={n}>
              <b>
                {i.quantity} × {i.title}
              </b>
              <span>{gbp(i.amount)}</span>
            </div>
          ))}
          <div className="flow border-t pt-4">
            {Object.entries({
              Sales: o.total,
              Refunds: o.refund,
              Fees: o.fee,
              "Product costs": o.cost,
              Shipping: o.shipping,
              Packaging: o.packaging,
              Advertising: o.advertising,
              "Profit after recorded costs": o.profit,
            }).map(([k, v]) => (
              <div className="item" key={k}>
                <span>{k}</span>
                <b>
                  {v !== null
                    ? gbp(v)
                    : ["Shipping", "Packaging", "Advertising"].includes(k)
                      ? "Unrecorded"
                      : "Incomplete"}
                </b>
              </div>
            ))}
          </div>
        </div>,
        date(o.ordered_at, true) + " · " + data.stores.find((s) => s.id === o.store_id)?.name,
      )
    }
    case "coverage":
      return box(
        "Profit coverage",
        <div className="flow">
          {Object.entries({
            "Recorded fees": d!.totals.withFees,
            "Recorded costs": d!.totals.costed,
            "Reconciled orders": d!.totals.reconciled,
            "Extra expenses recorded": d!.totals.expensesRecorded,
          }).map(([k, n]) => (
            <div className="item" key={k}>
              <span>{k}</span>
              <b>
                {num(n)} of {num(d!.totals.orders)}
              </b>
            </div>
          ))}
          <hr />
          {d!.perStore.map((s) => (
            <div className="item" key={s.id}>
              <span>{s.name}</span>
              <b>{relative(s.lastSyncedAt)}</b>
            </div>
          ))}
        </div>,
        "Profit needs confirmed fees and product costs. It deducts refunds and any shipping, packaging and advertising you record. Unentered expenses and overheads are excluded.",
      )
    default:
      return null
  }
}
