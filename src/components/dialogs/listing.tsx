"use client"
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { motion } from "motion/react"
import {
  Check,
  ChevronDown,
  Download,
  LoaderCircle,
  MessageSquareReply,
  Send,
  Sparkles,
  TriangleAlert,
  Undo2,
  WandSparkles,
} from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/client"
import { compare, hasMarkup, plainText, type Piece } from "@/lib/compare"
import { date, num, status } from "@/lib/format"
import { localSuggestion, type ListingCopy } from "@/lib/listing-copy"
import type { ListingRow } from "@/lib/listing-review"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Field, Problem } from "../bits"
import { Score } from "../charts/score"
import { EditState } from "../edit-state"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { Input, Textarea } from "../ui/input"
import { useReview } from "../use-review"
import { Unsaved } from "./unsaved"

/** What a buyer reads on eBay today. */
export const live = (r: ListingRow): ListingCopy => ({
  title: r.title,
  description: plainText(r.description),
})
/** Writing starts from the edit under way, or else from the listing as it stands. */
export const start = (r: ListingRow): ListingCopy =>
  r.draft && r.draft.status !== "published"
    ? { title: r.draft.title, description: r.draft.description }
    : live(r)
export const same = (a: ListingCopy, b: ListingCopy) =>
  a.title.trim() === b.title.trim() && a.description.trim() === b.description.trim()
/** A draft that still fits its listing. It can be sent for approval as it is. */
export const drafted = (r: ListingRow) => r.draft?.status === "draft" && !r.stale
export const changes = (r: ListingRow, copy: ListingCopy) => !same(copy, live(r))
/** What stands between this text and a place on eBay. */
export const obstacle = ({ title, description }: ListingCopy) =>
  !title.trim()
    ? "Add a title."
    : title.trim().length > 80
      ? "Shorten the title to 80 characters."
      : /[<>]/.test(title + description)
        ? "Leave out < and >. eBay gets this as plain text."
        : !description.trim()
          ? "Add a description."
          : ""
/** Fills in what the listing already says about itself. It never makes anything up. */
export const suggested = (r: ListingRow) =>
  localSuggestion({ ...r, description: plainText(r.description).replace(/[<>]/g, "") || null })

export function ListingDialog({
  open,
  rows,
  ai,
  write = false,
}: {
  open: boolean
  rows: ListingRow[]
  ai: boolean
  write?: boolean
}) {
  const { data, staff, show } = useApp()
  const [at, setAt] = useState(0)
  const [writing, setWriting] = useState(write)
  const [leaving, setLeaving] = useState(false)
  const unsaved = useRef(false)
  const row = rows[at]
  const store = data.stores.find((s) => s.id === row.storeId)
  const close = () => show(null)
  const leave = () => (writing && unsaved.current ? setLeaving(!leaving) : close())
  const deciding = !writing && row.draft?.status === "pending" && !row.stale
  return (
    <Dialog open={open} onOpenChange={(next) => !next && leave()}>
      <DialogContent
        className="dialog-wide"
        onDismiss={leave}
        onInteractOutside={writing ? (e) => e.preventDefault() : undefined}
      >
        <DialogTitle className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {writing ? "Edit listing" : deciding ? "Review this edit" : "Listing"}
          {!writing && <EditState row={row} staff={staff} className="tracking-normal" />}
        </DialogTitle>
        <DialogDescription>
          {row.sku} at {store?.name}
          {rows.length > 1 && `, ${num(at + 1)} of ${num(rows.length)} waiting for you`}
        </DialogDescription>
        <motion.div
          key={row.id}
          initial={at ? { opacity: 0, x: 28 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 38 }}
          className="mt-5"
        >
          {writing ? (
            <Writer
              row={row}
              ai={ai}
              unsaved={unsaved}
              leaving={leaving}
              onStay={() => setLeaving(false)}
              onLeave={leave}
              close={close}
            />
          ) : (
            <Reader
              row={row}
              onWrite={() => setWriting(true)}
              onDecided={() => (rows[at + 1] ? setAt(at + 1) : close())}
              close={close}
            />
          )}
        </motion.div>
      </DialogContent>
    </Dialog>
  )
}

