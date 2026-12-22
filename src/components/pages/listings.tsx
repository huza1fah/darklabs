"use client"
import { useEffect, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import {
  CircleCheck,
  Download,
  LoaderCircle,
  PackageOpen,
  PencilLine,
  SearchX,
  Send,
  TrendingDown,
} from "lucide-react"
import { toast } from "sonner"
import { query } from "@/lib/client"
import { num, plural, sentence } from "@/lib/format"
import { needs } from "@/lib/listing-advice"
import type { ListingPage, ListingRow } from "@/lib/listing-review"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Empty, Logo, Panel, Problem, Skeleton } from "../bits"
import { ScoreBar } from "../charts/score"
import { editStates, EditState } from "../edit-state"
import { Glass } from "../glass/lens"
import { useLiquid } from "../glass/liquid"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { useRead } from "../use-read"
import { useReview } from "../use-review"
import { Paging, Pick, SearchField } from "./table"

type Filter = "all" | "underperforming" | keyof typeof editStates
const steps = ["draft", "pending", "rejected", "approved", "published"] as const
const together = new Intl.ListFormat("en-GB")
const at = (row: ListingRow, step: (typeof steps)[number]) => row.draft?.status === step && !row.stale

/** What the counts add up to, the part that waits on this person first. */
function finding(
  r: ListingPage,
  { staff, client, agency }: { staff: boolean; client: string; agency: string },
) {
  const be = (n: number) => (n === 1 ? "is" : "are")
  const edits = (n: number) => plural(n, "edit")
  const selling =
    r.weak && `${plural(r.weak, "listing")} ${be(r.weak)} selling half as much as before, or less`
  if (!staff) {
    if (r.pending)
      return `${sentence(edits(r.pending))} ${be(r.pending)} waiting for your approval. Nothing changes on eBay before that.`
    if (r.approved)
      return `${agency} can now put ${r.approved === 1 ? "the edit" : `the ${num(r.approved)} edits`} you approved on eBay.`
    return `${agency} can suggest better titles and descriptions here. Nothing changes on eBay until you approve it.`
  }
  const parts = [
    r.approved && `${edits(r.approved)} ${be(r.approved)} ready for eBay`,
    r.pending && `${r.approved ? num(r.pending) : edits(r.pending)} ${be(r.pending)} waiting for ${client}`,
    selling,
  ].filter((s) => typeof s === "string")
  return parts.length
    ? sentence(together.format(parts)) + "."
    : `Improve a title or a description, and ${client} approves it before anything changes on eBay.`
}

