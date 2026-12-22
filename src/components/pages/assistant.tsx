"use client"
import { useCallback, useEffect, useRef, useState } from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import {
  ChartSpline,
  Copy,
  FilePenLine,
  ListTodo,
  ListTree,
  LoaderCircle,
  Sparkles,
  type LucideIcon,
} from "lucide-react"
import { toast } from "sonner"
import type { AssistantTool, Dashboard } from "@/reporting/types"
import { api, query } from "@/lib/client"
import { dateRange, gbp, plural } from "@/lib/format"
import { movement } from "@/lib/insight"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Empty, Logo, Panel, Problem, Skeleton } from "../bits"
import { Glass } from "../glass/lens"
import { Prose } from "../prose"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"

export const tools: Record<AssistantTool, { ask: string; short: string; icon: LucideIcon; sales: boolean }> =
  {
    performance: { ask: "How are we doing?", short: "Performance", icon: ChartSpline, sales: true },
    changes: { ask: "Why did sales change?", short: "Sales changes", icon: ListTree, sales: true },
    tasks: { ask: "What’s still to do?", short: "Open tasks", icon: ListTodo, sales: false },
    draft: { ask: "Draft a report", short: "Report draft", icon: FilePenLine, sales: true },
  }
type Turn = {
  id: number
  tool: AssistantTool
  about: string
  when: string
  text?: string
  error?: string
  /** Figures as they stood when the question was asked. */
  evidence?: Dashboard
  clientId?: string
}

/**
 * Four fixed, read-only questions. The scope is always on screen, because an answer means nothing without
 * knowing whose figures it is about.
 */
