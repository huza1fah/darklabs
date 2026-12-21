"use client"

import { useEffect, useState } from "react"
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  FilePenLine,
  ListChecks,
  LoaderCircle,
  Search,
  Send,
  Sparkles,
  TrendingDown,
  WandSparkles,
} from "lucide-react"
import { toast } from "sonner"
import { listingQuality, localSuggestion, type ListingCopy } from "@/lib/listing-copy"
import type { ListingPage, ListingRow } from "@/lib/listing-review"
import { api, Box, Empty, Field, num, query, useApp } from "./shared"
import { Button } from "./ui/button"
import { Checkbox } from "./ui/checkbox"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"

const endpoint = "/api/platform/listing-review"
const labels = {
  draft: "Draft",
  pending: "Awaiting approval",
  approved: "Approved",
  rejected: "Changes requested",
  published: "Published",
}
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Could not load listings.")
const rowRef = (r: ListingRow) => ({ listingId: r.id, hash: r.hash, version: r.draft?.version ?? 0 })
const baseCopy = (r: ListingRow) =>
  r.draft && r.draft.status !== "published"
    ? { title: r.draft.title, description: r.draft.description }
    : { title: r.title, description: r.description ?? "" }
const currentCopy = (r: ListingRow) => ({ title: r.title, description: r.description ?? "" })

