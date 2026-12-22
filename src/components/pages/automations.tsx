"use client"
import { Fragment, useState, type ReactNode } from "react"
import { LoaderCircle, Play, Plus, Store as StoreIcon, Workflow } from "lucide-react"
import { toast } from "sonner"
import { api, query } from "@/lib/client"
import { num, plural, relative, spokenDates, stop } from "@/lib/format"
import { defaultLimit, type Kind, type Rule, type RuleEvent, type RulesView } from "@/lib/rule-types"
import { lastReading, ruleKinds, ruleWords, type Reading, type Word } from "@/lib/rule-words"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Chip, Empty, Logo, More, Panel, Problem, Skeleton } from "../bits"
import { Segments } from "../glass/liquid"
import { effectIcons, ruleIcons } from "../shell/icons"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"
import { Switch } from "../ui/switch"
import { useRead } from "../use-read"
import { Pair } from "./parts"
import { Paging } from "./table"

const kinds = Object.keys(ruleKinds) as Kind[]
const size = 20
/** A rule nobody has set up yet, to read its sentence from. */
const example = (kind: Kind) => ({
  name: ruleKinds[kind].name,
  trigger_kind: kind,
  threshold: defaultLimit[kind],
  period_days: 7,
  effect: ruleKinds[kind].effect,
  member_id: null,
})

export function Automations() {
  const { data, scope, client, route, show } = useApp()
  const { agencyId, clientId, storeId } = scope
  const path = "/api/platform/rules?" + query({ agencyId, clientId, storeId })
  const { result, error, waiting, old, again } = useRead<RulesView>(path, { after: data })
  const [view, setView] = useState<"all" | "on" | "paused">("all")
  const [page, setPage] = useState(1)
  const available = data.stores.some(
    (s) => (!clientId || s.client_id === clientId) && (!storeId || s.id === storeId),
  )
  const rules = result?.rules ?? []
  const groups = { all: rules, on: rules.filter((r) => r.enabled), paused: rules.filter((r) => !r.enabled) }
  const shown = groups[view]
  const now = Math.min(page, Math.ceil(shown.length / size) || 1)
  const start = (kind: Kind) => show({ kind: "rule", start: kind })
  return (
    <>
      <PageHead title="Automations" detail={summary(available, result, client?.name)}>
        {available && <NewRule onPick={start} />}
      </PageHead>
      {!available ? (
        <section className="sheet">
          <Empty icon={StoreIcon} title="No store to watch yet">
            Rules check a store’s stock, orders and feedback, so connect one first.
            <Button variant="outline" size="sm" onClick={() => route("Stores")}>
              Go to stores
            </Button>
          </Empty>
        </section>
      ) : !result ? (
        <section className="sheet p-5 sm:p-6" aria-busy={waiting}>
          {error ? (
            <div className="grid justify-items-start gap-3">
              <Problem>{error}</Problem>
              <Button variant="outline" size="sm" onClick={again}>
                Try again
              </Button>
            </div>
          ) : (
            <div className="grid gap-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16" />
              ))}
            </div>
          )}
        </section>
      ) : !rules.length ? (
        <Starters onPick={start} />
      ) : (
        <Pair aside>
          <section className={cn("sheet min-w-0 transition-opacity", old && "opacity-70")} aria-label="Rules">
            <div className="p-4 pb-3 sm:px-5">
              <Segments
                label="Show"
                value={view}
                onChange={(v) => {
                  setView(v)
                  setPage(1)
                }}
                options={[
                  { value: "all", label: "All", count: groups.all.length },
                  { value: "on", label: "On", count: groups.on.length },
                  { value: "paused", label: "Paused", count: groups.paused.length },
                ]}
              />
            </div>
            {shown.length ? (
              <ul className="divide-y border-t">
                {shown.slice((now - 1) * size, now * size).map((r) => (
                  <Item key={r.id} rule={r} path={path} />
                ))}
              </ul>
            ) : (
              <Empty icon={Workflow} title={view === "on" ? "No rule is on" : "No rule is paused"}>
                {view === "on" && "Turn one on with its switch and it starts watching."}
              </Empty>
            )}
            <Paging page={now} size={size} total={shown.length} onPage={setPage} />
          </section>
          <Panel title="What they did" bare className="pb-2">
            {result.history.length ? (
              <ul>
                {result.history.map((event) => (
                  <Event key={event.id} event={event} />
                ))}
              </ul>
            ) : (
              <p className="px-5 pb-3 text-sm text-ink-2 sm:px-6">
                Nothing yet. Every task, notification and draft report a rule makes is listed here.
              </p>
            )}
          </Panel>
        </Pair>
      )}
      {available && (
        <p className="mt-3 max-w-[86ch] px-2 text-sm text-ink-2">
          {data.demo
            ? "This demo doesn’t check by itself. Turn a rule on, then press Check now."
            : data.portalOnly
              ? "Automatic checks are off on this server. Rules can be saved, and stay paused."
              : "Rules that are on are checked about every 15 minutes."}{" "}
          A rule acts once, then again only when something new turns up.
        </p>
      )}
    </>
  )
}

