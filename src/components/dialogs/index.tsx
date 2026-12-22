"use client"
import { useState, type FormEvent, type ReactNode } from "react"
import { Check, Copy, LoaderCircle, Lock, MailCheck, TriangleAlert, Users } from "lucide-react"
import { toast } from "sonner"
import { query } from "@/lib/client"
import { date, dateRange, due, sentence } from "@/lib/format"
import {
  personas,
  roles,
  today,
  type Client,
  type Persona,
  type Role,
  type Store,
  type Task,
} from "@/lib/models"
import { downloadFrom } from "@/lib/save"
import { ChangePassword } from "../account/change-password"
import { useApp, type Modal } from "../app"
import { Avatar, Chip, ClientName, Field } from "../bits"
import { Segments } from "../glass/liquid"
import { OrderDetail } from "../pages/order-detail"
import { taskStates } from "../pages/tasks"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { Input, NativeSelect, Textarea } from "../ui/input"
import { SearchDialog } from "./command-palette"
import { ConnectEbay } from "./connect-ebay"
import { CostForm } from "./cost"
import { DateRangePicker } from "./date-range-picker"
import { EbaySetup } from "./ebay-setup"
import { Actions } from "./frame"
import { ReportEditor } from "./report-editor"

function Box({
  open,
  title,
  detail,
  children,
  className,
}: {
  open: boolean
  title: ReactNode
  detail?: ReactNode
  children: ReactNode
  className?: string
}) {
  const { show } = useApp()
  const close = () => show(null)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className={className} onDismiss={close} aria-describedby={detail ? undefined : ""}>
        <DialogTitle>{title}</DialogTitle>
        {detail && <DialogDescription>{detail}</DialogDescription>}
        <div className="mt-5">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

/** The dialog's own submit button. It waits while a change is being saved. */
function Save({
  children,
  destructive,
  onClick,
}: {
  children: ReactNode
  destructive?: boolean
  onClick?: () => void
}) {
  const { busy } = useApp()
  return (
    <Button
      type={onClick ? "button" : "submit"}
      variant={destructive ? "destructive" : "default"}
      disabled={busy}
      onClick={onClick}
    >
      {busy && <LoaderCircle className="animate-spin" />}
      {children}
    </Button>
  )
}

function useSubmit() {
  const { mutate } = useApp()
  return (action: string, message?: string, extra: Record<string, unknown> = {}) =>
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      void mutate(action, { ...Object.fromEntries(new FormData(e.currentTarget)), ...extra }, message)
    }
}

function copy(text: string, done: string) {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(done))
    .catch(() => toast.error("Your browser blocked copying. Select the text instead."))
}

