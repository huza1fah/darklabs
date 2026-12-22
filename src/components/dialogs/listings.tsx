"use client"
import { useRef, useState } from "react"
import { ChevronDown, LoaderCircle, RotateCcw, Send, WandSparkles } from "lucide-react"
import { toast } from "sonner"
import { num, plural } from "@/lib/format"
import { listingQuality, type ListingCopy } from "@/lib/listing-copy"
import type { ListingRow } from "@/lib/listing-review"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Field, Problem } from "../bits"
import { ScoreBar } from "../charts/score"
import { EditState } from "../edit-state"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { Input, Textarea } from "../ui/input"
import { useReview } from "../use-review"
import { changes, Count, drafted, Footer, live, obstacle, same, start, suggested } from "./listing"
import { Unsaved } from "./unsaved"

/** Several listings of one store, edited in one go. Only the ones that end up different are saved. */
export function ListingsDialog({
  open,
  rows,
  done,
}: {
  open: boolean
  rows: ListingRow[]
  done: () => void
}) {
  const { data, show } = useApp()
  const [copies, setCopies] = useState(() => rows.map(start))
  const [addition, setAddition] = useState("")
  const [note, setNote] = useState("")
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState("")
  const { send, busy } = useReview(setError)
  const first = useRef(copies)
  const store = data.stores.find((s) => s.id === rows[0].storeId)
  const client = data.clients.find((c) => c.id === rows[0].clientId)
  const copyOf = (r: ListingRow) => copies[rows.indexOf(r)]
  const edited = rows.filter((r, i) => changes(r, copies[i]) && !same(copies[i], first.current[i]))
  // Drafts can go along as they are. What the client has, or has decided on, stays put until it is changed.
  const going = rows.filter((r) => edited.includes(r) || (drafted(r) && changes(r, copyOf(r))))
  const wrong = going.filter((r) => obstacle(copyOf(r)))
  const again = edited.filter((r) => r.draft?.status === "pending" || r.draft?.status === "approved").length
  const close = () => show(null)
  const leave = () => (copies === first.current ? close() : setLeaving(!leaving))
  const edit = (i: number, copy: ListingCopy) => setCopies(copies.map((c, n) => (n === i ? copy : c)))
  function add() {
    const words = addition.trim()
    let full = 0
    setCopies(
      copies.map((c) => {
        const title = c.title.trim() + " " + words
        if (title.length <= 80) return { ...c, title }
        full++
        return c
      }),
    )
    setAddition("")
    setNote(full ? `${plural(full, "title")} had no room for it.` : "")
  }
  async function save(requestReview: boolean) {
    setError("")
    const batch = requestReview ? going : edited
    if (!(await send("save", batch, { copies: batch.map(copyOf), requestReview }))) return
    toast.success(
      requestReview
        ? `${plural(batch.length, "edit")} sent to ${client?.name} for approval`
        : `${plural(batch.length, "draft")} saved`,
    )
    done()
    close()
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && leave()}>
      <DialogContent className="dialog-wide" onDismiss={leave} onInteractOutside={(e) => e.preventDefault()}>
        <DialogTitle>Edit {plural(rows.length, "listing")}</DialogTitle>
        <DialogDescription>{store?.name}. Whatever you leave alone here stays as it is.</DialogDescription>
        <div className="mt-5 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-[18px] bg-well p-4 sm:px-5">
          <form
            className="flex min-w-0 flex-1 basis-72 items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              add()
            }}
          >
            <Field label="Add to the end of every title" className="flex-1">
              <Input
                value={addition}
                maxLength={60}
                disabled={busy}
                placeholder="Free UK returns"
                onChange={(e) => setAddition(e.target.value)}
              />
            </Field>
            <Button variant="outline" className="h-10" disabled={busy || !addition.trim()}>
              Add
            </Button>
          </form>
          <div className="flex flex-wrap gap-2 pb-0.5">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setCopies(rows.map(suggested))
                setNote("Filled in from each item’s own details. Check every word before you save.")
              }}
            >
              <WandSparkles /> Suggest for all
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy || copies === first.current}
              onClick={() => {
                setCopies(first.current)
                setNote("")
              }}
            >
              <RotateCcw /> Start again
            </Button>
          </div>
          {note && (
            <p className="w-full text-sm text-ink-2" role="status">
              {note}
            </p>
          )}
        </div>
        <form
          className="mt-1"
          onSubmit={(e) => {
            e.preventDefault()
            void save(true)
          }}
        >
          <ul className="divide-y">
            {rows.map((r, i) => (
              <One
                key={r.id}
                row={r}
                copy={copies[i]}
                included={going.includes(r)}
                busy={busy}
                onChange={(copy) => edit(i, copy)}
              />
            ))}
          </ul>
          {error && <Problem>{error}</Problem>}
          <div className="dialog-foot">
            {leaving ? (
              <Unsaved
                what="These edits aren’t saved."
                leave="Discard edits"
                onStay={() => setLeaving(false)}
                onLeave={close}
              />
            ) : (
              <Footer
                note={
                  wrong.length
                    ? `${plural(wrong.length, "listing")} ${wrong.length === 1 ? "needs" : "need"} something fixed first.`
                    : !going.length
                      ? "Change a title or a description first."
                      : !edited.length
                        ? `${plural(going.length, "draft")} can go to ${client?.name}.`
                        : again
                          ? `${client?.name} will need to decide again on ${plural(again, "edit")} you changed.`
                          : `${num(edited.length)} of ${num(rows.length)} changed. eBay stays as it is for now.`
                }
              >
                <Button type="button" variant="ghost" onClick={leave}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || !!wrong.length || !edited.length}
                  onClick={() => void save(false)}
                >
                  {edited.length > 1 ? `Save ${num(edited.length)} drafts` : "Save draft"}
                </Button>
                <Button disabled={busy || !!wrong.length || !going.length}>
                  {busy ? <LoaderCircle className="animate-spin" /> : <Send />}
                  Ask for approval
                </Button>
              </Footer>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function One({
  row,
  copy,
  included,
  busy,
  onChange,
}: {
  row: ListingRow
  copy: ListingCopy
  /** It has something to send. The rest are left as they are. */
  included: boolean
  busy: boolean
  onChange: (copy: ListingCopy) => void
}) {
  const next = { ...row, ...copy }
  const wrong = included ? obstacle(copy) : ""
  // A listing without a description needs one, so there it starts open.
  const [open, setOpen] = useState(!copy.description.trim())
  const { score } = listingQuality(next)
  const now = live(row)
  return (
    <li className="grid grid-cols-1 gap-3 py-5 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-x-7">
      <div className="min-w-0 text-sm">
        <p className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 font-medium tabular">
          {row.sku}
          <EditState row={row} staff />
        </p>
        <p className="mt-0.5 line-clamp-2 text-ink-2">{now.title}</p>
        <div className="mt-2.5 flex items-center gap-2.5 md:max-w-48">
          <ScoreBar source={next} className="flex-1" />
          <span className="text-xs text-ink-2 tabular">
            <span className="sr-only">Content score </span>
            {score}
            {score !== row.score && (
              <span className="text-ink-3">
                <span aria-hidden>, </span>was {row.score}
              </span>
            )}
          </span>
        </div>
      </div>
      <div className="grid min-w-0 content-start gap-3">
        <Field label="Title" hint={<Count now={copy.title.length} most={80} />}>
          <Input
            value={copy.title}
            maxLength={80}
            disabled={busy}
            onChange={(e) => onChange({ ...copy, title: e.target.value })}
          />
        </Field>
        {open ? (
          <Field label="Description" hint={<Count now={copy.description.length} most={4000} />}>
            <Textarea
              value={copy.description}
              maxLength={4000}
              disabled={busy}
              className="scroll-quiet max-h-64"
              onChange={(e) => onChange({ ...copy, description: e.target.value })}
            />
          </Field>
        ) : (
          <button
            type="button"
            className="flex min-w-0 items-center gap-2 rounded-md text-left text-sm text-ink-2 hover:text-ink"
            onClick={() => setOpen(true)}
          >
            <ChevronDown size={15} />
            <span className="shrink-0 font-medium">Description</span>
            <span className="truncate text-ink-3">{copy.description}</span>
          </button>
        )}
        <p className={cn("text-xs", wrong ? "text-bad" : "text-ink-3")}>
          {wrong || (included ? "" : "No change, so this one is left out.")}
        </p>
      </div>
    </li>
  )
}
