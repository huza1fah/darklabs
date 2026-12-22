"use client"
import { useEffect, useState, type FormEvent } from "react"
import { Download, LoaderCircle, Mail, MailX } from "lucide-react"
import { toast } from "sonner"
import { api, query } from "@/lib/client"
import { dateRange } from "@/lib/format"
import { roles, type Role } from "@/lib/models"
import { savePdf } from "@/lib/save"
import { useApp } from "../app"
import { Chip, Field, Problem, Skeleton } from "../bits"
import { Segments } from "../glass/liquid"
import { Button } from "../ui/button"
import { NativeSelect } from "../ui/input"
import { useRead } from "../use-read"
import { Box } from "./frame"

type Frequency = "off" | "weekly" | "monthly"
type Delivery = {
  id: string
  membership_id: string
  status: string
  reason: string | null
  period_start: string
  period_end: string
  retry_at: string | null
}
type Schedule = {
  available: boolean
  frequency: Frequency
  members: { id: string; email: string; role: Role; name: string }[]
  recipients: string[]
  nextRun: string | null
  history: Delivery[]
}
const path = "/api/platform/report-schedule"
/** Sending happens on the server's clock, so the time zone is part of the answer. */
const when = (moment: string) =>
  new Date(moment).toLocaleString("en-GB", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }) + " UTC"
const rhythm: Record<Frequency, string> = {
  off: "Nothing is sent automatically.",
  weekly: "Every Monday at 08:00 UTC, covering the Monday to Sunday before.",
  monthly: "On the 1st of each month at 08:00 UTC, covering the month before.",
}
const states: Record<string, [string, "good" | "warn" | "bad" | "plain" | "brand"]> = {
  queued: ["Waiting to go", "plain"],
  sending: ["Sending", "brand"],
  sent: ["Sent", "good"],
  retry: ["Trying again", "warn"],
  failed: ["Not delivered", "bad"],
  unknown: ["Not confirmed", "warn"],
  cancelled: ["Cancelled", "plain"],
}