function Writer({
  row,
  ai,
  unsaved,
  leaving,
  onStay,
  onLeave,
  close,
}: {
  row: ListingRow
  ai: boolean
  unsaved: RefObject<boolean>
  leaving: boolean
  onStay: () => void
  onLeave: () => void
  close: () => void
}) {
  const { data, scope } = useApp()
  const [first] = useState(() => start(row))
  const [copy, setCopy] = useState(first)
  const [before, setBefore] = useState<ListingCopy | null>(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState("")
  const { send, busy } = useReview(setError)
  const client = data.clients.find((c) => c.id === row.clientId)
  const d = row.draft
  const wrong = obstacle(copy)
  const untouched = same(copy, first)
  // Sending the same words again would only take them back from the client, or undo a decision already made.
  const idle = !changes(row, copy) || (untouched && !row.stale && !drafted(row))
  useEffect(() => {
    unsaved.current = !same(copy, first)
  }, [copy, first, unsaved])
  const write = (next: ListingCopy) => {
    setCopy(next)
    setBefore(null)
  }
  const fill = (next: ListingCopy) => {
    if (same(next, copy)) return void toast.info("There’s nothing to add from this item’s details.")
    setBefore(copy)
    setCopy(next)
  }
  async function askAi() {
    setAsking(true)
    setError("")
    try {
      fill(
        await api<ListingCopy>("/api/platform/listing-suggest", {
          agencyId: scope.agencyId,
          clientId: row.clientId,
          storeId: row.storeId,
          listingId: row.id,
          operation: "ai",
        }),
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setAsking(false)
    }
  }
  async function save(requestReview: boolean) {
    setError("")
    const done =
      untouched && drafted(row)
        ? await send("submit", [row])
        : await send("save", [row], { copies: [copy], requestReview })
    if (!done) return
    toast.success(requestReview ? `Sent to ${client?.name} for approval` : "Draft saved")
    close()
  }
  const [title, description] = [copy.title.length, copy.description.length]
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save(true)
      }}
    >
      <div className="grid gap-4">
        {row.stale && d ? (
          <Stale row={row} staff />
        ) : d?.status === "rejected" ? (
          <Feedback from={client?.name ?? "The client"} text={d.feedback} />
        ) : d?.status === "pending" || d?.status === "approved" ? (
          <p className="rounded-[14px] bg-warn-soft px-3.5 py-2.5 text-sm text-warn">
            {d.status === "pending"
              ? "Saving takes this back from the client. They decide again once you ask."
              : "Saving undoes the approval. The client decides again once you ask."}
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-x-7 gap-y-4 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="grid content-start gap-4 md:order-last">
            <div className="flex min-h-8 flex-wrap items-center gap-2">
              <h3 className="mr-auto text-sm font-semibold">New version</h3>
              {before ? (
                <Button type="button" variant="outline" size="sm" onClick={() => write(before)}>
                  <Undo2 /> Undo
                </Button>
              ) : (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => fill(suggested(row))}>
                    <WandSparkles /> Suggest
                  </Button>
                  {ai && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={asking}
                      onClick={() => void askAi()}
                    >
                      {asking ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
                      Draft with AI
                    </Button>
                  )}
                </>
              )}
            </div>
            <Field label="Title" hint={<Count now={title} most={80} />}>
              <Input
                value={copy.title}
                maxLength={80}
                disabled={busy}
                autoFocus
                onChange={(e) => write({ ...copy, title: e.target.value })}
              />
            </Field>
            <Field label="Description" hint={<Count now={description} most={4000} />}>
              <Textarea
                value={copy.description}
                maxLength={4000}
                disabled={busy}
                placeholder="Say only what you know to be true of this product"
                className="scroll-quiet h-56 field-sizing-fixed!"
                onChange={(e) => write({ ...copy, description: e.target.value })}
              />
            </Field>
            <p className="text-xs text-ink-3">
              {before
                ? "Filled in from the item’s own details. Check every word before you save."
                : ai
                  ? "Suggest uses this item’s own details. Draft with AI sends its title and item specifics to OpenAI."
                  : "Suggest fills these in from the item’s own details."}
            </p>
          </div>
          <div className="grid content-start gap-4">
            <div className="md:row-start-2">
              <Score now={row} next={{ ...row, ...copy }} />
            </div>
            <div className="md:row-start-1">
              <Now row={row} next={copy} />
            </div>
            <Specifics row={row} />
          </div>
        </div>
        {error && <Problem>{error}</Problem>}
      </div>
      <div className="dialog-foot">
        {leaving ? (
          <Unsaved what="This edit isn’t saved." leave="Discard edit" onStay={onStay} onLeave={close} />
        ) : (
          <Footer
            note={
              wrong || (idle ? "Change the title or the description first." : "eBay stays as it is for now.")
            }
          >
            <Button type="button" variant="ghost" onClick={onLeave}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy || !!wrong || idle || (untouched && !row.stale)}
              onClick={() => void save(false)}
            >
              Save draft
            </Button>
            <Button disabled={busy || !!wrong || idle}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Send />}
              Ask for approval
            </Button>
          </Footer>
        )}
      </div>
    </form>
  )
}