export function Dialogs({ modal: m, open }: { modal: Modal; open: boolean }) {
  const { data, show, mutate } = useApp()
  const submit = useSubmit()
  switch (m.kind) {
    case "search":
      return <SearchDialog open={open} />
    case "dates":
      return <DateRangePicker open={open} />
    case "report":
      return <ReportEditor open={open} report={m.report} text={m.text} clientId={m.clientId} />
    case "roles":
      return <Roles open={open} />
    case "profile":
      return <Profile open={open} />
    case "export":
      return <Export open={open} />
    case "client":
      return <NewClient open={open} />
    case "invite":
      return <Invite open={open} clientId={m.clientId} />
    case "task":
      return <NewTask open={open} status={m.status} />
    case "view-task":
      return <ViewTask open={open} task={m.task} />
    case "order":
      return (
        <Box open={open} title={<span className="tabular">{m.order.order_ref}</span>}>
          <OrderDetail order={m.order} />
        </Box>
      )
    case "cost":
      return (
        <Box open={open} title="Unit cost" detail={m.product.title}>
          <CostForm product={m.product} />
        </Box>
      )
    case "connect":
      return (
        <Box
          open={open}
          title={m.store ? "Reconnect eBay" : data.ebaySetup && !data.ebay ? "Set up eBay" : "Connect eBay"}
          detail={
            m.store
              ? "Sign in with the original seller account. Your history and reports stay as they are."
              : data.ebaySetup && !data.ebay
                ? "Register your app before connecting a seller account."
                : "Adding a store never replaces one that’s already connected."
          }
        >
          <ConnectEbay store={m.store} />
        </Box>
      )
    case "nudge":
      return <Nudge open={open} store={m.store} />
    case "ebay-setup":
      return (
        <Box
          open={open}
          title="eBay app"
          detail="One production app serves every agency and seller on this installation."
        >
          <EbaySetup />
        </Box>
      )
    case "edit-client":
      return (
        <Box
          open={open}
          title="Edit client"
          detail="For your team’s records. Saving doesn’t send an invitation."
        >
          <form
            className="grid gap-4"
            onSubmit={submit("edit-client", "Client details saved", { clientId: m.client.id })}
          >
            <Field label="Business name">
              <Input name="name" required maxLength={160} defaultValue={m.client.name} />
            </Field>
            <Field label="Contact email" optional>
              <Input type="email" name="email" maxLength={254} defaultValue={m.client.contact_email ?? ""} />
            </Field>
            <Actions>
              <Save>Save changes</Save>
            </Actions>
          </form>
        </Box>
      )
    case "remove": {
      const place = data.clients.find((c) => c.id === m.person.client_id)?.name || data.agency.name
      return (
        <Box
          open={open}
          title={`Remove ${m.person.name}?`}
          detail={`They lose access to ${place} on their next click. Their open tasks become unassigned, and what they wrote stays.`}
        >
          <Actions>
            <Save destructive onClick={() => mutate("remove", { id: m.person.id }, "Access removed")}>
              Remove access
            </Save>
          </Actions>
        </Box>
      )
    }
    case "revoke":
      return (
        <Box
          open={open}
          title="Revoke this invitation?"
          detail={`The link sent to ${m.invite.email} stops working straight away.`}
        >
          <Actions>
            <Save destructive onClick={() => mutate("revoke", { id: m.invite.id }, "Invitation revoked")}>
              Revoke invitation
            </Save>
          </Actions>
        </Box>
      )
    case "link":
      return m.url ? (
        <Box
          open={open}
          title="Invitation ready"
          detail={`${m.sent ? "Sent to" : "No email was sent. Share this private link with"} ${m.email}. It works once and expires in seven days.`}
        >
          <div className="grid gap-3">
            <Input
              readOnly
              aria-label="Private invitation link"
              onFocus={(e) => e.currentTarget.select()}
              value={m.url}
            />
            <Button className="justify-self-end" onClick={() => copy(m.url!, "Invitation link copied")}>
              <Copy /> Copy link
            </Button>
          </div>
        </Box>
      ) : (
        <Box
          open={open}
          title={
            <span className="flex items-center gap-2.5">
              {m.sent ? <MailCheck className="text-good" /> : <TriangleAlert className="text-warn" />}
              {m.sent ? "Invitation sent" : "The email didn’t go out"}
            </span>
          }
          detail={
            m.sent
              ? `${m.email} has a private link that works once and expires in seven days.`
              : `The invitation for ${m.email} was saved, but the email couldn’t be delivered. Check the address and your mail settings, then invite them again from Team.`
          }
        >
          <div className="flex justify-end">
            <Button onClick={() => show(null)}>Done</Button>
          </div>
        </Box>
      )
    default:
      return null
  }
}

/** Staff can't approve eBay access for a client, so this puts the request where the client will see it. */
function Nudge({ open, store }: { open: boolean; store: Store }) {
  const { data, mutate } = useApp()
  const name = data.clients.find((c) => c.id === store.client_id)?.name ?? "the client"
  const since = store.last_synced_at ? ` No orders have arrived since ${date(store.last_synced_at)}.` : ""
  return (
    <Box
      open={open}
      title={`Ask ${name} to reconnect`}
      detail="This appears in their Updates. Their home page also has a Reconnect button."
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const body = String(new FormData(e.currentTarget).get("body"))
          void mutate("note", { clientId: store.client_id, body, internal: false }, `Shared with ${name}`)
        }}
      >
        <Textarea
          name="body"
          required
          autoFocus
          maxLength={12000}
          aria-label="Message to the client"
          className="min-h-36"
          defaultValue={`eBay access for ${store.name} has expired.${since} Please choose Reconnect eBay in your portal and approve access again. It takes about a minute, and your history stays in place.`}
        />
        <Actions>
          <Save>Share update</Save>
        </Actions>
      </form>
    </Box>
  )
}