export function Listings() {
  const { data, staff, preview, client, scope, show } = useApp()
  const [filter, setFilter] = useState<Filter>("all")
  const [q, search] = useState("")
  const [page, setPage] = useState(1)
  const [chosen, choose] = useState<string[]>([])
  const place = query(scope)
  const from = (next: number) => {
    setPage(next)
    choose([])
  }
  useEffect(() => from(1), [place])
  const {
    result: r,
    error,
    old,
    again,
  } = useRead<ListingPage>("/api/platform/listing-review?" + query({ ...scope, filter, q: q.trim(), page }), {
    after: data,
    delay: q ? 220 : 0,
  })
  // An edit can leave a filtered list as soon as it moves on.
  useEffect(() => {
    if (r && !old && page > 1 && !r.rows.length) from(page - 1)
  }, [r, old, page])
  const agency = data.agency.name
  const who = client?.name ?? "the client"
  const head = (detail: string) => <PageHead title="Listings" detail={detail} />
  if (r && !r.total)
    return (
      <>
        {head("Listings arrive here with the first import from eBay.")}
        <Panel>
          <Empty icon={PackageOpen} title="No listings yet">
            Titles, descriptions and how each one sells appear once the import has finished.
          </Empty>
        </Panel>
      </>
    )
  // The real portal never receives a draft, so a preview of it leaves them out.
  const rows = r?.rows.map((row) =>
    preview && row.draft?.status === "draft" ? { ...row, draft: null } : row,
  )
  const picked = rows?.filter((row) => chosen.includes(row.id)) ?? []
  const options = {
    all: "Every listing",
    underperforming: "Selling less",
    ...Object.fromEntries(
      steps
        .filter((step) => staff || step !== "draft")
        .map((step) => [step, staff ? editStates[step].staff : editStates[step].owner]),
    ),
  } as Record<Filter, string>
  const open = (row: ListingRow) => {
    if (staff) {
      const step = row.stale ? "rejected" : row.draft?.status
      const write = step !== "pending" && step !== "approved"
      return show({ kind: "listing", rows: [row], ai: r!.ai, write })
    }
    const waiting = (rows ?? []).filter((x) => at(x, "pending"))
    // Someone who starts reviewing usually means to clear the list.
    const queue = waiting.includes(row) ? [row, ...waiting.filter((x) => x !== row)] : [row]
    show({ kind: "listing", rows: queue, ai: false })
  }
  return (
    <>
      {head(r ? finding(r, { staff, client: who, agency }) : "Reading the listings.")}
      {error && (
        <Problem className="mb-5">
          {error}{" "}
          <button type="button" className="font-medium underline underline-offset-3" onClick={again}>
            Try again
          </button>
        </Problem>
      )}
      {(r || !error) && (
        <section className="sheet overflow-hidden" aria-label="Listings">
          <Figures
            r={r}
            filter={filter}
            onChange={(next) => {
              setFilter(next)
              from(1)
            }}
          />
          <div className="border-t">
            <div className="flex flex-wrap items-center gap-3 p-4 pb-2 sm:px-5">
              <Pick
                label="Which listings"
                value={filter}
                options={options}
                onChange={(next) => {
                  setFilter(next)
                  from(1)
                }}
              />
              <SearchField
                value={q}
                onChange={(v) => {
                  search(v)
                  from(1)
                }}
                placeholder="Title or SKU"
                className="ml-auto w-full sm:w-64"
              />
            </div>
            {!rows ? (
              <div className="grid gap-3.5 p-5" aria-hidden>
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-9" />
                ))}
              </div>
            ) : rows.length ? (
              <div className={cn("table-pane @container/table transition-opacity", old && "opacity-60")}>
                <Table rows={rows} chosen={chosen} onChoose={choose} onOpen={open} />
              </div>
            ) : (
              <Empty
                icon={q ? SearchX : CircleCheck}
                title={
                  q
                    ? `Nothing matches “${q}”`
                    : filter === "underperforming"
                      ? "Nothing is selling much less than before"
                      : filter === "pending"
                        ? staff
                          ? "Nothing is waiting for the client"
                          : "Nothing is waiting for you"
                        : `No listing is at “${options[filter]}”`
                }
              >
                {!q &&
                  filter === "underperforming" &&
                  "Listings in stock that sold half as many units as in the period before, or fewer, appear here."}
              </Empty>
            )}
            {r && <Paging page={page} size={r.pageSize} total={r.matched} onPage={from} />}
          </div>
        </section>
      )}
      {r && (
        <div className="mt-3 grid max-w-[86ch] gap-1.5 px-2 text-sm text-ink-2">
          <p>
            The content score adds up a title of 35 to 80 characters, a description of 80 or more, three item
            specifics and a condition. It doesn’t predict where eBay ranks a listing.
          </p>
          {r.partial > 0 && (
            <p>
              {plural(r.partial, "listing")} can’t be compared with the period before, because{" "}
              {r.partial === 1 ? "its store isn’t" : "their stores aren’t"} up to date or an order arrived
              without a SKU.
            </p>
          )}
        </div>
      )}
      <Chosen rows={picked} onClear={() => choose([])} />
    </>
  )
}

