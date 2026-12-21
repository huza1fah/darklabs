"use client"
import { useEffect, useState } from "react"
import {
  Bell,
  ClipboardCheck,
  FileText,
  Play,
  Plus,
  ArrowRight,
  Settings2,
  Workflow,
  RefreshCw,
} from "lucide-react"
import { toast } from "sonner"
import {
  conditions,
  effects,
  defaultLimit,
  rolling,
  noLimit,
  type Rule,
  type Kind,
  type Effect,
  type RulesView,
  type Outcome,
} from "@/lib/rule-types"
import { Box, Field, Empty, api, query, gbp, relative, useApp, ClientName } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Badge } from "./ui/badge"

const icons = { task: ClipboardCheck, notify: Bell, report: FileText }
const names: Record<Kind, string> = {
  stock: "Restock low inventory",
  margin: "Check order margins",
  sales: "Investigate a sales drop",
  feedback: "Review negative feedback",
  target: "Celebrate a monthly milestone",
  refunds: "Investigate refunds",
  dispatch: "Resolve late dispatches",
}
const defaultEffect: Record<Kind, Effect> = {
  stock: "task",
  margin: "notify",
  sales: "report",
  target: "report",
  feedback: "task",
  refunds: "task",
  dispatch: "notify",
}
const formatLimit = (kind: Kind, v: number) => (kind === "target" ? String(v / 100) : String(v))
const threshold = (kind: Kind, v: string) => (kind === "target" ? Math.round(Number(v) * 100) : Number(v))
const description = (r: Rule) =>
  conditions[r.trigger_kind] +
  (noLimit(r.trigger_kind)
    ? ""
    : " " +
      (r.trigger_kind === "target"
        ? gbp(r.threshold)
        : r.threshold + (r.trigger_kind === "stock" ? " units" : "%"))) +
  (rolling(r.trigger_kind) ? " · " + r.period_days + " days" : "")
