"use client"
import { useEffect, useMemo, useRef } from "react"
import {
  ArrowLeft,
  ChartSpline,
  Download,
  FileDown,
  FilePenLine,
  FileText,
  LoaderCircle,
  Plus,
  Send,
  Undo2,
} from "lucide-react"
import { date, dateRange, plural, stop } from "@/lib/format"
import { download } from "@/lib/save"
import type { Report } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Chip, Empty, Logo, Mark, Panel, useMedia } from "../bits"
import { Prose } from "../prose"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"

/** A small library with a reading room. On a phone the list and the report take turns. */
export function Reports() {
  const { data, staff, show, reading, read, client } = useApp()
  const wide = useMedia("(min-width: 1060px)")
  const reports = useMemo(
    () => [...data.reports].sort((a, b) => Number(a.published) - Number(b.published)),
    [data.reports],
  )
  const open = reports.find((r) => r.id === reading) ?? (wide ? reports[0] : undefined)
  const drafts = reports.filter((r) => !r.published).length
  const viewer = data.role === "viewer"
  if (open && !wide) return <Reader report={open} back={() => read("")} />
  return (
    <>
      <PageHead
        title="Reports"
        detail={
          staff
            ? drafts
              ? `${plural(drafts, "draft")} to review before ${drafts === 1 ? "it reaches" : "they reach"} a client.`
              : reports.length
                ? `${plural(reports.length, "published report")}.`
                : "Nothing is shared with a client until you publish it."
            : viewer
              ? stop(`Published by ${data.agency.name} for ${client?.name ?? "your business"}`)
              : stop(`Written by ${data.agency.name} for ${client?.name ?? "you"}`)
        }
      >
        {data.role === "admin" && data.clients.length > 0 && (
          <Button variant="outline" onClick={() => show({ kind: "report-pdf" })}>
            <FileDown /> {data.demo ? "Report PDFs" : "PDFs and delivery"}
          </Button>
        )}
        {staff && reports.length > 0 && (
          <Button onClick={() => show({ kind: "report" })}>
            <Plus /> New report
          </Button>
        )}
      </PageHead>
      {reports.length ? (
        <div className="grid items-start gap-5 min-[1060px]:grid-cols-[320px_minmax(0,1fr)]">
          <nav aria-label="Reports" className="sheet p-2.5">
            {reports.map((r) => (
              <button
                key={r.id}
                type="button"
                className="matter items-start! py-3!"
                aria-current={wide && open?.id === r.id ? "true" : undefined}
                onClick={() => read(r.id)}
              >
                {staff && !client ? (
                  <Logo client={data.clients.find((c) => c.id === r.client_id)} size={32} />
                ) : (
                  <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-well-2 text-ink-2">
                    <FileText size={16} />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.title}</span>
                  <span className="block text-xs text-ink-2">{dateRange(r.period_start, r.period_end)}</span>
                </span>
                {!r.published && <Chip tone="warn">Draft</Chip>}
              </button>
            ))}
          </nav>
          {open && <Reader key={open.id} report={open} />}
        </div>
      ) : (
        <Panel>
          <Empty icon={FileText} title="No reports yet">
            {staff
              ? "Write one from scratch, or start from the client’s own figures and edit it."
              : `Reports from ${data.agency.name} appear here once they’re published.`}
            {staff && data.clients.length > 0 && (
              <Button onClick={() => show({ kind: "report" })}>Write a report</Button>
            )}
          </Empty>
        </Panel>
      )}
    </>
  )
}

function Reader({ report: r, back }: { report: Report; back?: () => void }) {
  const { data, staff, show, mutate, busy, route } = useApp()
  const top = useRef<HTMLElement>(null)
  const owner = data.clients.find((c) => c.id === r.client_id)
  // On a phone the report is the whole page. Beside the list it sits under the page's own heading.
  const Title = back ? "h1" : "h2"
  useEffect(() => {
    if (back) window.scrollTo(0, 0)
  }, [back, r.id])
  return (
    <article ref={top} className="paper" aria-label={r.title}>
      {back && (
        <Button variant="ghost" size="sm" className="mb-5 -ml-2" onClick={back}>
          <ArrowLeft /> All reports
        </Button>
      )}
      <header className="flex items-start gap-4">
        <span className="flex min-w-0 flex-1 items-center gap-2.5 font-semibold">
          <Mark url={data.agency.logo_url} name={data.agency.name} size={24} />
          <span className="truncate">{data.agency.name}</span>
        </span>
        {staff && (r.published ? <Chip tone="good">Published</Chip> : <Chip tone="warn">Draft</Chip>)}
      </header>
      <Title
        className={cn(
          "mt-8 max-w-[24ch] font-semibold tracking-[-0.03em]",
          back ? "text-3xl" : "text-3xl sm:text-4xl",
        )}
      >
        {r.title}
      </Title>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-2">
        <span className="flex items-center gap-2">
          <Logo client={owner} size={20} /> {owner?.name}
        </span>
        <span>{dateRange(r.period_start, r.period_end, true)}</span>
      </p>
      <Prose text={r.body} className="mt-8" />
      <footer className="mt-10 flex flex-wrap items-center gap-2 border-t pt-5">
        {staff && (
          <Button
            disabled={busy}
            variant={r.published ? "outline" : "default"}
            onClick={() =>
              mutate(
                "publish",
                { id: r.id, clientId: r.client_id, published: !r.published },
                r.published ? "Moved back to drafts" : `Published to ${owner?.name}`,
              )
            }
          >
            {busy ? <LoaderCircle className="animate-spin" /> : r.published ? <Undo2 /> : <Send />}
            {r.published ? "Unpublish" : "Publish to client"}
          </Button>
        )}
        {staff && !r.published && (
          <Button variant="outline" onClick={() => show({ kind: "report", report: r })}>
            <FilePenLine /> Edit
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() =>
            download(
              [r.title, data.agency.name, dateRange(r.period_start, r.period_end, true), "", r.body].join(
                "\n",
              ),
              `report-${r.period_end}.txt`,
            )
          }
        >
          <Download /> Download
        </Button>
        {data.role !== "viewer" && (
          <Button
            variant="ghost"
            onClick={() =>
              route("Overview", {
                clientId: r.client_id,
                storeId: "",
                start: r.period_start,
                end: r.period_end,
              })
            }
          >
            <ChartSpline /> See the figures
          </Button>
        )}
        <span className="ml-auto text-xs text-ink-3">Written {date(r.created_at, true)}</span>
      </footer>
    </article>
  )
}