function summary(available: boolean, result: RulesView | undefined, client?: string) {
  const place = client ? ` at ${client}` : ""
  if (!available) return "Rules start once a store is connected."
  if (!result) return "Rules watch your stores and act when something happens."
  const { rules } = result
  if (!rules.length)
    return `Nothing is being watched${place} yet. A rule keeps an eye on a store and acts for you.`
  const on = rules.filter((r) => r.enabled)
  if (!on.length)
    return rules.length === 1
      ? `The only rule${place} is paused.`
      : `All ${num(rules.length)} rules${place} are paused.`
  const unsure = on.filter((r) => lastReading(r)?.label === "Can’t tell yet").length
  const watching = `${plural(on.length, "rule")} ${on.length === 1 ? "is" : "are"} keeping watch${place}`
  return unsure
    ? `${watching}, and ${unsure === on.length ? "waiting" : `${num(unsure)} can’t tell yet, waiting`} for data.`
    : watching + "."
}

function NewRule({ onPick }: { onPick: (kind: Kind) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button>
          <Plus /> New rule
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>What should it watch for?</DropdownMenuLabel>
        {kinds.map((kind) => {
          const Icon = ruleIcons[kind]
          return (
            <DropdownMenuItem key={kind} onSelect={() => onPick(kind)}>
              <Icon />
              {ruleKinds[kind].about}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Before there are any rules, the page is a list of ready-made ones. */
function Starters({ onPick }: { onPick: (kind: Kind) => void }) {
  return (
    <Panel
      title="Start from one of these"
      note="Every part of it can be changed, and nothing runs until you turn it on."
      bare
      className="pb-3"
    >
      <div className="grid gap-0.5 px-3 xl:grid-cols-2 xl:gap-x-3">
        {kinds.map((kind) => {
          const Icon = ruleIcons[kind]
          return (
            <button key={kind} type="button" className="matter group py-3!" onClick={() => onPick(kind)}>
              <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-brand-soft text-brand-deep">
                <Icon size={19} strokeWidth={1.8} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{ruleKinds[kind].name}</span>
                <span className="block text-sm text-ink-2">
                  <Sentence words={ruleWords(example(kind), undefined, "you")} />
                </span>
              </span>
              <Plus size={18} className="text-ink-3 transition-colors group-hover:text-ink" />
            </button>
          )
        })}
      </div>
    </Panel>
  )
}

function Sentence({ words, mark }: { words: Word[]; mark?: ReactNode }) {
  return words.map(({ text, chosen, store }, i) =>
    chosen ? (
      <Fragment key={i}>
        {store && mark}
        <strong className="font-medium text-ink">{text}</strong>
      </Fragment>
    ) : (
      text
    ),
  )
}

/** What pressing Check now came to, said once in a message. */
const say = ({ label, tone, detail }: Reading) =>
  (tone === "good" || tone === "brand" ? toast.success : toast.info)(label, { description: detail })

function Item({ rule: r, path }: { rule: Rule; path: string }) {
  const { data, client, show, reload } = useApp()
  const [checking, setChecking] = useState(false)
  // The switch moves at once. The list catches up a moment later, with a new revision of the rule.
  const [flipped, setFlipped] = useState<number | null>(null)
  const on = flipped === r.revision ? !r.enabled : r.enabled
  const store = data.stores.find((s) => s.id === r.store_id)
  const person = data.people.find((p) => p.id === r.member_id)
  const last = lastReading(r)
  const Icon = ruleIcons[r.trigger_kind]
  const send = (op: "toggle" | "check") =>
    api("/api/platform/rules", {
      agencyId: r.agency_id,
      clientId: r.client_id,
      storeId: r.store_id,
      id: r.id,
      revision: r.revision,
      op,
      enabled: !r.enabled,
    })
  async function flip() {
    setFlipped(r.revision)
    try {
      await send("toggle")
      toast.success(r.enabled ? `${r.name} is paused` : `${r.name} is on`)
    } catch (e) {
      setFlipped(null)
      toast.error((e as Error).message)
    }
    void reload()
  }
  async function check() {
    setChecking(true)
    try {
      await send("check")
      const fresh = (await api<RulesView>(path)).rules.find((x) => x.id === r.id)
      const reading = fresh && lastReading(fresh)
      if (reading) say(reading)
    } catch (e) {
      toast.error((e as Error).message)
    }
    await reload()
    setChecking(false)
  }
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-4 gap-y-3 px-4 py-4.5 sm:px-5">
      <span
        className={cn(
          "grid size-10 place-items-center rounded-[12px] transition-colors duration-300",
          on ? "bg-brand-soft text-brand-deep" : "bg-well-2 text-ink-3",
        )}
      >
        <Icon size={19} strokeWidth={1.8} />
      </span>
      <div className="min-w-0">
        <h2 className="font-medium [overflow-wrap:anywhere]">{r.name}</h2>
        <p className="mt-0.5 text-sm text-ink-2">
          <Sentence
            words={ruleWords(r, store?.name, person?.name)}
            mark={
              !client && (
                <span className="mr-1 inline-block translate-y-[3px]">
                  <Logo client={data.clients.find((c) => c.id === r.client_id)} size={16} />
                </span>
              )
            }
          />
        </p>
      </div>
      <Switch
        checked={on}
        disabled={flipped === r.revision || (!r.enabled && data.portalOnly)}
        aria-label={r.name}
        onCheckedChange={() => void flip()}
      />
      <div className="col-start-2 -col-end-1 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-sm text-ink-2">
            {last ? (
              <>
                <Chip tone={last.tone} className="mr-2 align-middle">
                  {last.label}
                </Chip>
                <span className="align-middle [overflow-wrap:anywhere]">
                  {stop(last.detail)}{" "}
                  <span className="whitespace-nowrap text-ink-3">Checked {relative(r.checked_at)}</span>
                </span>
              </>
            ) : on ? (
              "Not checked yet"
            ) : (
              "Paused"
            )}
          </p>
        </div>
        <div className="flex gap-2">
          {r.enabled && on && (
            <Button
              variant="outline"
              size="sm"
              disabled={checking}
              onClick={() => void check()}
              aria-label={`Check now: ${r.name}`}
            >
              {checking ? <LoaderCircle className="animate-spin" /> : <Play />} Check now
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            aria-label={`Edit: ${r.name}`}
            onClick={() => show({ kind: "rule", rule: r, start: r.trigger_kind })}
          >
            Edit
          </Button>
        </div>
      </div>
    </li>
  )
}

const acted = { task: "Created a task", notify: "Notified a teammate", report: "Drafted a report" }
function Event({ event: e }: { event: RuleEvent }) {
  const { data, client, show, read } = useApp()
  const Icon = effectIcons[e.effect]
  const task = data.tasks.find((t) => t.id === e.resource_id)
  const report = data.reports.find((x) => x.id === e.resource_id)
  return (
    <li className="flex items-start gap-3 px-5 py-3 text-sm sm:px-6">
      <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-well-2 text-ink-2">
        <Icon size={16} strokeWidth={1.9} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{acted[e.effect]}</p>
        <p className="mt-0.5 [overflow-wrap:anywhere] text-ink-2">{spokenDates(e.summary)}</p>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-3">
          {!client && <Logo client={data.clients.find((c) => c.id === e.client_id)} size={16} />}
          {relative(e.created_at)}
          {task && <More onClick={() => show({ kind: "view-task", task })}>Open the task</More>}
          {report && <More onClick={() => read(report.id)}>Open the report</More>}
        </p>
      </div>
    </li>
  )
}
