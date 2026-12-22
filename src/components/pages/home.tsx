"use client"
import { FileText, Link2, Unplug } from "lucide-react"
import { date, dateRange, due, gbp } from "@/lib/format"
import { knownUntil } from "@/lib/insight"
import { today } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Chip, More, Panel, TravellingLogo } from "../bits"
import { Performance } from "../charts/performance"
import { SalesSplit } from "../charts/split"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { ExportButton, NoteCard, Queue, StoreLine, TopProducts } from "./parts"
import { useFinding } from "./overview"
import { taskStates } from "./tasks"

function greeting(name: string) {
  const hour = new Date().getHours()
  return `${hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}, ${name.split(" ")[0]}. `
}

/** The client's front page: how the shop is doing, what needs them, and what their agency is up to. */
export function Home() {
  const { data, client, days, scope, partial, preview, matters, route, read, show, resume } = useApp()
  const finding = useFinding(true)
  const d = data.dashboard!
  const stores = data.stores.filter((s) => s.client_id === client?.id)
  const expired = stores.filter((s) => s.status === "reconnect")
  const reports = data.reports.slice(0, 2)
  const note = data.notes[0]
  const tasks = data.tasks.filter((t) => t.status !== "done")
  const several = data.clients.length > 1
  const leading = several && client ? <TravellingLogo client={client} size={52} /> : undefined
  const hello = preview ? "" : greeting(data.user.name)
  const work = tasks.length > 0 && (
    <Panel
      title="Being worked on"
      actions={<More onClick={() => route("Tasks")}>All tasks</More>}
      className="order-6 pb-3!"
    >
      <ul className="divide-y">
        {tasks.slice(0, 3).map((t) => (
          <li key={t.id} className="flex items-center gap-3 py-2.5 first:pt-0">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{t.title}</span>
              {t.due_date && <span className="block text-xs text-ink-2">{due(t.due_date, today())}</span>}
            </span>
            <Chip tone={t.status === "in_progress" ? "brand" : "plain"}>{taskStates[t.status]}</Chip>
          </li>
        ))}
      </ul>
    </Panel>
  )
  const agency = (
    <Panel
      title={`From ${data.agency.name}`}
      actions={<More onClick={() => route("Updates")}>All updates</More>}
      className="order-5"
    >
      {note && <NoteCard note={note} clamp />}
      {!note && !reports.length && (
        <p className="text-ink-2">Updates and reports from your account manager appear here.</p>
      )}
      {reports.length > 0 && (
        <div className={note ? "mt-4 border-t pt-3" : ""}>
          {reports.map((r) => (
            <button
              key={r.id}
              type="button"
              className="matter -mx-2 w-[calc(100%+16px)]!"
              onClick={() => read(r.id)}
            >
              <span className="grid size-8 place-items-center rounded-[10px] bg-well-2 text-ink-2">
                <FileText size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.title}</span>
                <span className="block text-xs text-ink-2">{dateRange(r.period_start, r.period_end)}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </Panel>
  )
  // Without a store the figures are unknown, and an empty chart would show them as zero.
  if (!stores.length)
    return (
      <>
        <PageHead
          leading={leading}
          title={data.portalOnly ? "Your portal is ready" : finding.title}
          detail={
            hello +
            (data.portalOnly
              ? "Reports, tasks and updates are here now. Sales appear once eBay connections open."
              : finding.detail)
          }
        >
          {!data.portalOnly && (
            <Button size="lg" onClick={() => (preview ? show({ kind: "connect" }) : resume())}>
              <Link2 /> Connect eBay
            </Button>
          )}
        </PageHead>
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          {!data.portalOnly && (
            <Panel title="What happens next">
              <ol className="grid gap-3.5">
                {[
                  "You approve access on eBay’s own page. It takes about a minute.",
                  "The last 89 days of orders import first, and this page fills in as they arrive.",
                  "New orders then come in every five minutes, and fees every hour.",
                  `Net profit appears once ${data.agency.name} has added what your products cost.`,
                ].map((text, i) => (
                  <li key={text} className="flex gap-3">
                    <span
                      aria-hidden
                      className="tabular grid size-6.5 shrink-0 place-items-center rounded-full bg-well-2 text-sm font-medium"
                    >
                      {i + 1}
                    </span>
                    <span className="pt-0.5 text-pretty text-ink-2">{text}</span>
                  </li>
                ))}
              </ol>
            </Panel>
          )}
          <div className={cn(data.portalOnly ? "contents" : "grid gap-5")}>
            {matters.length > 0 && <Queue title="Needs you" loose />}
            {agency}
            {work}
          </div>
        </div>
      </>
    )
  return (
    <>
      {expired.map((s) => (
        <section key={s.id} role="alert" className="sheet mb-6 flex flex-wrap items-center gap-4 p-4 sm:pr-5">
          <span className="grid size-11 place-items-center rounded-[14px] bg-bad-soft text-bad">
            <Unplug size={21} />
          </span>
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="text-lg font-semibold">eBay access has expired</h2>
            <p className="text-sm text-ink-2">
              {s.last_synced_at ? `${s.name} has had no new orders since ${date(s.last_synced_at)}. ` : ""}
              Approve access again on eBay to resume. Your history stays in place.
            </p>
          </div>
          <Button
            onClick={() =>
              data.portalOnly || preview ? route("Stores") : show({ kind: "connect", store: s })
            }
          >
            Reconnect eBay
          </Button>
        </section>
      ))}
      <PageHead leading={leading} title={finding.title} detail={hello + finding.detail}>
        <ExportButton />
      </PageHead>
      <Performance
        d={d}
        clients={data.clients}
        days={days}
        end={scope.end}
        until={knownUntil(stores)}
        partial={partial}
        large
      />
      {/* Two columns that each keep their own rhythm. On a phone they become one, with what needs doing first. */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div className="contents lg:grid lg:content-start lg:gap-5">
          <Panel
            title="Where the money went"
            note={`Share of ${gbp(d.totals.sales, 0)} in sales`}
            className="order-2"
          >
            <SalesSplit totals={d.totals} stores={d.perStore} owner />
          </Panel>
          <TopProducts className="order-3" />
          {work}
        </div>
        <div className="contents lg:grid lg:content-start lg:gap-5">
          <Queue title="Needs you" className="order-1" loose />
          {stores.length > 0 && (
            <Panel title={stores.length > 1 ? "Your eBay stores" : "Your eBay store"} className="order-4">
              <div className="grid gap-3">
                {stores.map((s) => (
                  <StoreLine key={s.id} store={s} onOpen={() => route("Stores")} />
                ))}
              </div>
            </Panel>
          )}
          {agency}
        </div>
      </div>
    </>
  )
}