function Reader({
  row,
  onWrite,
  onDecided,
  close,
}: {
  row: ListingRow
  onWrite: () => void
  onDecided: () => void
  close: () => void
}) {
  const { data, staff, preview } = useApp()
  const [asking, setAsking] = useState(false)
  const [feedback, setFeedback] = useState("")
  const [sure, setSure] = useState(false)
  const [error, setError] = useState("")
  const { send, busy } = useReview(setError)
  const client = data.clients.find((c) => c.id === row.clientId)
  const agency = data.agency.name
  const d = row.draft && row.draft.status !== "published" ? row.draft : null
  const pending = d?.status === "pending" && !row.stale
  const approved = d?.status === "approved" && !row.stale
  const deciding = pending && (row.owner || !!preview)
  const publishing = staff && approved && row.canPublish
  async function decide(yes: boolean) {
    setError("")
    if (!(await send(yes ? "approve" : "reject", [row], yes ? {} : { feedback }))) return
    toast.success(yes ? `Approved. ${agency} can put it on eBay now.` : `Sent back to ${agency}`)
    onDecided()
  }
  return (
    <>
      <div className="grid gap-4">
        {d && row.stale ? (
          <Stale row={row} staff={staff} />
        ) : (
          d?.status === "rejected" && (
            <Feedback from={staff ? (client?.name ?? "The client") : null} text={d.feedback} />
          )
        )}
        {d ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Now row={row} next={d} />
            <Next row={row} copy={d} />
          </div>
        ) : (
          <Now row={row} />
        )}
        <Score now={row} next={d ? { ...row, title: d.title, description: d.description } : undefined} />
        <Specifics row={row} />
        {asking && (
          <Field
            label="What should change?"
            hint={`${agency} sees this next to the edit.`}
            className="animate-in duration-200 fade-in-0 slide-in-from-top-1"
          >
            <Textarea
              autoFocus
              value={feedback}
              maxLength={500}
              disabled={busy}
              onChange={(e) => setFeedback(e.target.value)}
            />
          </Field>
        )}
        {publishing && (
          <label className="flex cursor-pointer items-start gap-3 rounded-[14px] bg-warn-soft px-3.5 py-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4.5 shrink-0"
              checked={sure}
              disabled={busy}
              onChange={(e) => setSure(e.target.checked)}
            />
            <span>
              Replace the title and description of {row.sku} on eBay
              <span className="block text-xs text-ink-2">Buyers see the new version straight away.</span>
            </span>
          </label>
        )}
        {error && <Problem>{error}</Problem>}
      </div>
      <div className="dialog-foot">
        {deciding ? (
          asking ? (
            <Footer>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setAsking(false)}>
                Back
              </Button>
              <Button disabled={busy || !feedback.trim()} onClick={() => void decide(false)}>
                {busy ? <LoaderCircle className="animate-spin" /> : <MessageSquareReply />}
                Send back
              </Button>
            </Footer>
          ) : (
            <Footer note={`Nothing changes on eBay until ${agency} publishes it.`}>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setAsking(true)}>
                Ask for changes
              </Button>
              <Button disabled={busy} onClick={() => void decide(true)}>
                {busy ? <LoaderCircle className="animate-spin" /> : <Check />}
                Approve
              </Button>
            </Footer>
          )
        ) : staff ? (
          <Footer
            note={
              pending
                ? `Waiting for ${client?.name} to approve it.`
                : approved
                  ? `Approved ${date(d.reviewedAt!)}.` +
                    (publishing
                      ? ""
                      : " This store can’t be published to from here, so download the text and paste it into eBay.")
                  : undefined
            }
          >
            {approved && (
              <Button
                type="button"
                variant={publishing ? "outline" : "default"}
                disabled={busy}
                onClick={() =>
                  void send("export", [row]).then((done) => done && toast.success("Approved text downloaded"))
                }
              >
                <Download /> Download text
              </Button>
            )}
            <Button
              type="button"
              variant={approved ? "ghost" : pending ? "outline" : "default"}
              className={approved ? "order-first" : ""}
              disabled={busy}
              onClick={onWrite}
            >
              {row.stale ? "Compare and edit" : "Edit"}
            </Button>
            {publishing && (
              <Button
                disabled={busy || !sure}
                onClick={() =>
                  void send("publish", [row], { confirm: true }).then((done) => {
                    if (!done) return
                    toast.success("Published to eBay")
                    close()
                  })
                }
              >
                {busy ? <LoaderCircle className="animate-spin" /> : <Send />}
                Publish to eBay
              </Button>
            )}
          </Footer>
        ) : (
          <Footer
            note={
              approved
                ? `You approved this on ${date(d.reviewedAt!)}. ${agency} can put it on eBay.`
                : undefined
            }
          >
            <Button type="button" variant="outline" onClick={close}>
              Done
            </Button>
          </Footer>
        )}
      </div>
    </>
  )
}

