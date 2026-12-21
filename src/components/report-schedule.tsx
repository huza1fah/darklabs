"use client"

import { useEffect, useState, type FormEvent } from "react"
import { CalendarClock, ChevronDown, Download, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { api, Field, query, useApp } from "./shared"
import { Button } from "./ui/button"
import { Badge } from "./ui/badge"

type Frequency = "off" | "weekly" | "monthly"
type Schedule = {
  available: boolean
  frequency: Frequency
  members: { id: string; email: string; role: string; name: string }[]
  recipients: string[]
  nextRun: string | null
  history: {
    id: string
    membership_id: string
    status: string
    reason: string | null
    period_start: string
    period_end: string
    retry_at: string | null
  }[]
}
const endpoint = "/api/platform/report-schedule"
const when = (date: string) =>
  new Date(date).toLocaleString("en-GB", {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  }) + " UTC"

function Editor({ agencyId, clientId }: { agencyId: string; clientId: string }) {
  const [schedule, setSchedule] = useState<Schedule>()
  const [frequency, choose] = useState<Frequency>("off")
  const [recipients, select] = useState<string[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [version, refresh] = useState(0)
  function apply(next: Schedule) {
    setSchedule(next)
    select(next.recipients)
    choose(next.frequency)
  }
  useEffect(() => {
    let active = true
    api<Schedule>(endpoint + "?" + query({ agencyId, clientId }))
      .then((next) => {
        if (active) apply(next)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [agencyId, clientId, version])
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError("")
    setBusy(true)
    try {
      const next = await api<Schedule>(endpoint, {
        agencyId,
        clientId,
        frequency,
        recipients: frequency === "off" ? [] : recipients,
      })
      apply(next)
      toast.success(next.frequency === "off" ? "Report emails turned off" : "Report schedule saved")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!schedule)
    return error ? (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setError("")
            refresh((v) => v + 1)
          }}
        >
          Retry
        </Button>
      </div>
    ) : (
      <p role="status" className="flex items-center gap-2 muted">
        <LoaderCircle className="size-4 animate-spin" />
        Loading schedule…
      </p>
    )
  const enabled = frequency !== "off"
  const changed =
    frequency !== schedule.frequency ||
    (enabled &&
      (recipients.length !== schedule.recipients.length ||
        recipients.some((id) => !schedule.recipients.includes(id))))
  return (
    <form onSubmit={save} className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary" className="capitalize">
          {schedule.frequency}
        </Badge>
        <span className="text-xs muted">
          {!schedule.available
            ? "Delivery is unavailable until email and the reporting worker are configured."
            : schedule.nextRun
              ? "Next run · " + when(schedule.nextRun)
              : "No automatic emails for this client."}
        </span>
      </div>
      <Field label="Delivery schedule">
        <select value={frequency} onChange={(e) => choose(e.target.value as Frequency)} disabled={busy}>
          <option value="off">Off</option>
          <option disabled={!schedule.available} value="weekly">
            Weekly · Monday at 08:00 UTC
          </option>
          <option disabled={!schedule.available} value="monthly">
            Monthly · 1st at 08:00 UTC
          </option>
        </select>
      </Field>
      <fieldset className="grid min-w-0 gap-2" disabled={busy || !enabled || !schedule.available}>
        <legend className="mb-2 text-sm font-medium">Verified recipients</legend>
        {schedule.members.map((m) => (
          <label key={m.id} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3">
            <input
              type="checkbox"
              className="shrink-0"
              checked={recipients.includes(m.id)}
              disabled={recipients.length >= 25 && !recipients.includes(m.id)}
              onChange={(e) =>
                select(e.target.checked ? [...recipients, m.id] : recipients.filter((id) => id !== m.id))
              }
            />
            <span className="grid min-w-0 flex-1 gap-0.5 [overflow-wrap:anywhere]">
              <span className="text-sm font-medium">{m.name}</span>
              <span className="text-xs muted">{m.email}</span>
            </span>
            <Badge variant="outline" className="capitalize">
              {m.role}
            </Badge>
          </label>
        ))}
        <p className="text-xs leading-5 muted">
          {!schedule.members.length && "No eligible recipients yet. "}
          Only client owners and viewers can receive reports. Ask them to verify their email in Account
          settings.
        </p>
      </fieldset>
      {enabled && (
        <p className="text-sm leading-5">
          Each selected person gets a separate PDF for the last complete{" "}
          {frequency === "weekly" ? "Monday–Sunday week" : "calendar month"}. It includes sales, refunds,
          profit, client-visible task counts and next objectives. Drafts and internal notes stay private.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        className="justify-self-start"
        disabled={busy || !changed || (enabled && (!schedule.available || !recipients.length))}
      >
        {busy && <LoaderCircle className="animate-spin" />}
        {enabled ? "Save schedule" : "Turn off delivery"}
      </Button>
      {schedule.history.length > 0 && (
        <section className="grid min-w-0 gap-2 border-t pt-4">
          <h3 className="font-medium">Recent deliveries</h3>
          {schedule.history.map((d) => (
            <div key={d.id} className="flex min-w-0 flex-wrap items-start justify-between gap-2 py-1 text-xs">
              <div className="grid min-w-0 gap-1 [overflow-wrap:anywhere]">
                <b>{schedule.members.find((m) => m.id === d.membership_id)?.email ?? "Former recipient"}</b>
                <span className="muted">
                  {d.period_start} – {d.period_end}
                </span>
                {d.reason && <span>{d.reason}</span>}
                {d.retry_at && <span>Retry · {when(d.retry_at)}</span>}
              </div>
              <Badge
                variant={["unknown", "failed"].includes(d.status) ? "destructive" : "secondary"}
                className="capitalize"
              >
                {d.status}
              </Badge>
            </div>
          ))}
        </section>
      )}
    </form>
  )
}

export function ReportSchedule() {
  const { data, scope } = useApp()
  const [selected, setSelected] = useState(
    scope.clientId || (data.clients.length === 1 ? data.clients[0].id : ""),
  )
  const [open, toggle] = useState(false)
  const [frequency, setFrequency] = useState("weekly")
  const [loading, wait] = useState(false)
  if (data.role !== "admin" || !data.clients.length) return null
  const clientId = data.clients.some((c) => c.id === selected) ? selected : ""
  async function preview() {
    if (!clientId || loading) return
    wait(true)
    try {
      const response = await fetch(
        "/api/platform/report-preview?" + query({ agencyId: scope.agencyId, clientId, frequency }),
        { cache: "no-store" },
      )
      if (!response.ok || !response.headers.get("content-type")?.startsWith("application/pdf")) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error || "Unable to preview this report.")
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement("a")
      link.href = url
      link.download =
        response.headers.get("content-disposition")?.match(/filename="([a-z0-9-]+\.pdf)"/)?.[1] ??
        "performance.pdf"
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <section className="panel padded grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <CalendarClock size={21} />
        </div>
        <div className="min-w-0 flex-1 basis-48">
          <h2>Client report PDFs</h2>
          <p className="mt-1 text-sm muted">
            Preview a completed UTC period without emailing or publishing it.
          </p>
        </div>
        {!data.demo && (
          <Button type="button" variant="outline" aria-expanded={open} onClick={() => toggle(!open)}>
            Delivery settings <ChevronDown className={open ? "rotate-180" : ""} />
          </Button>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-44">
          <Field label="Client workspace">
            <select value={clientId} disabled={loading} onChange={(e) => setSelected(e.target.value)}>
              <option value="">Choose a client</option>
              {data.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="min-w-0 flex-1 basis-44">
          <Field label="Preview period">
            <select value={frequency} disabled={loading} onChange={(e) => setFrequency(e.target.value)}>
              <option value="weekly">Previous week</option>
              <option value="monthly">Previous month</option>
            </select>
          </Field>
        </div>
        <Button type="button" variant="outline" disabled={!clientId || loading} onClick={preview}>
          {loading ? <LoaderCircle className="animate-spin" /> : <Download />}
          Preview PDF
        </Button>
      </div>
      {open && !data.demo && (
        <div className="grid max-w-xl min-w-0 gap-4 border-t pt-4">
          <h3 className="font-medium">Scheduled emails</h3>
          {clientId ? (
            <Editor key={clientId} agencyId={scope.agencyId} clientId={clientId} />
          ) : (
            <p className="muted text-sm">Choose a client above to manage their delivery schedule.</p>
          )}
        </div>
      )}
    </section>
  )
}
