"use client"
import { useState } from "react"
import {
  ArrowRight,
  BadgePoundSterling,
  ChartNoAxesCombined,
  ClipboardCheck,
  PackageOpen,
  ReceiptText,
  TrendingDown,
  UserRoundPlus,
} from "lucide-react"
import { toast } from "sonner"
import { useApp, Empty, ClientName, relative } from "./shared"
import { Button } from "./ui/button"
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs"
import type { Signal } from "@/lib/action-task"
import type { Task } from "@/lib/models"

const icons = {
  stock: PackageOpen,
  sales: ChartNoAxesCombined,
  costs: BadgePoundSterling,
  refunds: ReceiptText,
  loss: TrendingDown,
}
function AlertRow({ item, task }: { item: Signal; task?: Task }) {
  const { data, scope, busy, route, show, mutate } = useApp()
  const [person, assign] = useState(data.user.id)
  const staff = data.people.filter(
    (m) => m.role === "admin" || (m.role === "operator" && m.client_id === item.clientId),
  )
  const assigned = staff.find((p) => p.user_id === task?.assignee_id)
  const target =
    item.rule === "loss"
      ? "Profit"
      : item.rule === "refunds"
        ? "Orders"
        : item.rule === "sales"
          ? "Overview"
          : "Products"
  const Icon = icons[item.rule]
  async function create() {
    const result = await mutate("action-task", {
      clientId: item.clientId,
      storeId: item.storeId,
      start: scope.start,
      end: scope.end,
      key: item.key,
      assignee: person,
    })
    if (result)
      toast.success(result.created ? "Assigned an internal task" : "A task is already open for this issue")
  }
  return (
    <article className="flex flex-wrap gap-4 py-5">
      <div
        className={
          "grid size-10 shrink-0 place-items-center rounded-xl " +
          (item.priority === "high" ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")
        }
      >
        <Icon size={20} />
      </div>
      <div className="min-w-0 flex-1 basis-56 space-y-2 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <ClientName id={item.clientId} />
          <span className="muted">/ {item.store}</span>
        </div>
        <div>
          <h3 className="font-semibold">{item.title}</h3>
          <p className="muted mt-1 text-sm">{item.detail}</p>
        </div>
        {!!item.examples.length && (
          <div className="flex flex-wrap gap-1.5">
            {item.examples.map((name, i) => (
              <span key={i} className="rounded-md bg-[var(--pale)] px-2 py-1 text-xs">
                {name}
              </span>
            ))}
          </div>
        )}
        <button
          className="link text-sm"
          onClick={() =>
            route(target, { clientId: item.clientId, storeId: item.storeId }, item.rule === "loss")
          }
        >
          {item.recommendation} <ArrowRight size={14} />
        </button>
      </div>
      <div className="w-full self-center sm:max-w-56">
        {task ? (
          <div className="space-y-2">
            <div className="muted text-xs">
              {assigned?.name || "Unassigned"} · {task.status === "in_progress" ? "In progress" : "To do"}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => show({ kind: "view-task", task })}
            >
              <ClipboardCheck />
              View task
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <select
              className="w-full max-w-full rounded-md border bg-background px-2 py-2 text-sm"
              aria-label={"Assign " + item.title + " at " + item.store}
              value={person}
              onChange={(e) => assign(e.target.value)}
            >
              {staff.map((p) => (
                <option value={p.user_id} key={p.id}>
                  {p.user_id === data.user.id ? "Assign to me" : p.name}
                </option>
              ))}
            </select>
            <Button
              disabled={busy || !staff.some((p) => p.user_id === person)}
              size="sm"
              className="w-full"
              onClick={create}
            >
              <UserRoundPlus />
              Create task
            </Button>
            <p className="muted text-center text-xs">
              Internal · due {item.priority === "high" ? "tomorrow" : "in 3 days"}
            </p>
          </div>
        )}
      </div>
    </article>
  )
}
export function ActionCentre() {
  const { data } = useApp()
  const [filter, set] = useState("all")
  const open = new Map(
    data.tasks.filter((t) => t.action_key && t.status !== "done").map((t) => [t.action_key, t]),
  )
  const groups = [
    { id: "all", label: "All", items: data.actions },
    { id: "new", label: "New", items: data.actions.filter((i) => !open.has(i.key)) },
    { id: "tracked", label: "In tasks", items: data.actions.filter((i) => open.has(i.key)) },
  ]
  const alerts = groups.find((g) => g.id === filter)!.items
  const d = data.dashboard!
  return (
    <section className="panel padded">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={filter} onValueChange={set}>
          <TabsList>
            {groups.map((g) => (
              <TabsTrigger key={g.id} value={g.id}>
                {g.label} {g.items.length}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <span className="muted text-xs">
          {d.perStore.length} {d.perStore.length === 1 ? "store" : "stores"} · Oldest order sync{" "}
          {relative(d.totals.lastSyncedAt).toLowerCase()}
        </span>
      </div>
      <details className="my-3 text-xs muted">
        <summary className="cursor-pointer">How alerts work</summary>
        <p className="mt-2 max-w-3xl leading-5">
          Sales drops of 25% or more compare equal periods. Refunds trigger at 10% of gross sales. Losses
          require reconciled costs and fees. Stock of five units or fewer uses the latest inventory. Missing
          unit costs include unsold listings. Alerts clear when the underlying data changes.
        </p>
      </details>
      <div className="divide-y border-t">
        {alerts.map((item) => (
          <AlertRow item={item} key={item.key} task={open.get(item.key)} />
        ))}
      </div>
      {!alerts.length && (
        <Empty>
          {!d.perStore.length
            ? "Connect a store to start checking for issues."
            : !d.totals.lastSyncedAt
              ? "Waiting for store data."
              : "No matching alerts for this period."}
        </Empty>
      )}
    </section>
  )
}