/** A line of context on the left, what can be done on the right. */
export function Footer({ note, children }: { note?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 max-sm:[&>button]:flex-1">
      {note && (
        <p className="mr-auto max-w-[52ch] text-sm text-ink-2 max-sm:w-full" aria-live="polite">
          {note}
        </p>
      )}
      {children}
    </div>
  )
}

export function Count({ now, most }: { now: number; most: number }) {
  return (
    <span className={cn("tabular", now > most && "font-medium text-bad")}>
      {num(now)} of {num(most)}
    </span>
  )
}

function Stale({ row, staff }: { row: ListingRow; staff: boolean }) {
  const { data } = useApp()
  const d = row.draft!
  // The words still fit the listing, so it is the decision that no longer counts.
  const left = d.status === "approved" && d.sourceHash === row.hash
  return (
    <p className="flex items-start gap-2 rounded-[14px] bg-warn-soft px-3.5 py-2.5 text-sm text-warn">
      <TriangleAlert size={16} className="mt-0.5" />
      {left
        ? "Whoever approved this no longer owns the business here. Ask for approval again."
        : staff
          ? "The listing changed on eBay after this was written. Check the two against each other, then ask for approval again."
          : `The listing changed on eBay after this was written. ${data.agency.name} will check it and ask you again.`}
    </p>
  )
}

function Feedback({ from, text }: { from: string | null; text: string | null }) {
  return (
    <figure className="flex items-start gap-3 rounded-[16px] bg-warn-soft p-3.5">
      <MessageSquareReply size={18} className="mt-0.5 text-warn" />
      <div className="min-w-0 text-sm">
        <figcaption className="font-medium">
          {from ? `${from} asked for changes` : "You asked for changes"}
        </figcaption>
        <blockquote className="mt-0.5 [overflow-wrap:anywhere] whitespace-pre-line">{text}</blockquote>
      </div>
    </figure>
  )
}

/** The listing as buyers see it today, with a line through whatever the edit takes out. */
function Now({ row, next }: { row: ListingRow; next?: ListingCopy }) {
  const now = live(row)
  const title = next && compare(now.title, next.title)
  const text = next && compare(now.description, next.description)
  return (
    <Version
      name="On eBay now"
      className={next ? "bg-well" : "shadow-[0_0_0_1px_var(--line)]"}
      title={title ? <Marked pieces={title.before} as="del" /> : now.title}
      // Crossing out a whole text says less than calling it rewritten.
      text={text && text.fresh < 0.6 ? <Marked pieces={text.before} as="del" /> : now.description}
      foot={
        hasMarkup(row.description)
          ? next
            ? "On eBay this has formatting, such as lists or bold text. The new version is plain text."
            : "Shown here without its formatting."
          : undefined
      }
    />
  )
}