function approvedCsv(csv: string) {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
  a.download = "approved-ebay-listings.csv"
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function Copy({ copy, label }: { copy: ListingCopy; label: string }) {
  return (
    <div className="space-y-1 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
      <p className="muted text-xs">{label}</p>
      <p className="font-semibold">{copy.title}</p>
      <p className="max-h-44 overflow-y-auto whitespace-pre-wrap">
        {copy.description || "Description unavailable"}
      </p>
    </div>
  )
}

function ListingDialog({
  items,
  ai,
  close,
  refresh,
}: {
  items: ListingRow[]
  ai: boolean
  close: () => void
  refresh: () => void
}) {
  const { data, staff } = useApp()
  const [first] = items
  const single = items.length === 1
  const awaiting = items.every((r) => r.draft?.status === "pending" && !r.stale)
  const approved = items.every((r) => r.draft?.status === "approved" && !r.stale)
  const owner = items.every((r) => r.owner)
  const store = data.stores.find((s) => s.id === first.storeId)
  const target = { agencyId: data.agency.id, clientId: first.clientId, storeId: first.storeId }
  const [editing, edit] = useState(staff && !approved && !awaiting)
  const [copies, setCopies] = useState(() => items.map(baseCopy))
  const [suggestion, suggest] = useState<ListingCopy | null>(null)
  const [suffix, setSuffix] = useState("")
  const [feedback, reason] = useState("")
  const [confirm, setConfirm] = useState(false)
  const [busy, wait] = useState(false)
  const [error, report] = useState("")
  const valid = copies.every(
    (copy, i) =>
      copy.title.trim() &&
      copy.description.trim() &&
      copy.title.length <= 80 &&
      copy.description.length <= 4000 &&
      !/[<>]/.test(copy.title + copy.description) &&
      (copy.title.trim() !== items[i].title || copy.description.trim() !== items[i].description),
  )
  const save = (i: number, copy: ListingCopy) => setCopies(copies.map((c, n) => (n === i ? copy : c)))
  const sameDraft = items.every(
    (r, i) =>
      r.draft?.status === "draft" &&
      !r.stale &&
      r.draft.title === copies[i].title &&
      r.draft.description === copies[i].description,
  )
  const mayPublish = staff && single && approved && store?.can_publish && first.canPublish
  const decision = owner && awaiting && single
  const changedApproval = items.some((r) => r.draft?.status === "approved" || r.draft?.status === "pending")
  async function run(operation: string, message: string, requestReview = false) {
    if (busy) return
    wait(true)
    report("")
    try {
      if (operation === "ai") {
        suggest(
          await api<ListingCopy>("/api/platform/listing-suggest", {
            ...target,
            operation,
            listingId: first.id,
          }),
        )
        return
      }
      const entries = items.map((r, i) => (operation === "save" ? { ...rowRef(r), ...copies[i] } : rowRef(r)))
      const payload = { ...target, entries, operation, requestReview, feedback, confirm }
      if (new TextEncoder().encode(JSON.stringify(payload)).length > 63000)
        throw new Error("Choose fewer listings for this batch.")
      const result = await api<{ csv?: string }>(endpoint, payload)
      if (result.csv) approvedCsv(result.csv)
      toast.success(message)
      if (!result.csv) refresh()
    } catch (e) {
      report(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <Box
      title={
        editing
          ? single
            ? "Edit listing"
            : "Edit " + items.length + " listings"
          : decision
            ? "Review changes"
            : single
              ? "Listing details"
              : "Selected listings"
      }
      description={store?.name + " · " + (single ? first.sku : items.length + " SKUs")}
      close={() => {
        if (!busy) close()
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {items.some((r) => r.stale) && (
          <p role="alert" className="text-sm text-destructive">
            The listing or its approval changed. Staff must compare the latest copy and request a new review.
          </p>
        )}
        {editing && changedApproval && (
          <p className="rounded-lg bg-[var(--pale)] p-3 text-sm">
            Saving new copy cancels the previous approval or review. The live listing stays unchanged.
          </p>
        )}
        {editing && !single && (
          <div className="space-y-3 rounded-lg border p-3">
            <p className="text-sm">
              Apply a change across this selection, then check each draft before saving.
            </p>
            <div className="flex gap-2">
              <Input
                aria-label="Text to add to each title"
                value={suffix}
                maxLength={80}
                onChange={(e) => setSuffix(e.target.value)}
                placeholder="Add to each title"
              />
              <Button
                variant="outline"
                disabled={!suffix.trim()}
                onClick={() => {
                  setCopies(copies.map((c) => ({ ...c, title: c.title.trim() + " " + suffix.trim() })))
                  setSuffix("")
                }}
              >
                Apply
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setCopies(items.map(localSuggestion))}>
                <WandSparkles />
                Suggest all locally
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setCopies(items.map(baseCopy))}>
                Reset drafts
              </Button>
            </div>
          </div>
        )}
        {items.map((r, i) => {
          const copy = copies[i]
          const proposed = listingQuality({ ...r, ...copy })
          const specifics = Object.entries(r.aspects ?? {})
          const live = <Copy label={"Current listing · " + r.score + "/100"} copy={currentCopy(r)} />
          return (
            <div className="space-y-3 [overflow-wrap:anywhere]" key={r.id}>
              {!single && (
                <h3 className="border-t pt-3 font-semibold">
                  {i + 1}. {r.sku}
                </h3>
              )}
              {single || !editing ? (
                live
              ) : (
                <details>
                  <summary className="cursor-pointer text-sm">Current listing</summary>
                  {live}
                </details>
              )}
              {single && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Item specifics and quality</summary>
                  <div className="mt-2 space-y-1">
                    <p>Condition · {r.condition?.replaceAll("_", " ") || "Unavailable"}</p>
                    {specifics.map(([key, values]) => (
                      <p key={key}>
                        {key} · {values.join(", ") || "Empty"}
                      </p>
                    ))}
                    {!!r.missing.length && <p>Check if applicable · {r.missing.join(", ")}</p>}
                    <p className="muted">{r.tips.join(" · ") || "All content checks passed"}</p>
                    <p className="muted">
                      Update item specifics directly in eBay. This review covers the title and description.
                    </p>
                  </div>
                </details>
              )}
              {r.draft?.feedback && (
                <p className="rounded-lg bg-[var(--pale)] p-3 text-sm">Owner feedback · {r.draft.feedback}</p>
              )}
              {editing ? (
                <div className="space-y-3">
                  {single && (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" onClick={() => suggest(localSuggestion(r))}>
                          <WandSparkles />
                          Local suggestion
                        </Button>
                        {ai && (
                          <Button variant="outline" size="sm" onClick={() => run("ai", "")}>
                            <Sparkles />
                            Generate with AI
                          </Button>
                        )}
                      </div>
                      {ai && (
                        <p className="muted text-xs">
                          Generating with AI sends the product title and selected item specifics to OpenAI.
                          Check every detail before saving.
                        </p>
                      )}
                      {suggestion && (
                        <div className="space-y-2">
                          <Copy copy={suggestion} label="Suggestion from imported product facts" />
                          <Button
                            size="sm"
                            onClick={() => {
                              save(i, suggestion)
                              suggest(null)
                            }}
                          >
                            Use suggestion
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => suggest(null)}>
                            Dismiss
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                  <Field label={"Title · " + copy.title.length + "/80"}>
                    <Input
                      value={copy.title}
                      aria-invalid={copy.title.length > 80}
                      maxLength={80}
                      onChange={(e) => save(i, { ...copy, title: e.target.value })}
                    />
                  </Field>
                  <Field label={"Description · " + copy.description.length + "/4,000"}>
                    <Textarea
                      className="min-h-28 max-h-56"
                      value={copy.description}
                      placeholder="Plain text from verified product information"
                      maxLength={4000}
                      onChange={(e) => save(i, { ...copy, description: e.target.value })}
                    />
                  </Field>
                  <p className="muted text-xs">Proposed quality · {proposed.score}/100</p>
                  {/[<>]/.test(copy.title + copy.description) && (
                    <p className="text-xs text-destructive">
                      Remove markup and angle brackets before saving.
                    </p>
                  )}
                  {copy.title.length > 80 && (
                    <p className="text-xs text-destructive">Shorten the title to 80 characters.</p>
                  )}
                  {copy.title.trim() === r.title && copy.description.trim() === r.description && (
                    <p className="muted text-xs">Change at least one field before saving.</p>
                  )}
                </div>
              ) : (
                r.draft && (
                  <Copy label={labels[r.draft.status] + " · " + proposed.score + "/100"} copy={r.draft} />
                )
              )}
            </div>
          )
        })}
        {decision && !editing && (
          <Field label="Feedback for staff (required to reject)">
            <Textarea
              value={feedback}
              maxLength={500}
              onChange={(e) => reason(e.target.value)}
              placeholder="What should change?"
            />
          </Field>
        )}
        {mayPublish && !editing && (
          <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
            <Checkbox checked={confirm} onCheckedChange={(v) => setConfirm(v === true)} />
            Replace the live eBay inventory title and description for {first.sku} with this approved copy.
          </label>
        )}
        {staff && approved && !editing && (
          <p className="muted text-sm">
            {single && !mayPublish ? "This store has no active publishing permission. " : ""}Use the reviewed
            CSV for a manual eBay update. Downloading leaves the live listing unchanged.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {busy && <LoaderCircle className="size-4 animate-spin" aria-label="Working" />}
          <Button variant="ghost" onClick={close}>
            Close
          </Button>
          {staff && !editing && (
            <Button
              variant="outline"
              onClick={() => {
                edit(true)
                setConfirm(false)
              }}
            >
              Edit
            </Button>
          )}
          {editing ? (
            <>
              <Button
                disabled={!valid || sameDraft}
                variant="outline"
                onClick={() => run("save", "Drafts saved")}
              >
                Save draft{single ? "" : "s"}
              </Button>
              <Button
                disabled={!valid}
                onClick={() => run(sameDraft ? "submit" : "save", "Sent for owner approval", true)}
              >
                <Send />
                Request approval
              </Button>
            </>
          ) : (
            <>
              {decision && (
                <>
                  <Button
                    variant="outline"
                    disabled={!feedback.trim()}
                    onClick={() => run("reject", "Changes requested")}
                  >
                    Reject
                  </Button>
                  <Button onClick={() => run("approve", "Approved for publication")}>
                    <Check />
                    Approve
                  </Button>
                </>
              )}
              {staff && approved && (
                <Button variant="outline" onClick={() => run("export", "Approved CSV downloaded")}>
                  <Download />
                  Approved CSV
                </Button>
              )}
              {mayPublish && (
                <Button disabled={!confirm} onClick={() => run("publish", "Published to eBay")}>
                  <Send />
                  Publish to eBay
                </Button>
              )}
            </>
          )}
        </div>
      </fieldset>
    </Box>
  )
}

export function Listings() {
  const { scope, data } = useApp()
  return <ListingWorkspace key={query({ ...scope, user: data.user.id, role: data.role })} />
}
function ListingWorkspace() {
  const { scope, data, staff } = useApp()
  const [filter, setFilter] = useState("all")
  const [search, searchFor] = useState("")
  const [q, setQuery] = useState("")
  const [page, go] = useState(1)
  const [tick, refresh] = useState(0)
  const [checked, select] = useState<string[]>([])
  const [opened, open] = useState<ListingRow[]>([])
  const [result, received] = useState<{ url: string; response?: ListingPage; error?: string }>()
  const url = endpoint + "?" + query({ ...scope, page, filter, q, tick })
  useEffect(() => {
    let active = true
    api<ListingPage>(url).then(
      (response) => {
        if (active) received({ url, response })
      },
      (err) => {
        if (active) received({ url, error: errorText(err) })
      },
    )
    return () => {
      active = false
    }
  }, [url])
  const summary = result?.url === url ? result.response : undefined
  const rows = summary?.rows ?? []
  const chosen = rows.filter((r) => checked.includes(r.id))
  const available = rows.filter((r) => r.storeId === (chosen[0]?.storeId || rows[0]?.storeId))
  const change = (next: string) => {
    setFilter(next)
    go(1)
    select([])
  }
  const reset = () => {
    open([])
    select([])
    refresh((t) => t + 1)
  }
  const metrics = [
    ["all", "Listings", summary?.total, ListChecks],
    ["underperforming", "Underperforming", summary?.weak, TrendingDown],
    ["pending", "Awaiting approval", summary?.pending, ClipboardCheck],
    ["approved", "Approved", summary?.approved, Check],
  ] as const
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(([key, label, value, Icon]) => (
          <button
            key={key}
            aria-pressed={key === filter}
            onClick={() => change(key)}
            className={
              "panel flex min-w-0 flex-col items-start gap-2 p-4 text-left hover:bg-[var(--pale)] " +
              (filter === key ? "ring-2 ring-primary" : "")
            }
          >
            <div className="flex w-full items-center justify-between gap-1 text-xs font-medium">
              <span>{label}</span>
              <Icon className="size-4 shrink-0 text-primary" />
            </div>
            <strong className="text-2xl tabular-nums">{value === undefined ? "—" : num(value)}</strong>
          </button>
        ))}
      </div>
      <section className="panel">
        <div className="space-y-3 border-b p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Listing optimisation</h2>
            <div className="flex flex-wrap items-center gap-2">
              <form
                className="flex gap-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  setQuery(search.trim())
                  change(filter)
                }}
              >
                <Input
                  type="search"
                  aria-label="Title or SKU"
                  placeholder="Title or SKU"
                  maxLength={160}
                  value={search}
                  onChange={(e) => {
                    searchFor(e.target.value)
                    if (!e.target.value) {
                      setQuery("")
                      change(filter)
                    }
                  }}
                />
                <Button variant="outline" size="icon" aria-label="Search listings">
                  <Search />
                </Button>
              </form>
              <select
                aria-label="Listing filter"
                className="h-9 rounded-md border bg-background px-2 text-sm"
                value={filter}
                onChange={(e) => change(e.target.value)}
              >
                <option value="all">All listings</option>
                <option value="underperforming">Underperforming</option>
                {Object.entries(labels)
                  .filter(([key]) => staff || key !== "draft")
                  .map(([key, label]) => (
                    <option value={key} key={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <details className="muted text-xs leading-relaxed">
            <summary className="cursor-pointer">How quality and underperformance are calculated</summary>
            <p className="mt-2">
              Quality measures imported content. Titles earn 15 points or 30 for 35–80 characters.
              Descriptions earn 15 or 30 from 80 characters. Each populated specific earns 10 up to 30, and
              condition earns 10. Check missing common fields for relevance to your category.
            </p>
            <p>
              In-stock listings are flagged when matched units fall at least 50% from three or more units in
              the previous equal period. Incomplete store syncs or order lines without SKUs suppress this
              signal. Stock is the latest imported quantity.
            </p>
          </details>
          {!!summary?.partial && (
            <p className="muted text-xs">
              {num(summary.partial)} {summary.partial === 1 ? "listing has" : "listings have"} partial sales
              data. Decline alerts are paused for these listings until orders have SKUs and the store sync is
              current.
            </p>
          )}
          {staff && rows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="muted flex items-center gap-2 text-xs">
                <Checkbox
                  checked={
                    !chosen.length ? false : chosen.length === available.length ? true : "indeterminate"
                  }
                  onCheckedChange={(v) => select(v === true ? available.map((r) => r.id) : [])}
                />
                Select {available.length} on this page for{" "}
                {data.stores.find((s) => s.id === available[0]?.storeId)?.name}
              </label>
              <Button size="sm" variant="outline" disabled={!chosen.length} onClick={() => open(chosen)}>
                <FilePenLine />
                Review selection ({chosen.length})
              </Button>
            </div>
          )}
        </div>
        {result?.url === url && result.error ? (
          <Empty alert>
            <span role="alert">{result.error}</span>
            <Button variant="outline" onClick={reset}>
              Retry
            </Button>
          </Empty>
        ) : !summary ? (
          <div className="flex items-center gap-2 p-6 text-sm" role="status">
            <LoaderCircle className="size-4 animate-spin" />
            Loading listings
          </div>
        ) : !rows.length ? (
          <Empty>
            {summary.total === 0
              ? "Inventory will appear after an eBay inventory sync."
              : "No listings match this view."}
          </Empty>
        ) : (
          <div className="divide-y">
            {rows.map((r) => (
              <article key={r.id} className="flex flex-wrap items-center gap-3 p-4 sm:gap-5 sm:px-5">
                {staff && (
                  <Checkbox
                    aria-label={"Select " + r.sku}
                    disabled={!!chosen.length && r.storeId !== chosen[0].storeId}
                    checked={checked.includes(r.id)}
                    onCheckedChange={(v) =>
                      select(v === true ? [...checked, r.id] : checked.filter((id) => id !== r.id))
                    }
                  />
                )}
                <div className="min-w-0 flex-1 basis-48 space-y-1 [overflow-wrap:anywhere]">
                  <div className="muted text-xs">
                    {data.stores.find((s) => s.id === r.storeId)?.name} · {r.sku}
                  </div>
                  <h3 className="font-semibold">{r.title}</h3>
                  <p className="muted text-xs">
                    {r.missing.length
                      ? "Check " + r.missing.slice(0, 4).join(", ")
                      : r.tips.slice(0, 2).join(" · ") || "All content checks passed"}
                  </p>
                </div>
                <div className="w-24 space-y-1 text-xs">
                  <div className="flex justify-between gap-1">
                    <span className="muted">Quality</span>
                    <strong>{r.score}/100</strong>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--pale)]">
                    <div className="h-full rounded-full bg-primary" style={{ width: r.score + "%" }} />
                  </div>
                </div>
                <div className="w-36 space-y-1 text-xs">
                  <span className={r.underperforming ? "font-semibold text-destructive" : ""}>
                    {r.incomplete ? "Partial · " : ""}
                    {num(r.units)} vs {num(r.previous)} units
                  </span>
                  <div className="muted">
                    {r.stock === null ? "Stock unknown" : num(r.stock) + " in stock"}
                  </div>
                  {r.underperforming && <span className="font-medium text-destructive">Underperforming</span>}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-3 sm:ml-auto">
                  {r.draft && (
                    <span className="rounded-md bg-[var(--pale)] px-2 py-1 text-xs">
                      {r.stale ? "Needs new review" : labels[r.draft.status]}
                    </span>
                  )}
                  <Button
                    size="sm"
                    variant={r.owner && r.draft?.status === "pending" ? "default" : "outline"}
                    onClick={() => open([r])}
                  >
                    {r.owner && r.draft?.status === "pending"
                      ? "Review"
                      : staff && !r.draft
                        ? "Edit"
                        : "Details"}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
        {summary && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 text-xs">
            <span className="muted">
              {num(summary.matched)} results · Page {page} of{" "}
              {Math.max(1, Math.ceil(summary.matched / summary.pageSize))}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Previous page"
                disabled={page === 1}
                onClick={() => {
                  select([])
                  go(page - 1)
                }}
              >
                <ChevronLeft />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next page"
                disabled={page * summary.pageSize >= summary.matched}
                onClick={() => {
                  select([])
                  go(page + 1)
                }}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </section>
      {!!opened.length && (
        <ListingDialog items={opened} ai={!!summary?.ai} close={() => open([])} refresh={reset} />
      )}
    </div>
  )
}