/** The counts are the way in: each one opens the listings behind it. */
function Figures({
  r,
  filter,
  onChange,
}: {
  r: ListingPage | undefined
  filter: Filter
  onChange: (filter: Filter) => void
}) {
  const { staff, client, data } = useApp()
  const list: { key: Filter; label: string; value?: number | null; note: string }[] = [
    { key: "all", label: "Listings", value: r?.total, note: client ? "On eBay now" : "Across every client" },
    {
      key: "underperforming",
      label: "Selling less",
      value: r && (r.weak || (r.partial === r.total ? null : 0)),
      note: r?.partial ? `${num(r.partial)} can’t be compared` : "Half as many units, or fewer",
    },
    {
      key: "pending",
      label: staff ? "With the client" : "Waiting for you",
      value: r?.pending,
      note: staff ? "Waiting for a decision" : "Approve or send back",
    },
    {
      key: "approved",
      label: "Approved",
      value: r?.approved,
      note: staff ? "Ready for eBay" : `With ${data.agency.name}`,
    },
  ]
  const { track, bead } = useLiquid(list.some((x) => x.key === filter) ? filter : null)
  return (
    <div
      ref={track}
      role="group"
      aria-label="Show listings"
      className="measures"
      style={{ "--measures": list.length } as React.CSSProperties}
    >
      {bead}
      {list.map(({ key, label, value, note }) => (
        <div key={key} data-bead={key} className="measure">
          <button
            type="button"
            aria-pressed={filter === key}
            onClick={() => onChange(key)}
            className="measure-button"
          >
            <span className="text-sm text-ink-2">{label}</span>
            <span className={cn("measure-figure figure", value === null ? "text-xl text-ink-3" : "text-2xl")}>
              {value === undefined ? (
                <Skeleton className="h-6 w-10" />
              ) : value === null ? (
                "Not known"
              ) : (
                num(value)
              )}
            </span>
            <span className="text-xs text-ink-2">{note}</span>
          </button>
        </div>
      ))}
    </div>
  )
}

