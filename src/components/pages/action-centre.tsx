"use client"
import { useState } from "react"
import {
  Check,
  ChevronRight,
  CircleCheck,
  LoaderCircle,
  Store as StoreIcon,
  UserRoundPlus,
} from "lucide-react"
import { toast } from "sonner"
import type { Signal } from "@/lib/action-task"
import { num, plural } from "@/lib/format"
import { taskFor, updated } from "@/lib/insight"
import type { Task } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp, type Page } from "../app"
import { Avatar, Chip, Empty, Logo, Panel } from "../bits"
import { Segments } from "../glass/liquid"
import { signalIcons } from "../shell/icons"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { Pair } from "./parts"
import { Paging } from "./table"
import { taskStates } from "./tasks"

type Rule = Signal["rule"]
/** What the server looks for, in the words of whoever has to act on it, and the page with the figures behind it. */
const checks: Record<Rule, { name: string; when: string; page: Page }> = {
  loss: {
    name: "Losses",
    when: "A product or a store that lost money once its costs are known",
    page: "Profit",
  },
  sales: { name: "Falling sales", when: "Down 25% or more on the period before", page: "Overview" },
  refunds: { name: "Refunds", when: "10% of sales or more", page: "Orders" },
  stock: { name: "Low stock", when: "Five units or fewer left", page: "Products" },
  costs: { name: "Missing costs", when: "No unit cost yet, unsold listings included", page: "Products" },
}
const rules = Object.keys(checks) as Rule[]
const size = 20