/** One client's finished week or month as a PDF: downloaded by hand, or emailed to the people they choose. */
export function ReportPdf({ open, clientId: given }: { open: boolean; clientId?: string }) {
  const { data, scope } = useApp()
  const [clientId, setClient] = useState(
    given || scope.clientId || (data.clients.length === 1 ? data.clients[0].id : ""),
  )
  const [span, setSpan] = useState<"weekly" | "monthly">("weekly")
  const [making, setMaking] = useState(false)
  const [error, setError] = useState("")
  async function save() {
    setMaking(true)
    setError("")
    try {
      await savePdf(
        "/api/platform/report-preview?" + query({ agencyId: scope.agencyId, clientId, frequency: span }),
        "performance.pdf",
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setMaking(false)
    }
  }
  return (
    <Box
      open={open}
      title="Report PDFs"
      detail="A finished week or month in figures: sales, refunds, profit, tasks the client can see and what comes next. Drafts and private notes are never in it."
    >
      <div className="grid gap-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Client">
            <NativeSelect
              value={clientId}
              disabled={making}
              onChange={(e) => {
                setClient(e.target.value)
                setError("")
              }}
            >
              <option value="">Choose a client</option>
              {data.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid content-start gap-1.5 text-sm font-medium">
            Period
            <Segments
              label="Period"
              value={span}
              onChange={setSpan}
              className="flex! h-10 *:h-8.5! *:flex-1"
              options={[
                { value: "weekly", label: "Last week" },
                { value: "monthly", label: "Last month" },
              ]}
            />
          </div>
        </div>
        {error && <Problem>{error}</Problem>}
        <Button className="justify-self-start" disabled={!clientId || making} onClick={() => void save()}>
          {making ? <LoaderCircle className="animate-spin" /> : <Download />} Download PDF
        </Button>
        <section className="grid gap-4 border-t pt-5">
          <h3 className="font-semibold">Send it automatically</h3>
          {data.demo ? (
            <p className="text-sm text-ink-2">
              Off in the demo, so nothing is ever emailed from here. On your own installation you choose who
              gets it, weekly or monthly.
            </p>
          ) : clientId ? (
            <Automatic key={clientId} clientId={clientId} />
          ) : (
            <p className="text-sm text-ink-2">Choose a client to see who gets their reports.</p>
          )}
        </section>
      </div>
    </Box>
  )
}

function Automatic({ clientId }: { clientId: string }) {
  const { data, scope, show } = useApp()
  const target = { agencyId: scope.agencyId, clientId }
  const { result, error, again } = useRead<Schedule>(path + "?" + query(target))
  const [saved, setSaved] = useState<Schedule>()
  const [frequency, setFrequency] = useState<Frequency>("off")
  const [people, setPeople] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState("")
  const take = (next: Schedule) => {
    setSaved(next)
    setFrequency(next.frequency)
    setPeople(next.recipients)
  }
  useEffect(() => {
    if (result) take(result)
  }, [result])
  if (!saved)
    return error ? (
      <div className="grid justify-items-start gap-3">
        <Problem>{error}</Problem>
        <Button variant="outline" size="sm" onClick={again}>
          Try again
        </Button>
      </div>
    ) : (
      <div className="grid gap-3" role="status" aria-label="Loading delivery settings">
        <Skeleton className="h-10" />
        <Skeleton className="h-14" />
      </div>
    )
  const on = frequency !== "off"
  const same =
    frequency === saved.frequency &&
    (!on ||
      (people.length === saved.recipients.length && people.every((id) => saved.recipients.includes(id))))
  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem("")
    try {
      const next = await api<Schedule>(path, { ...target, frequency, recipients: on ? people : [] })
      take(next)
      toast.success(next.frequency === "off" ? "Automatic reports are off" : "Automatic reports are on")
    } catch (e) {
      setProblem((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="grid gap-4" onSubmit={save} aria-busy={busy}>
      {!saved.available && (
        <div className="flex flex-wrap items-center gap-3 rounded-[16px] bg-warn-soft px-3.5 py-3 text-sm text-warn">
          <MailX size={17} className="shrink-0" />
          <p className="min-w-0 flex-1 basis-52">
            Emails can’t go out yet. They need an email sender and the reporting worker running on the server.
          </p>
          {data.mailSetup && !data.mailEnabled && (
            <Button type="button" variant="outline" size="sm" onClick={() => show({ kind: "mail-setup" })}>
              Set up email
            </Button>
          )}
        </div>
      )}
      <div className="grid gap-2">
        <Segments
          label="How often"
          value={frequency}
          onChange={setFrequency}
          className={saved.available ? "flex! *:flex-1" : "pointer-events-none flex! opacity-55 *:flex-1"}
          options={[
            { value: "off", label: "Off" },
            { value: "weekly", label: "Weekly" },
            { value: "monthly", label: "Monthly" },
          ]}
        />
        <p className="text-sm text-ink-2">{rhythm[frequency]}</p>
      </div>
      {on && (
        <fieldset disabled={busy || !saved.available} className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Who gets their own copy</legend>
          {saved.members.map((m) => (
            <label key={m.id} className="tile cursor-pointer py-2.5">
              <input
                type="checkbox"
                className="size-4.5 shrink-0"
                checked={people.includes(m.id)}
                disabled={people.length >= 25 && !people.includes(m.id)}
                onChange={(e) =>
                  setPeople(e.target.checked ? [...people, m.id] : people.filter((id) => id !== m.id))
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{m.name}</span>
                <span className="block truncate text-xs font-normal text-ink-2">{m.email}</span>
              </span>
              <span className="text-xs font-normal text-ink-3">{roles[m.role]}</span>
            </label>
          ))}
          <p className="text-xs text-ink-3">
            {saved.members.length ? "" : "Nobody can be chosen yet. "}
            Owners and viewers appear here once they’ve confirmed their email address, which they do under
            Your account.
          </p>
        </fieldset>
      )}
      {problem && <Problem>{problem}</Problem>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button disabled={busy || same || (on && (!saved.available || !people.length))}>
          {busy ? <LoaderCircle className="animate-spin" /> : <Mail />}
          {on || saved.frequency === "off" ? "Save delivery" : "Turn off delivery"}
        </Button>
        {saved.nextRun && same && (
          <p className="min-w-0 flex-1 text-sm text-ink-2">Next one: {when(saved.nextRun)}.</p>
        )}
      </div>
      {saved.history.length > 0 && (
        <section className="mt-1">
          <h4 className="text-sm font-medium">Recent deliveries</h4>
          <ul className="mt-1 divide-y">
            {saved.history.map((d) => {
              const [label, tone] = states[d.status] ?? [d.status, "plain"]
              return (
                <li
                  key={d.id}
                  className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 py-2.5 text-sm"
                >
                  <span className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">
                    {saved.members.find((m) => m.id === d.membership_id)?.email ??
                      "Somebody who has since left"}
                    <span className="block text-xs text-ink-2">
                      {dateRange(d.period_start, d.period_end)}
                      {d.retry_at && `, next try ${when(d.retry_at)}`}
                    </span>
                    {d.reason && <span className="block text-xs text-ink-2">{d.reason}</span>}
                  </span>
                  <Chip tone={tone}>{label}</Chip>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </form>
  )
}
