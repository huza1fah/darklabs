"use client"
import { useRef, useState } from "react"
import { LoaderCircle, WandSparkles } from "lucide-react"
import { toast } from "sonner"
import { api, query } from "@/lib/client"
import { dateRange } from "@/lib/format"
import type { Report } from "@/lib/models"
import { useApp } from "../app"
import { Field, Mark } from "../bits"
import { Segments } from "../glass/liquid"
import { Prose } from "../prose"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { Input, NativeSelect, Textarea } from "../ui/input"

/** Write on the left, read what the client will read on the right. */
export function ReportEditor({
  open,
  report,
  text,
  clientId,
}: {
  open: boolean
  report?: Report
  text?: string
  clientId?: string
}) {
  const { data, scope, show, mutate, busy } = useApp()
  const intro = data.agency.branding.reportTemplate || ""
  const [target, setTarget] = useState(
    report?.client_id || clientId || scope.clientId || data.clients[0]?.id || "",
  )
  const [title, setTitle] = useState(report?.title ?? "Performance review")
  const [start, setStart] = useState(report?.period_start ?? scope.start)
  const [end, setEnd] = useState(report?.period_end ?? scope.end)
  const [body, setBody] = useState(report?.body ?? text ?? intro)
  const [side, setSide] = useState<"write" | "read">("write")
  const [drafting, setDrafting] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const first = useRef(body)
  const close = () => show(null)
  // Work in progress is worth one question before it disappears. Escape on the question goes back to writing.
  const leave = () => (body === first.current ? close() : setLeaving(!leaving))
  const owner = data.clients.find((c) => c.id === target)
  async function draft() {
    setDrafting(true)
    try {
      const { text } = await api<{ text: string }>(
        "/api/platform/assistant?" +
          query({ agencyId: scope.agencyId, clientId: target, tool: "draft", start, end }),
      )
      setBody(text)
      area.current?.focus()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDrafting(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && leave()}>
      <DialogContent className="dialog-wide" onDismiss={leave} onInteractOutside={(e) => e.preventDefault()}>
        <DialogTitle>{report ? "Edit draft" : "New report"}</DialogTitle>
        <DialogDescription>Drafts stay with your team until you publish them.</DialogDescription>
        <Segments
          label="View"
          value={side}
          onChange={setSide}
          className="mt-4 flex! *:flex-1 md:hidden!"
          options={[
            { value: "write", label: "Write" },
            { value: "read", label: "Preview" },
          ]}
        />
        <form
          className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            void mutate(
              "report",
              { id: report?.id, clientId: target, title, start, end, body },
              "Draft saved",
            )
          }}
        >
          <div className={"grid content-start gap-4 " + (side === "read" ? "max-md:hidden" : "")}>
            <Field label="Client">
              <NativeSelect
                required
                disabled={!!report}
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value)
                  // Figures about one client must never travel into another client's report.
                  if (text || body !== first.current) setBody(intro)
                }}
              >
                {data.clients.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Title">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From">
                <Input
                  type="date"
                  required
                  value={start}
                  max={end}
                  onChange={(e) => setStart(e.target.value)}
                />
              </Field>
              <Field label="To">
                <Input
                  type="date"
                  required
                  value={end}
                  min={start}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </Field>
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="report-body" className="text-sm font-medium">
                  Report
                </label>
                {data.agency.branding.assistant !== false && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={drafting || !target}
                    onClick={draft}
                  >
                    {drafting ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}
                    Draft from the client’s figures
                  </Button>
                )}
              </div>
              <Textarea
                id="report-body"
                ref={area}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                maxLength={12000}
                className="scroll-quiet h-72 field-sizing-fixed!"
              />
              <p className="text-xs text-ink-3">Leave a blank line between paragraphs</p>
            </div>
          </div>
          <div className={"min-w-0 " + (side === "write" ? "max-md:hidden" : "")}>
            <div
              role="region"
              aria-label="Preview"
              tabIndex={0}
              className="paper scroll-quiet h-full max-h-128 overflow-y-auto p-7!"
            >
              <p className="flex items-center gap-2 text-sm font-semibold">
                <Mark url={data.agency.logo_url} name={data.agency.name} size={20} />
                {data.agency.name}
              </p>
              <h3 className="mt-6 text-2xl font-semibold tracking-[-0.025em]">{title || "Untitled"}</h3>
              <p className="mt-1.5 text-sm text-ink-2">
                {owner?.name}
                {start && end && start <= end ? `, ${dateRange(start, end, true)}` : ""}
              </p>
              {body.trim() ? (
                <Prose text={body} className="mt-5 text-[14.5px]!" />
              ) : (
                <p className="mt-5 text-ink-3">What you write appears here as the client will read it.</p>
              )}
            </div>
          </div>
          {leaving ? (
            // The key makes this a new element, so the safe choice takes the focus and scrolls into view.
            <div
              key="leaving"
              role="alert"
              className="flex animate-in flex-wrap items-center justify-end gap-2 duration-200 fade-in-0 md:col-span-2"
            >
              <p className="mr-auto font-medium max-sm:w-full">This draft isn’t saved.</p>
              <Button
                type="button"
                variant="outline"
                className="max-sm:flex-1"
                autoFocus
                onClick={() => setLeaving(false)}
              >
                Keep writing
              </Button>
              <Button type="button" variant="destructive" className="max-sm:flex-1" onClick={close}>
                Discard draft
              </Button>
            </div>
          ) : (
            <div className="flex justify-end gap-2 max-sm:*:flex-1 md:col-span-2">
              <Button type="button" variant="outline" onClick={leave}>
                Cancel
              </Button>
              <Button disabled={busy || drafting}>
                {busy && <LoaderCircle className="animate-spin" />}
                Save draft
              </Button>
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}