function Next({ row, copy }: { row: ListingRow; copy: ListingCopy }) {
  const now = live(row)
  const title = compare(now.title, copy.title)
  const text = compare(now.description, copy.description)
  const fresh = text.fresh >= 0.6
  return (
    <Version
      name="New version"
      className="shadow-[0_0_0_1.5px_color-mix(in_oklab,var(--brand-mark)_55%,transparent)]"
      title={title.fresh ? <Marked pieces={title.after} as="ins" /> : copy.title}
      titleNote={title.fresh ? "" : "Unchanged"}
      text={fresh ? copy.description : <Marked pieces={text.after} as="ins" />}
      textNote={
        now.description === copy.description.trim()
          ? "Unchanged"
          : fresh
            ? now.description
              ? "Rewritten"
              : "New"
            : ""
      }
    />
  )
}

function Version({
  name,
  title,
  titleNote,
  text,
  textNote,
  foot,
  className,
}: {
  name: string
  title: ReactNode
  titleNote?: string
  text: ReactNode
  textNote?: string
  foot?: string
  className?: string
}) {
  const label = "flex items-baseline justify-between gap-3 text-xs text-ink-3"
  return (
    <section aria-label={name} className={cn("h-full min-w-0 rounded-[18px] p-4 sm:px-5", className)}>
      <h3 className="text-sm font-semibold">{name}</h3>
      <dl className="mt-3 grid gap-3.5 [overflow-wrap:anywhere]">
        <div>
          <dt className={label}>
            Title
            {titleNote && <span>{titleNote}</span>}
          </dt>
          <dd className="mt-0.5 font-medium">{title}</dd>
        </div>
        <div>
          <dt className={label}>
            Description
            {textNote && <span>{textNote}</span>}
          </dt>
          <dd
            tabIndex={0}
            className="scroll-quiet mt-0.5 max-h-64 overflow-y-auto rounded-md text-sm leading-relaxed whitespace-pre-line"
          >
            {text || <span className="text-ink-3">None</span>}
          </dd>
        </div>
      </dl>
      {foot && <p className="mt-3.5 text-xs text-ink-2">{foot}</p>}
    </section>
  )
}

function Marked({ pieces, as: Tag }: { pieces: Piece[]; as: "ins" | "del" }) {
  return pieces.map(({ text, changed }, i) => {
    if (!changed) return <Fragment key={i}>{text}</Fragment>
    // The space after the last word stays outside the mark.
    const words = text.trimEnd()
    return (
      <Fragment key={i}>
        <Tag
          className={
            Tag === "ins"
              ? "rounded-[4px] bg-brand-soft box-decoration-clone px-[3px] py-px text-brand-deep no-underline"
              : "text-ink-3 line-through decoration-1"
          }
        >
          {words}
        </Tag>
        {text.slice(words.length)}
      </Fragment>
    )
  })
}

function Specifics({ row }: { row: ListingRow }) {
  const facts = [
    ["Condition", row.condition ? status(row.condition) : ""],
    ...Object.entries(row.aspects ?? {}).map(([name, values]) => [name, values.join(", ")]),
  ]
  return (
    <details className="group px-1 text-sm">
      <summary className="inline-flex list-none items-center gap-1.5 rounded-md font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        Condition and item specifics
        <ChevronDown size={15} className="transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <dl className="mt-2.5 grid grid-cols-1 gap-x-10 sm:grid-cols-2">
        {facts.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-5 border-b py-2">
            <dt className="text-ink-2">{name}</dt>
            <dd className={cn("text-right", value ? "font-medium" : "text-ink-3")}>{value || "Empty"}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-ink-3">
        {row.aspects
          ? "Change these on eBay. They come across with the next import."
          : "eBay hasn’t sent any item specifics for this listing yet."}
      </p>
    </details>
  )
}