const endpoint = "/api/platform/rules"
function Editor({
  rule,
  initial,
  close,
  refresh,
}: {
  rule?: Rule
  initial: Kind
  close: () => void
  refresh: () => void
}) {
  const { data, scope } = useApp()
  const stores = data.stores.filter(
    (s) => (!scope.clientId || s.client_id === scope.clientId) && (!scope.storeId || s.id === scope.storeId),
  )
  const [sid, store] = useState(rule?.store_id || stores[0]?.id)
  const selected = stores.find((s) => s.id === sid)
  const staff = data.people.filter(
    (p) => p.role === "admin" || (p.role === "operator" && p.client_id === selected?.client_id),
  )
  const me = staff.find((p) => p.user_id === data.user.id)?.id || ""
  const [person, assign] = useState(rule?.member_id || me)
  const [kind, choose] = useState<Kind>(initial)
  const [value, set] = useState(formatLimit(initial, rule?.threshold ?? defaultLimit[initial]))
  const [effect, apply] = useState<Effect>(rule?.effect ?? defaultEffect[initial])
  const [name, rename] = useState(rule?.name ?? names[initial])
  const [days, period] = useState(rule?.period_days ?? 7)
  const [active, toggle] = useState(rule?.enabled ?? false)
  const [preview, result] = useState<{ key: string; outcome: Outcome }>()
  const [busy, wait] = useState(false)
  const [error, message] = useState("")
  const payload = {
    agencyId: data.agency.id,
    clientId: selected?.client_id,
    storeId: sid,
    name,
    trigger_kind: kind,
    threshold: noLimit(kind) ? 0 : threshold(kind, value),
    effect,
    member_id: effect === "report" ? null : person,
    period_days: days,
    enabled: active,
    id: rule?.id,
    revision: rule?.revision,
  }
  const key = JSON.stringify(payload)
  const same = preview?.key === key
  async function submit() {
    if (!selected || busy) return
    wait(true)
    message("")
    try {
      const response = await api<Outcome>(endpoint, { ...payload, op: same ? "save" : "preview" })
      if (!same) result({ key, outcome: response })
      else {
        toast.success(active ? "Rule enabled" : "Rule saved and paused")
        close()
        refresh()
      }
    } catch (e) {
      message((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Box
      title={rule ? "Edit automation" : "New automation"}
      close={() => {
        if (!busy) close()
      }}
      description="Preview the outcome on current store data. Nothing runs until you enable the rule."
    >
      <form
        className="flow"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Rule name">
          <Input
            disabled={busy}
            value={name}
            onChange={(e) => rename(e.target.value)}
            required
            maxLength={100}
          />
        </Field>
        <Field label="Client and store">
          <select
            disabled={!!rule || busy}
            value={sid}
            required
            onChange={(e) => {
              store(e.target.value)
              assign(me)
            }}
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {data.clients.find((c) => c.id === s.client_id)?.name} · {s.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="space-y-3 rounded-xl bg-[var(--pale)] p-4">
          <Field label="When">
            <select
              value={kind}
              disabled={busy}
              onChange={(e) => {
                const k = e.target.value as Kind
                choose(k)
                set(formatLimit(k, defaultLimit[k]))
                if (name === names[kind]) rename(names[k])
              }}
            >
              {Object.entries(conditions).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {!noLimit(kind) && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={kind === "target" ? "Target (£)" : kind === "stock" ? "Units" : "Percentage"}>
                <Input
                  type="number"
                  min={kind === "margin" ? 0 : kind === "target" ? 0.01 : 1}
                  max={kind === "target" ? 21474836.47 : kind === "stock" ? 2147483647 : 100}
                  step={kind === "target" ? "0.01" : "1"}
                  required
                  value={value}
                  disabled={busy}
                  onChange={(e) => set(e.target.value)}
                />
              </Field>
              {rolling(kind) && (
                <Field label="Full UTC days">
                  <select value={days} disabled={busy} onChange={(e) => period(Number(e.target.value))}>
                    {[7, 14, 30].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
          )}
          <Field label="Then">
            <select value={effect} disabled={busy} onChange={(e) => apply(e.target.value as Effect)}>
              {Object.entries(effects).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {effect !== "report" && (
            <Field label={effect === "notify" ? "Send in-app notification to" : "Assign to"}>
              <select required value={person} disabled={busy} onChange={(e) => assign(e.target.value)}>
                <option value="">Choose a teammate</option>
                {staff.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.name}
                    {p.id === me ? " (you)" : ""}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <p className="muted text-xs">
            {effect === "report"
              ? "Drafts stay private until a team member publishes them."
              : effect === "task"
                ? "High-priority internal tasks are due tomorrow."
                : "Notifications appear under the bell in DarkLabs."}
          </p>
        </div>
        <label className="checkline">
          <input
            type="checkbox"
            disabled={busy || (data.portalOnly && !active)}
            checked={active}
            onChange={(e) => toggle(e.target.checked)}
          />{" "}
          Enable this rule when saved
        </label>
        {same && (
          <div role="status" className="rounded-lg border p-3 text-sm">
            <b>
              {preview.outcome.met === null
                ? "Incomplete data"
                : preview.outcome.met
                  ? "Condition met"
                  : "Condition not met"}
            </b>
            <p className="muted mt-1">{preview.outcome.message}</p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="form-footer">
          <Button variant="outline" type="button" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !selected}>
            {busy ? "Working…" : same ? (active ? "Save and enable" : "Save paused") : "Preview rule"}
            <ArrowRight />
          </Button>
        </div>
      </form>
    </Box>
  )
}

export function Automations() {
  const { data, scope, show, reload } = useApp()
  const [editor, edit] = useState<{ initial: Kind; rule?: Rule }>()
  const [view, viewData] = useState<RulesView>()
  const [version, update] = useState(0)
  const [error, message] = useState("")
  const [busy, wait] = useState(false)
  const url = endpoint + "?" + query(scope)
  const refresh = () => update((n) => n + 1)
  useEffect(() => {
    let live = true
    api<RulesView>(url)
      .then((r) => {
        if (live) {
          viewData(r)
          message("")
        }
      })
      .catch((e) => {
        if (live) message(e.message)
      })
    return () => {
      live = false
    }
  }, [url, version, data])
  const available = data.stores.some(
    (s) => (!scope.clientId || s.client_id === scope.clientId) && (!scope.storeId || s.id === scope.storeId),
  )
  const controls = async (rule: Rule, op: "toggle" | "check") => {
    wait(true)
    try {
      await api(endpoint, {
        agencyId: scope.agencyId,
        clientId: rule.client_id,
        storeId: rule.store_id,
        op,
        id: rule.id,
        revision: rule.revision,
        enabled: !rule.enabled,
      })
      toast.success(op === "check" ? "Rule checked" : rule.enabled ? "Rule paused" : "Rule enabled")
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      refresh()
      wait(false)
    }
  }
  return (
    <div className="stack">
      <section className="panel padded">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 basis-52">
            <h2>Store rules</h2>
            <p className="muted mt-1 text-sm">
              {data.demo
                ? "In demo mode, check enabled rules manually."
                : data.portalOnly
                  ? "The scheduler is offline. Save a paused rule for later."
                  : "Enabled rules run about every 15 minutes. Repeated checks skip unchanged matches."}
            </p>
          </div>
          <Button disabled={!available} onClick={() => edit({ initial: "stock" })}>
            <Plus />
            New rule
          </Button>
        </div>
        {available ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {(["stock", "sales", "feedback"] as const).map((k) => {
              const Icon = icons[defaultEffect[k]]
              return (
                <button
                  key={k}
                  onClick={() => edit({ initial: k })}
                  className="rounded-xl border p-4 text-left transition-colors hover:bg-[var(--pale)]"
                >
                  <div className="mb-3 flex items-center justify-between text-primary">
                    <Icon size={19} />
                    <ArrowRight size={15} />
                  </div>
                  <strong className="text-sm">{names[k]}</strong>
                  <p className="mt-1 text-xs muted">
                    {k === "stock"
                      ? "Below 10 units · Assign a task"
                      : k === "sales"
                        ? "Down 30% · Draft a report"
                        : "New issue · Assign an urgent task"}
                  </p>
                </button>
              )
            })}
          </div>
        ) : (
          <Empty>Connect a store before creating rules.</Empty>
        )}
      </section>
      <section className="panel padded">
        <div className="flex items-center justify-between">
          <h2>Your rules {view && "· " + view.rules.length}</h2>
          <Button variant="ghost" size="sm" onClick={refresh}>
            <RefreshCw />
            Refresh
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : !view ? (
          <Empty>Loading rules…</Empty>
        ) : !view.rules.length ? (
          <Empty>Start with a template or build your first rule.</Empty>
        ) : (
          <div className="divide-y">
            {view.rules.map((r) => (
              <article key={r.id} className="flex flex-wrap items-center gap-4 py-5">
                <Workflow className="text-primary" size={19} />
                <div className="min-w-0 flex-1 basis-60 space-y-1 break-words">
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{r.name}</b>
                    <Badge variant={r.enabled ? "default" : "secondary"}>
                      {r.enabled ? "Enabled" : "Paused"}
                    </Badge>
                  </div>
                  <p className="text-xs muted">
                    {data.clients.find((c) => c.id === r.client_id)?.name} ·{" "}
                    {data.stores.find((s) => s.id === r.store_id)?.name}
                  </p>
                  <p className="text-sm">
                    {description(r)} → {effects[r.effect]}
                    {r.member_id
                      ? " · " + (data.people.find((m) => m.id === r.member_id)?.name ?? "Access removed")
                      : ""}
                  </p>
                  <p className="muted text-xs">
                    {r.last_result ? relative(r.checked_at) + " · " + r.last_result : "No recent checks"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => edit({ initial: r.trigger_kind, rule: r })}
                  >
                    <Settings2 />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || (!r.enabled && data.portalOnly)}
                    onClick={() => controls(r, "toggle")}
                  >
                    {r.enabled ? "Pause" : "Enable"}
                  </Button>
                  {r.enabled && (
                    <Button size="sm" disabled={busy} onClick={() => controls(r, "check")}>
                      <Play />
                      Run now
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      {view && view.history.length > 0 && (
        <section className="panel padded">
          <h2>Recent activity</h2>
          <div className="divide-y">
            {view.history.map((h) => {
              const task = data.tasks.find((t) => t.id === h.resource_id)
              const report = data.reports.find((r) => r.id === h.resource_id)
              const Icon = icons[h.effect]
              return (
                <div key={h.id} className="flex flex-wrap items-center gap-3 py-4 text-sm">
                  <Icon size={18} className="text-primary" />
                  <div className="min-w-0 flex-1 basis-52 space-y-1 break-words">
                    <ClientName id={h.client_id} />
                    <p>{h.summary}</p>
                    <small className="muted">
                      {relative(h.created_at)} ·{" "}
                      {h.effect === "notify"
                        ? "Notified a teammate"
                        : h.effect === "task"
                          ? "Task created"
                          : "Report drafted"}
                    </small>
                  </div>
                  {task && (
                    <Button variant="outline" size="sm" onClick={() => show({ kind: "view-task", task })}>
                      View task
                    </Button>
                  )}
                  {report && (
                    <Button variant="outline" size="sm" onClick={() => show({ kind: "view-report", report })}>
                      View report
                    </Button>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}
      {editor && <Editor {...editor} refresh={refresh} close={() => edit(undefined)} />}
    </div>
  )
}