export function ActionCentre() {
  const { data, client, partial, route } = useApp()
  const [view, setView] = useState<"all" | "new" | "tracked">("all")
  const [rule, setRule] = useState<Rule | null>(null)
  const [page, setPage] = useState(1)
  const d = data.dashboard!
  const all = data.actions.map((signal) => ({ signal, task: taskFor(signal, data.tasks) }))
  const ofRule = all.filter((a) => !rule || a.signal.rule === rule)
  const groups = {
    all: ofRule,
    new: ofRule.filter((a) => !a.task),
    tracked: ofRule.filter((a) => a.task),
  }
  const shown = groups[view]
  const now = Math.min(page, Math.ceil(shown.length / size) || 1)
  const loose = all.filter((a) => !a.task).length
  const place = client ? "" : ` across ${plural(d.perStore.length, "store")}`
  return (
    <>
      <PageHead
        title="Action centre"
        detail={
          !d.perStore.length
            ? "Checks start once a store is connected."
            : !d.totals.lastSyncedAt
              ? "Checks start once the first import has finished."
              : !all.length
                ? `All five checks are clear${place}.`
                : loose
                  ? `${plural(loose, "alert")}${place} ${loose === 1 ? "has" : "have"} nobody on ${loose === 1 ? "it" : "them"} yet.`
                  : `Somebody is on ${all.length === 1 ? "the only alert" : `all ${num(all.length)} alerts`}${place}.`
        }
      />
      <Pair aside>
        <section className={cn("sheet transition-opacity", partial && "opacity-70")} aria-label="Alerts">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 pb-3 sm:px-5">
            <Segments
              label="Show"
              value={view}
              onChange={(v) => {
                setView(v)
                setPage(1)
              }}
              options={[
                { value: "all", label: "All", count: groups.all.length },
                { value: "new", label: "New", count: groups.new.length },
                { value: "tracked", label: "In tasks", count: groups.tracked.length },
              ]}
            />
            {d.perStore.length > 0 && <p className="text-xs text-ink-3">{updated(d.perStore)}</p>}
          </div>
          {shown.length ? (
            <ul className="divide-y border-t">
              {shown.slice((now - 1) * size, now * size).map(({ signal, task }) => (
                <Alert key={signal.key} signal={signal} task={task} />
              ))}
            </ul>
          ) : !d.perStore.length ? (
            <Empty icon={StoreIcon} title="No store to check yet">
              <Button variant="outline" size="sm" onClick={() => route("Stores")}>
                Go to stores
              </Button>
            </Empty>
          ) : (
            <Empty
              title={
                !all.length
                  ? "Nothing needs attention"
                  : view === "tracked"
                    ? "No alert has a task yet"
                    : rule
                      ? `No ${view === "new" ? "new " : ""}alerts about ${checks[rule].name.toLowerCase()}`
                      : "Every alert has somebody on it"
              }
            >
              {!all.length && "Choose a longer period to compare more of the store’s history."}
            </Empty>
          )}
          <Paging page={now} size={size} total={shown.length} onPage={setPage} />
        </section>
        <Panel title="What is checked" bare className="pb-3">
          <div className="grid gap-0.5 px-3">
            {rules.map((r) => {
              const found = all.filter((a) => a.signal.rule === r)
              const Icon = signalIcons[r]
              const high = found.some((a) => a.signal.priority === "high")
              return (
                <button
                  key={r}
                  type="button"
                  className="matter items-start! py-2.5!"
                  aria-pressed={rule === r}
                  aria-current={rule === r || undefined}
                  disabled={!found.length && rule !== r}
                  onClick={() => {
                    setRule(rule === r ? null : r)
                    setPage(1)
                  }}
                >
                  <span
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-[10px]",
                      !found.length
                        ? "bg-well-2 text-ink-3"
                        : high
                          ? "bg-bad-soft text-bad"
                          : "bg-warn-soft text-warn",
                    )}
                  >
                    <Icon size={16} strokeWidth={1.9} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{checks[r].name}</span>
                    <span className="block text-xs text-ink-2">{checks[r].when}</span>
                  </span>
                  <span className="pt-1 text-sm tabular">
                    {found.length ? (
                      <>
                        {num(found.length)}
                        <span className="sr-only"> {found.length === 1 ? "alert" : "alerts"}</span>
                      </>
                    ) : d.totals.lastSyncedAt ? (
                      <Check size={16} className="mt-0.5 text-good" aria-label="Clear" />
                    ) : (
                      <span className="text-ink-3">–</span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="px-5 pt-3 pb-2 text-xs text-ink-3 sm:px-6">
            Sales, refunds and losses follow the dates above. Stock is the latest eBay reported. An alert goes
            away by itself once the figures behind it change.
          </p>
        </Panel>
      </Pair>
    </>
  )
}

function Alert({ signal: s, task }: { signal: Signal; task?: Task }) {
  const { data, client, route, show } = useApp()
  const Icon = signalIcons[s.rule]
  const person = data.people.find((p) => p.user_id === task?.assignee_id)
  const owner = data.clients.find((c) => c.id === s.clientId)
  const named = (example: string) => {
    // The server gives a SKU and its figure. The title says more, when the product is on this page.
    const [what, ...rest] = example.split(" · ")
    const product = data.dashboard?.products.find((p) => p.storeId === s.storeId && p.sku && p.sku === what)
    return { what: product?.title ?? what, figure: rest.join(" ") }
  }
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-3.5 px-4 py-4.5 sm:px-5">
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-[12px]",
          s.priority === "high" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn",
        )}
      >
        <Icon size={19} strokeWidth={1.8} />
        <span className="sr-only">{s.priority === "high" ? "Urgent" : "Needs attention"}</span>
      </span>
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="font-medium">{s.title}</h2>
        <p className="mt-0.5 flex min-w-0 items-center gap-2 text-sm text-ink-2">
          {!client && <Logo client={owner} size={18} />}
          <span className="truncate">{s.store}</span>
        </p>
        <p className="mt-2 max-w-[70ch] text-sm text-ink-2 [overflow-wrap:anywhere]">{s.detail}</p>
        {s.examples.length > 0 && (
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {s.examples.map(named).map(({ what, figure }, i) => (
              <li key={i} className="flex max-w-full gap-1.5 rounded-[9px] bg-well px-2.5 py-1 text-xs">
                <span className="truncate">{what}</span>
                {figure && <span className="shrink-0 text-ink-2 tabular">{figure}</span>}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <Button
            variant="link"
            size="sm"
            className="h-auto! p-0!"
            onClick={() =>
              route(checks[s.rule].page, { clientId: s.clientId, storeId: s.storeId }, s.rule === "loss")
            }
          >
            {s.recommendation} <ChevronRight />
          </Button>
          {s.rule === "costs" && (
            <Button
              variant="link"
              size="sm"
              className="h-auto! p-0!"
              onClick={() => show({ kind: "cost-import", storeId: s.storeId })}
            >
              Import a cost file
            </Button>
          )}
        </p>
      </div>
      {task ? (
        <button
          type="button"
          className="tile ml-14 min-h-0! py-2.5! pr-3! pl-3! max-sm:w-[calc(100%-56px)] sm:ml-0 sm:max-w-60"
          onClick={() => show({ kind: "view-task", task })}
        >
          {person ? (
            <Avatar name={person.name} size={28} />
          ) : (
            <CircleCheck size={20} className="text-ink-3" />
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{person?.name ?? "Nobody assigned"}</span>
            <span className="block text-xs font-normal text-ink-2">
              {taskStates[task.status]}, open the task
            </span>
          </span>
        </button>
      ) : (
        <Assign signal={s} />
      )}
    </li>
  )
}

/** Choosing a person is the whole action: it gives them a private task with the alert’s details in it. */
function Assign({ signal: s }: { signal: Signal }) {
  const { data, scope, busy, mutate } = useApp()
  const [sending, setSending] = useState(false)
  const me = data.user.id
  const staff = [
    ...new Map(
      data.people
        .filter((m) => m.role === "admin" || (m.role === "operator" && m.client_id === s.clientId))
        .map((m) => [m.user_id, m]),
    ).values(),
  ].sort((a, b) => Number(b.user_id === me) - Number(a.user_id === me) || a.name.localeCompare(b.name))
  const due = s.priority === "high" ? "tomorrow" : "in three days"
  async function give(assignee: string, name: string) {
    setSending(true)
    const result = await mutate("action-task", {
      clientId: s.clientId,
      storeId: s.storeId,
      start: scope.start,
      end: scope.end,
      key: s.key,
      assignee,
    })
    setSending(false)
    if (result)
      toast.success(
        result.created
          ? `${assignee === me ? "You have" : `${name} has`} a new task, due ${due}`
          : "Somebody already has a task for this",
      )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="ml-14 sm:ml-0"
          disabled={busy}
          aria-label={`Assign ${s.title} at ${s.store}`}
        >
          {sending ? <LoaderCircle className="animate-spin" /> : <UserRoundPlus />} Assign
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          Who should look into it?
          <span className="mt-0.5 block text-xs font-normal text-ink-2">
            They get a task only your team can see, due {due}.
          </span>
        </DropdownMenuLabel>
        {staff.map((p) => (
          <DropdownMenuItem key={p.user_id} onSelect={() => void give(p.user_id, p.name)}>
            <Avatar name={p.name} size={26} />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {p.user_id === me && <Chip className="h-5! px-2!">You</Chip>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