const access: Record<Role, string> = {
  operator: "Runs one client’s stores, tasks, notes and reports.",
  admin: "Sees every client, and manages the team, brand and settings.",
  owner: "Connects the client’s eBay store and uses their portal.",
  viewer: "Reads the client’s published reports, and nothing else.",
}

function Roles({ open }: { open: boolean }) {
  const { data, switchRole, busy } = useApp()
  const about: Record<Persona, string> = {
    admin: "Runs the agency, all clients",
    operator: "Assigned to two clients",
    owner: "Owns Forma Studio, sees the client portal",
    viewer: "Reads Forma Studio’s reports",
    other: "A separate agency with its own brand",
  }
  return (
    <Box
      open={open}
      title="Switch demo login"
      detail="The same sample data, through someone else’s permissions."
    >
      <div className="-mx-2 grid">
        {(Object.keys(personas) as Persona[]).map((k) => {
          const current = data.user.email === k + "@darklabs.test"
          return (
            <button
              key={k}
              type="button"
              className="matter py-2.5!"
              disabled={busy || current}
              onClick={() => switchRole(k)}
            >
              <Avatar name={personas[k]} size={38} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{personas[k]}</span>
                <span className="block text-sm text-ink-2">{about[k]}</span>
              </span>
              {current ? (
                <Check size={18} className="text-brand" />
              ) : (
                <span className="text-xs text-ink-3">{roles[k]}</span>
              )}
            </button>
          )
        })}
      </div>
    </Box>
  )
}

function Profile({ open }: { open: boolean }) {
  const { data } = useApp()
  return (
    <Box open={open} title="Your account">
      <div className="grid gap-5">
        <div className="flex items-center gap-4">
          <Avatar name={data.user.name} size={56} />
          <div className="min-w-0">
            <p className="text-lg font-semibold">{data.user.name}</p>
            <p className="truncate text-ink-2">{data.user.email}</p>
          </div>
        </div>
        <dl className="grid gap-3 border-y py-4">
          <div className="flex justify-between gap-4">
            <dt className="text-ink-2">Role at {data.agency.name}</dt>
            <dd className="font-medium">{roles[data.role]}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-ink-2">You can see</dt>
            <dd className="grid justify-items-end gap-1.5 font-medium">
              {data.role === "admin"
                ? "Every client"
                : data.clients.map((c) => <ClientName key={c.id} id={c.id} size={20} />)}
            </dd>
          </div>
        </dl>
        {data.demo ? (
          <p className="text-sm text-ink-3">Passwords can’t be changed in the demo.</p>
        ) : (
          <ChangePassword email={data.user.email} />
        )}
      </div>
    </Box>
  )
}

const exports = {
  summary: ["Performance summary", "One row per store: sales, orders, refunds, fees and profit"],
  orders: ["Orders and financials", "One row per order, with what’s known about each"],
  products: ["Products", "Sales, units, stock and unit cost by SKU"],
} as const
function Export({ open }: { open: boolean }) {
  const { page, scope, client, show } = useApp()
  const [kind, setKind] = useState<keyof typeof exports>(
    page === "Orders" ? "orders" : page === "Products" ? "products" : "summary",
  )
  return (
    <Box
      open={open}
      title="Export"
      detail={`${client?.name || "All clients"}, ${dateRange(scope.start, scope.end, true)}. Every record is included, whatever you’ve searched for.`}
    >
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          downloadFrom(
            "/api/platform/export?" + query({ ...scope, kind }),
            `${kind}-${scope.start}-${scope.end}.csv`,
          )
          show(null)
        }}
      >
        <div role="radiogroup" aria-label="What to export" className="grid gap-2">
          {(Object.keys(exports) as (keyof typeof exports)[]).map((k) => (
            <label key={k} className="tile cursor-pointer py-3">
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => setKind(k)}
                className="size-4.5 shrink-0"
              />
              <span>
                <span className="block">{exports[k][0]}</span>
                <span className="block text-sm font-normal text-ink-2">{exports[k][1]}</span>
              </span>
            </label>
          ))}
        </div>
        <Actions>
          <Button>Download CSV</Button>
        </Actions>
      </form>
    </Box>
  )
}