function Table({
  rows,
  chosen,
  onChoose,
  onOpen,
}: {
  rows: ListingRow[]
  chosen: string[]
  onChoose: (ids: string[]) => void
  onOpen: (row: ListingRow) => void
}) {
  const { data, staff, client, preview } = useApp()
  const storeName = (id: string) => data.stores.find((s) => s.id === id)?.name
  const several = new Set(rows.map((r) => r.storeId)).size > 1
  // Changes are saved a store at a time. The first tick settles which.
  const lead = rows.find((r) => chosen.includes(r.id))?.storeId
  const reach = rows.filter((r) => r.storeId === (lead ?? rows[0].storeId))
  const all = reach.length === chosen.length
  return (
    <table className="data-table">
      <thead>
        <tr>
          {staff && (
            <th className="tick w-px pr-1!">
              <input
                type="checkbox"
                className="block size-4.5"
                aria-label={
                  several
                    ? `Choose all from ${storeName(reach[0].storeId)} on this page`
                    : "Choose all on this page"
                }
                checked={all}
                ref={(box) => {
                  if (box) box.indeterminate = chosen.length > 0 && !all
                }}
                onChange={() => onChoose(all ? [] : reach.map((r) => r.id))}
              />
            </th>
          )}
          <th>Listing</th>
          <th className="extra">Content score</th>
          <th className="num extra">Sold</th>
          <th className="num spare">In stock</th>
          <th className="extra">Edit</th>
          <th className="w-px">
            <span className="sr-only">Open</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const elsewhere = !!lead && lead !== row.storeId
          const picked = chosen.includes(row.id)
          const deciding = at(row, "pending") && (row.owner || !!preview)
          const wanted = needs(row)
          return (
            <tr key={row.id} aria-selected={staff ? picked : undefined}>
              {staff && (
                <td
                  className="tick w-px pr-1!"
                  title={elsewhere ? "Choose from one store at a time" : undefined}
                >
                  <input
                    type="checkbox"
                    className="block size-4.5 disabled:opacity-35"
                    aria-label={`Choose ${row.title}`}
                    checked={picked}
                    disabled={elsewhere}
                    onChange={() =>
                      onChoose(picked ? chosen.filter((id) => id !== row.id) : [...chosen, row.id])
                    }
                  />
                </td>
              )}
              <td>
                <span className="flex items-center gap-3">
                  {!client && (
                    <span className="shrink-0 @max-[420px]/table:hidden">
                      <Logo client={data.clients.find((c) => c.id === row.clientId)} size={26} />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{row.title}</span>
                    <span className="block text-xs text-ink-3">
                      {row.sku}
                      {client && several && `, ${storeName(row.storeId)}`}
                    </span>
                    <span className="narrow-only">
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <EditState row={row} staff={staff} />
                        <span className="flex items-center gap-2 text-xs text-ink-2 tabular">
                          <ScoreBar source={row} className="w-16" />
                          {row.score}
                        </span>
                      </span>
                    </span>
                  </span>
                </span>
              </td>
              <td className="extra">
                <span className="flex items-center gap-2.5 tabular">
                  <span className="sr-only">Content score </span>
                  <span className="w-6 font-medium">{row.score}</span>
                  <ScoreBar source={row} className="w-24" />
                </span>
                <span className="mt-1 block text-xs text-ink-3 @max-[960px]/table:hidden">
                  {wanted || "Nothing missing"}
                </span>
              </td>
              <td className="num extra">
                <span
                  className={cn(
                    "inline-flex items-center gap-1",
                    row.underperforming && "font-medium text-warn",
                  )}
                >
                  {row.underperforming && (
                    <TrendingDown size={14} strokeWidth={2} aria-label="Selling less" />
                  )}
                  {num(row.units)}
                </span>
                <span className="block text-xs text-ink-3">
                  {row.incomplete ? "Can’t compare" : `${num(row.previous)} before`}
                </span>
              </td>
              <td className="num spare">
                {row.stock === null ? <span className="text-ink-3">Unknown</span> : num(row.stock)}
              </td>
              <td className="extra">
                <EditState row={row} staff={staff} />
              </td>
              <td className="w-px text-right">
                <Button
                  size="sm"
                  variant={deciding ? "default" : "outline"}
                  aria-label={`${action(row, staff, deciding)}: ${row.title}`}
                  onClick={() => onOpen(row)}
                >
                  {action(row, staff, deciding)}
                </Button>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function action(row: ListingRow, staff: boolean, deciding: boolean) {
  if (deciding) return "Review"
  if (!staff || at(row, "pending")) return "View"
  if (at(row, "approved")) return row.canPublish ? "Publish" : "Open"
  return row.stale || at(row, "rejected") ? "Revise" : at(row, "draft") ? "Continue" : "Edit"
}

/** Rises once something is chosen. It offers the one step that every chosen listing is ready for. */
function Chosen({ rows, onClear }: { rows: ListingRow[]; onClear: () => void }) {
  const { data, show } = useApp()
  const { send, busy } = useReview((reason) => toast.error(reason))
  const client = data.clients.find((c) => c.id === rows[0]?.clientId)
  const every = (step: (typeof steps)[number]) => rows.length > 0 && rows.every((r) => at(r, step))
  const ready = every("approved"),
    drafted = every("draft")
  const edit = () => show({ kind: "listings", rows, done: onClear })
  return (
    <AnimatePresence>
      {rows.length > 0 && (
        <motion.div
          className="save-bar"
          initial={{ y: 90 }}
          animate={{ y: 0 }}
          exit={{ y: 110 }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
        >
          <Glass
            role="region"
            aria-label="Chosen listings"
            className="flex items-center gap-1.5 p-2 pl-5"
            bezel={14}
            depth={34}
            frost={12}
          >
            <span className="mr-2 text-sm font-medium whitespace-nowrap tabular" role="status">
              {num(rows.length)} chosen
            </span>
            <Button variant="ghost" onClick={onClear}>
              Clear
            </Button>
            <Button variant={ready || drafted ? "outline" : "default"} disabled={busy} onClick={edit}>
              <PencilLine className="max-sm:hidden" />
              <span>
                Edit
                {!(ready || drafted) && rows.length > 1 && <span className="max-sm:hidden"> together</span>}
              </span>
            </Button>
            {drafted && (
              <Button
                disabled={busy}
                onClick={() =>
                  void send("submit", rows).then((done) => {
                    if (!done) return
                    toast.success(`${plural(rows.length, "edit")} sent to ${client?.name} for approval`)
                    onClear()
                  })
                }
              >
                {busy ? <LoaderCircle className="animate-spin" /> : <Send className="max-sm:hidden" />}
                Ask for approval
              </Button>
            )}
            {ready && (
              <Button
                disabled={busy}
                onClick={() =>
                  void send("export", rows).then((done) => {
                    if (!done) return
                    toast.success("Approved text downloaded")
                    onClear()
                  })
                }
              >
                {busy ? <LoaderCircle className="animate-spin" /> : <Download className="max-sm:hidden" />}
                Download text
              </Button>
            )}
          </Glass>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