export function Assistant() {
  const { scope, staff, show, client, data, asked, route } = useApp()
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const handled = useRef(0)
  const still = useReducedMotion()
  const hasStores = !!data.dashboard?.perStore.length
  const about = client?.name || `All ${plural(data.clients.length, "client")}`
  const when = dateRange(scope.start, scope.end)
  const place = query(scope)
  const run = useCallback(
    async (tool: AssistantTool) => {
      const id = Date.now()
      setBusy(true)
      setTurns((t) => [
        ...t,
        {
          id,
          tool,
          about,
          when,
          clientId: client?.id,
          evidence: tool === "changes" ? (data.dashboard ?? undefined) : undefined,
        },
      ])
      const settle = (patch: Partial<Turn>) =>
        setTurns((t) => t.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)))
      try {
        settle({
          text: (await api<{ text: string }>("/api/platform/assistant?" + place + "&tool=" + tool)).text,
        })
      } catch (e) {
        settle({ error: (e as Error).message })
      } finally {
        setBusy(false)
      }
    },
    [place, about, when, client?.id, data.dashboard],
  )
  // A question can arrive from the search palette or another page.
  useEffect(() => {
    if (asked && asked.at !== handled.current) {
      handled.current = asked.at
      void run(asked.tool)
    }
  }, [asked, run])
  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "end" })
  }, [turns, still])
  if (!data.clients.length)
    return (
      <>
        <PageHead title="Assistant" detail="It answers from your clients’ own figures." />
        <Panel>
          <Empty icon={Sparkles} title="Nothing to ask about yet">
            {data.role === "admin"
              ? "Add a client to start using the assistant."
              : "An agency admin can give you access to a client."}
          </Empty>
        </Panel>
      </>
    )
  const choices = (Object.keys(tools) as AssistantTool[]).filter((t) => hasStores || !tools[t].sales)
  return (
    <div className="assistant">
      <PageHead
        title="Assistant"
        detail={
          hasStores
            ? "Reads the figures you can already see and explains them. It can’t change, publish or send anything."
            : "It can list open tasks now. Sales questions need a connected store."
        }
      />
      <div className="grid content-start gap-8 pb-36" aria-live="polite">
        <AnimatePresence initial={false}>
          {turns.map((turn) => {
            const ready = turn.text !== undefined
            return (
              <motion.section
                key={turn.id}
                initial={{ opacity: 0, y: 26 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: "spring", stiffness: 360, damping: 36 }}
                className="grid gap-3"
              >
                <p className="question">
                  {tools[turn.tool].ask}
                  <small>
                    {turn.about}, {turn.when}
                  </small>
                </p>
                <div className="sheet max-w-180 p-5 sm:p-6">
                  {turn.error ? (
                    <Problem>{turn.error}</Problem>
                  ) : !ready ? (
                    <div className="grid gap-3" role="status">
                      <span className="sr-only">Reading the figures</span>
                      {[92, 78, 60].map((w) => (
                        <Skeleton key={w} className="h-4" style={{ width: w + "%" }} />
                      ))}
                    </div>
                  ) : (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.35 }}
                    >
                      {turn.evidence && <Movement d={turn.evidence} />}
                      <Prose text={turn.text!} className="text-[15px]!" />
                      <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
                        {turn.tool === "draft" && staff && turn.clientId && (
                          <Button
                            size="sm"
                            onClick={() => show({ kind: "report", text: turn.text, clientId: turn.clientId })}
                          >
                            <FilePenLine /> Edit as a report
                          </Button>
                        )}
                        {turn.tool === "tasks" && (
                          <Button size="sm" variant="outline" onClick={() => route("Tasks")}>
                            <ListTodo /> Open tasks
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            navigator.clipboard
                              .writeText(turn.text!)
                              .then(() => toast.success("Copied"))
                              .catch(() =>
                                toast.error("Your browser blocked copying. Select the text instead."),
                              )
                          }
                        >
                          <Copy /> Copy
                        </Button>
                      </div>
                      {turn.tool === "draft" && staff && !turn.clientId && (
                        <p className="mt-3 text-sm text-ink-3">
                          Choose one client to turn a draft into a report.
                        </p>
                      )}
                    </motion.div>
                  )}
                </div>
              </motion.section>
            )
          })}
        </AnimatePresence>
        {!turns.length && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {choices.map((t) => {
              const { ask, icon: Icon } = tools[t]
              return (
                <button
                  key={t}
                  type="button"
                  className="sheet prompt pressable"
                  disabled={busy}
                  onClick={() => run(t)}
                >
                  <Icon size={21} className="text-brand" />
                  <span>
                    <b>{ask}</b>
                    <small>
                      {
                        {
                          performance: "Sales, orders, fees and profit in a few sentences",
                          changes: "Splits the change between order volume and basket size",
                          tasks: "Everything open, soonest deadline first",
                          draft: "A first version for you to edit",
                        }[t]
                      }
                    </small>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {/* Leaves room for the question bar, which floats over the end of the page. */}
        <div ref={end} className="scroll-mb-40 lg:scroll-mb-24" />
      </div>
      <AnimatePresence>
        {turns.length > 0 && (
          <motion.div
            key="composer"
            className="composer-dock"
            initial={{ y: 110 }}
            animate={{ y: 0 }}
            exit={{ y: 110 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
          >
            <Glass className="composer" bezel={16} depth={38} frost={12}>
              <span className="flex min-w-0 shrink-0 items-center gap-2 pr-2 pl-2 text-sm">
                {client ? <Logo client={client} size={22} /> : <Sparkles size={17} className="text-brand" />}
                <span className="truncate font-medium max-md:hidden">{about}</span>
                <span className="text-ink-3 max-lg:hidden">{when}</span>
              </span>
              <span className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
                {choices.map((t) => (
                  <Button key={t} size="sm" variant="outline" disabled={busy} onClick={() => run(t)}>
                    {tools[t].short}
                  </Button>
                ))}
              </span>
              {busy && <LoaderCircle size={17} className="mr-2 shrink-0 animate-spin text-ink-3" />}
            </Glass>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** The arithmetic behind "why did sales change": what volume did, and what basket size did. */
function Movement({ d }: { d: Dashboard }) {
  const { data } = useApp()
  const parts = movement(d)
  if (!parts) return null
  const rows = [
    { label: parts.orders >= 0 ? "More orders" : "Fewer orders", amount: parts.volume },
    { label: parts.basket >= 0 ? "Bigger baskets" : "Smaller baskets", amount: parts.basket },
    ...(d.perClient.length > 1
      ? d.perClient
          .map((c) => ({
            label: data.clients.find((x) => x.id === c.id)?.name ?? c.name,
            amount: c.sales - c.previous.sales,
            client: true,
          }))
          .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
          .slice(0, 4)
      : []),
  ]
  const most = Math.max(1, ...rows.map((r) => Math.abs(r.amount)))
  return (
    <figure className="mb-6">
      <figcaption className="sr-only">What moved sales against the previous period</figcaption>
      <dl className="grid gap-2">
        {rows.map((r, i) => (
          <div
            key={r.label}
            className={cn(
              "grid grid-cols-[132px_minmax(0,1fr)_84px] items-center gap-3 text-sm max-sm:grid-cols-[104px_minmax(0,1fr)_76px]",
              i === 2 && "mt-1 border-t pt-3",
            )}
          >
            <dt className="truncate text-ink-2">{r.label}</dt>
            <dd className="relative h-5">
              <i className="absolute inset-y-0 left-1/2 w-px bg-line-2" />
              <i
                className={cn(
                  "absolute inset-y-0.5 rounded-[4px]",
                  r.amount >= 0
                    ? "bg-(--brand-mark)"
                    : "bg-[color-mix(in_oklab,var(--ink)_45%,var(--paper))]",
                )}
                style={{
                  width: (Math.abs(r.amount) / most) * 50 + "%",
                  [r.amount >= 0 ? "left" : "right"]: "50%",
                }}
              />
            </dd>
            <dd className="text-right font-medium tabular">
              {r.amount > 0 ? "+" : r.amount < 0 ? "−" : ""}
              {gbp(Math.abs(r.amount), 0)}
            </dd>
          </div>
        ))}
      </dl>
    </figure>
  )
}