function NewClient({ open }: { open: boolean }) {
  const { data } = useApp()
  const submit = useSubmit()
  const internal = data.internalClients
  return (
    <Box
      open={open}
      title="Add client"
      detail={
        internal
          ? "Only your team can open it. Invite the owner from Team once email delivery is set up."
          : "They get a private workspace and an invitation to create their own login."
      }
    >
      <form
        className="grid gap-4"
        onSubmit={internal ? submit("client-only", "Client workspace created") : submit("client")}
      >
        <Field label="Business name">
          <Input name="name" required maxLength={160} autoFocus />
        </Field>
        <Field
          label={internal ? "Contact email" : "Owner’s email"}
          optional={internal}
          hint={internal ? undefined : "The person who can approve access on eBay"}
        >
          <Input type="email" required={!internal} name="email" placeholder="owner@example.com" />
        </Field>
        <Actions>
          <Save>{internal ? "Create workspace" : "Create and invite"}</Save>
        </Actions>
      </form>
    </Box>
  )
}

function ClientSelect({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (id: string) => void
  disabled?: boolean
}) {
  const { data } = useApp()
  return (
    <Field label="Client">
      <NativeSelect
        name="clientId"
        required
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {!data.clients.length && <option value="">Add a client first</option>}
        {data.clients.map((c: Client) => (
          <option value={c.id} key={c.id}>
            {c.name}
          </option>
        ))}
      </NativeSelect>
    </Field>
  )
}

function Invite({ open, clientId }: { open: boolean; clientId?: string }) {
  const { data, scope } = useApp()
  const submit = useSubmit()
  const [role, setRole] = useState<Role>(clientId ? "owner" : data.clients.length ? "operator" : "admin")
  const [target, setTarget] = useState(clientId || scope.clientId || data.clients[0]?.id || "")
  return (
    <Box open={open} title="Invite someone">
      <form className="grid gap-4" onSubmit={submit("invite", undefined, { role })}>
        <Field label="Email">
          <Input type="email" required name="email" autoFocus />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">What they can do</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(Object.keys(access) as Role[]).map((r) => (
              <label key={r} className="tile cursor-pointer items-start! py-3">
                <input
                  type="radio"
                  name="role-choice"
                  checked={role === r}
                  onChange={() => setRole(r)}
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>
                  <span className="block text-sm">{roles[r]}</span>
                  <span className="mt-0.5 block text-xs font-normal text-ink-2">{access[r]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {role !== "admin" && <ClientSelect value={target} onChange={setTarget} />}
        <Actions>
          <Save>Create invitation</Save>
        </Actions>
      </form>
    </Box>
  )
}

/** Private unless someone says otherwise. */
function Visibility({ internal, onChange }: { internal: boolean; onChange: (internal: boolean) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm font-medium">
      Who can see it
      <Segments
        label="Who can see it"
        value={internal ? "team" : "client"}
        onChange={(v) => onChange(v === "team")}
        options={[
          {
            value: "team",
            label: (
              <>
                <Lock size={14} /> Your team
              </>
            ),
          },
          {
            value: "client",
            label: (
              <>
                <Users size={14} /> Client too
              </>
            ),
          },
        ]}
      />
    </div>
  )
}

function NewTask({ open, status }: { open: boolean; status?: Task["status"] }) {
  const { data, scope, mutate } = useApp()
  const [target, setTarget] = useState(scope.clientId || data.clients[0]?.id || "")
  const [internal, setInternal] = useState(true)
  const [priority, setPriority] = useState<Task["priority"]>("medium")
  const members = [
    ...new Map(
      data.people
        .filter((p) => p.role === "admin" || (p.role === "operator" && p.client_id === target))
        .map((p) => [p.user_id, p]),
    ).values(),
  ]
  return (
    <Box open={open} title="New task">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void mutate(
            "task",
            { ...Object.fromEntries(new FormData(e.currentTarget)), priority, internal },
            "Task created",
          )
        }}
      >
        <Field label="What needs doing">
          <Input name="title" required maxLength={160} autoFocus />
        </Field>
        <Field label="Details" optional>
          <Textarea name="description" maxLength={12000} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ClientSelect value={target} onChange={setTarget} />
          <Field label="Assigned to">
            <NativeSelect name="assignee" key={target}>
              <option value="">Nobody yet</option>
              {members.map((p) => (
                <option key={p.id} value={p.user_id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Due">
            <Input name="due" type="date" min={today()} />
          </Field>
          <div className="grid content-start gap-1.5 text-sm font-medium">
            Priority
            <Segments
              label="Priority"
              value={priority}
              onChange={setPriority}
              className="flex! h-10 *:h-8.5! *:flex-1"
              options={[
                { value: "low", label: "Low" },
                { value: "medium", label: "Normal" },
                { value: "high", label: "High" },
              ]}
            />
          </div>
        </div>
        <Visibility internal={internal} onChange={setInternal} />
        {status === "in_progress" && (
          <p className="text-xs text-ink-3">New tasks start in To do. Drag it across once it’s under way.</p>
        )}
        <Actions>
          <Save>Create task</Save>
        </Actions>
      </form>
    </Box>
  )
}

function ViewTask({ open, task: given }: { open: boolean; task: Task }) {
  const { data, staff, mutate, busy } = useApp()
  const t = data.tasks.find((x) => x.id === given.id) ?? given
  const [status, setStatus] = useState(t.status)
  const person = data.people.find((p) => p.user_id === t.assignee_id)
  const facts: [string, ReactNode][] = [
    ["Client", <ClientName key="c" id={t.client_id} size={20} />],
    [
      "Due",
      t.due_date ? (
        <span key="d" className={t.status !== "done" && t.due_date < today() ? "text-bad" : ""}>
          {t.status === "done" ? date(t.due_date, true) : due(t.due_date, today())}
        </span>
      ) : (
        "No date"
      ),
    ],
    ["Priority", t.priority === "medium" ? "Normal" : sentence(t.priority)],
    ...(staff
      ? ([
          ["Assigned to", person?.name ?? "Nobody yet"],
          ["Visible to", t.internal ? "Your team" : "Your team and the client"],
        ] as [string, ReactNode][])
      : []),
  ]
  return (
    <Box open={open} title={t.title}>
      <div className="grid gap-5">
        {t.description && <p className="whitespace-pre-line text-ink-2">{t.description}</p>}
        <dl className="grid gap-2.5 border-y py-4">
          {facts.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-4">
              <dt className="text-ink-2">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {staff ? (
          <Segments
            label="Status"
            value={status}
            className={"flex! *:flex-1 " + (busy ? "pointer-events-none opacity-60" : "")}
            onChange={(next) => {
              setStatus(next)
              void mutate(
                "task-status",
                { id: t.id, clientId: t.client_id, status: next },
                `Moved to ${taskStates[next].toLowerCase()}`,
              )
            }}
            options={(Object.keys(taskStates) as Task["status"][]).map((s) => ({
              value: s,
              label: taskStates[s],
            }))}
          />
        ) : (
          <Chip
            tone={t.status === "done" ? "good" : t.status === "in_progress" ? "brand" : "plain"}
            className="justify-self-start"
          >
            {taskStates[t.status]}
          </Chip>
        )}
      </div>
    </Box>
  )
}
