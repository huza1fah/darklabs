"use client"
import { useState, type ComponentProps } from "react"
import { CalendarDays, CircleCheck, Download, Lock, PackageOpen, Users } from "lucide-react"
import type { Matter } from "@/lib/insight"
import { cover, feedTargets, freshness, lowStockDays, productKey } from "@/lib/insight"
import { date, due, gbp, num, plural, relative } from "@/lib/format"
import { today, type Client, type Note, type Store } from "@/lib/models"
import type { Product } from "@/reporting/types"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Chip, Empty, Logo, More, Panel, Skeleton, Status, Tip, tone } from "../bits"
import { Meter } from "../charts/meter"
import { MatterRow } from "../shell/notices"
import { Button } from "../ui/button"

/**
 * Two panels, side by side once both have room. The sidebar takes part of the window, so this goes by the space
 * the page really has.
 */
export function Pair({
  children,
  aside = false,
  className,
  ...props
}: ComponentProps<"div"> & {
  /** The second panel is a narrow one that only adds to the first. */
  aside?: boolean
}) {
  return (
    <div className="@container/pair">
      <div
        className={cn(
          "grid grid-cols-1 gap-5",
          aside
            ? "items-start @min-[780px]/pair:grid-cols-[minmax(0,1fr)_minmax(270px,330px)]"
            : "@min-[840px]/pair:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </div>
  )
}

export function ExportButton() {
  const { data, show } = useApp()
  if (!data.dashboard?.perStore.length) return null
  return (
    <Button variant="outline" onClick={() => show({ kind: "export" })}>
      <Download /> Export
    </Button>
  )
}

const fold = 6
/**
 * What needs a person, beside the figures. Next to a neighbour the list scrolls inside that neighbour's
 * height. Stacked, or when `loose`, it shows the first few and opens in place, so a page never has a second
 * scroll area under the thumb.
 */
export function Queue({
  title = "Waiting on you",
  only,
  loose = false,
  className,
}: {
  title?: string
  only?: (m: Matter) => boolean
  loose?: boolean
  className?: string
}) {
  const { data, matters, staff, client, show } = useApp()
  const list = only ? matters.filter(only) : matters
  const [open, setOpen] = useState(false)
  const now = today()
  const next = staff
    ? data.tasks
        .filter((t) => t.status !== "done" && t.due_date && t.due_date > now)
        .sort((a, b) => a.due_date!.localeCompare(b.due_date!))
        .slice(0, 6)
    : []
  const total = list.length + next.length
  // Folding away a single row would only swap it for a button.
  const folds = !open && total > fold + 1
  const tucked = (i: number) =>
    folds && i >= fold
      ? loose
        ? "hidden"
        : "max-xl:hidden"
      : open && i >= fold && "animate-in duration-300 fade-in-0 slide-in-from-top-2"
  return (
    <section className={cn("sheet relative", !loose && "min-h-64", className)} aria-label={title}>
      <div className={cn("flex flex-col", !loose && "xl:absolute xl:inset-0")}>
        <h2 className="flex items-baseline justify-between px-5 pt-5 pb-2 text-lg font-semibold">
          {title}
          {list.length > 0 && <span className="text-sm font-normal text-ink-3">{list.length}</span>}
        </h2>
        {list.length || next.length ? (
          <div
            className={cn(
              "min-h-0 flex-1 px-3 pb-4",
              !loose && "xl:scroll-quiet xl:scroll-fade xl:overflow-y-auto",
            )}
          >
            {list.map((m, i) => (
              <MatterRow key={m.id} matter={m} className={cn(tucked(i))} />
            ))}
            {!list.length && <p className="px-2 pt-1 pb-3 text-sm text-ink-2">Nothing is waiting today.</p>}
            {next.length > 0 && (
              <h3 className={cn("px-2 pt-4 pb-1.5 text-sm font-medium text-ink-2", tucked(list.length))}>
                Coming up
              </h3>
            )}
            {next.map((t, i) => (
              <button
                key={t.id}
                type="button"
                className={cn("matter", tucked(list.length + i))}
                onClick={() => show({ kind: "view-task", task: t })}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-well-2 text-ink-2">
                  <CalendarDays size={16} strokeWidth={1.9} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{t.title}</span>
                  <span className="block truncate text-xs text-ink-2">{due(t.due_date!, now)}</span>
                </span>
                {!client && <Logo client={data.clients.find((c) => c.id === t.client_id)} size={20} />}
              </button>
            ))}
            {folds && (
              <Button
                variant="ghost"
                size="sm"
                className={cn("mt-1 w-full", !loose && "xl:hidden")}
                onClick={() => setOpen(true)}
              >
                Show {total - fold} more
              </Button>
            )}
          </div>
        ) : loose ? (
          <p className="flex items-center gap-3 px-5 pt-1 pb-6 text-ink-2">
            <CircleCheck size={19} className="shrink-0 text-good" />
            Nothing is waiting for you.
          </p>
        ) : (
          <Empty icon={CircleCheck} title="Nothing is waiting" className="my-auto">
            Expired connections, orders to dispatch and tasks due today appear here.
          </Empty>
        )}
      </div>
    </section>
  )
}

export function TopProducts({ className, title = "Best sellers" }: { className?: string; title?: string }) {
  const { data, client, days, route, partial } = useApp()
  const products = [...(data.dashboard?.products ?? [])].sort((a, b) => b.sales - a.sales)
  const top = products.filter((p) => p.sales > 0).slice(0, 5)
  const most = top[0]?.sales || 1
  const owners = new Map(data.clients.map((c) => [c.id, c]))
  // The same product sold with and without a SKU counts as two, so those rows say which is which.
  const named = (p: Product) => top.filter((q) => q.title === p.title && q.clientId === p.clientId).length > 1
  return (
    <Panel
      title={title}
      className={className}
      actions={products.length > 5 && <More onClick={() => route("Products")}>All products</More>}
    >
      {top.length ? (
        <ol className="-mx-2 grid gap-0.5">
          {top.map((p) => {
            const owner = owners.get(p.clientId)
            const left = cover(p, days)
            return (
              <li key={productKey(p)}>
                <button
                  type="button"
                  className="matter tone py-2!"
                  style={tone(owner?.avatar_color)}
                  onClick={() => route("Products", { clientId: p.clientId, storeId: "" })}
                >
                  {!client && <Logo client={owner} size={26} />}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-sm font-medium">{p.title}</span>
                      {named(p) && <span className="shrink-0 text-xs text-ink-3">{p.sku || "No SKU"}</span>}
                      <span className="ml-auto shrink-0 pl-2 text-sm font-medium tabular">
                        {gbp(p.sales, 0)}
                      </span>
                    </span>
                    <span className="mt-1 flex items-center gap-3">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-well">
                        <span
                          className="block h-full rounded-full bg-(--tone) transition-[width] duration-700 ease-glide"
                          style={{ width: (p.sales / most) * 100 + "%" }}
                        />
                      </span>
                      <span
                        className={cn(
                          "w-24 shrink-0 text-right text-xs tabular",
                          left !== null && left < lowStockDays ? "font-medium text-warn" : "text-ink-3",
                        )}
                      >
                        {left !== null && left < lowStockDays && p.stock !== null
                          ? p.stock
                            ? `${num(p.stock)} left`
                            : "Out of stock"
                          : plural(p.units, "sold", "sold")}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      ) : partial ? (
        <div className="grid gap-4 py-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-8" />
          ))}
        </div>
      ) : (
        <Empty icon={PackageOpen} title="No products sold in this period" className="py-10" />
      )}
    </Panel>
  )
}

/** How recent each import is. A full bar means it ran on schedule. */
export function Freshness({ store }: { store: Store }) {
  const { data } = useApp()
  const feeds = data.feeds.filter((f) => f.store_id === store.id)
  if (!feeds.length) return null
  return (
    <div className="@container/feeds">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 @min-[480px]/feeds:grid-cols-4">
        {Object.entries(feedTargets).map(([kind, target]) => {
          const feed = feeds.find((f) => f.kind === kind)
          const share = data.demo && feed?.finished_at ? 1 : freshness(kind, feed?.finished_at ?? null)
          return (
            <div key={kind}>
              <dt className="flex justify-between text-sm font-medium">{target.label}</dt>
              <dd className="mt-1 mb-2 text-xs text-ink-2">
                {feed
                  ? feed.status === "running"
                    ? "Importing now"
                    : relative(feed.finished_at)
                  : "Not yet"}
              </dd>
              <dd className="text-xs text-ink-3">
                <Meter
                  value={share}
                  tone={share > 0.66 ? "good" : share > 0.25 ? "warn" : "bad"}
                  label={`${target.label} freshness`}
                  className="mb-1.5"
                />
                Runs {target.cadence}
              </dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

export function StoreLine({ store, onOpen }: { store: Store; onOpen: () => void }) {
  return (
    <button type="button" className="matter -m-2 w-[calc(100%+16px)]!" onClick={onOpen}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{store.name}</span>
        <span className="block text-xs text-ink-2">
          {store.last_synced_at ? `Synced ${relative(store.last_synced_at)}` : "Not synced yet"}
        </span>
      </span>
      <Status status={store.status} progress={store.progress} />
    </button>
  )
}

export function NoteCard({
  note,
  clamp = false,
  lane = false,
}: {
  note: Note
  clamp?: boolean
  lane?: boolean
}) {
  const { data, staff, client } = useApp()
  const author = data.people.find((p) => p.user_id === note.author_id)?.name
  const about: Client | undefined = client ? undefined : data.clients.find((c) => c.id === note.client_id)
  return (
    <article>
      <p className={cn("max-w-[72ch] text-base whitespace-pre-line", clamp && "line-clamp-3")}>{note.body}</p>
      <footer className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-3">
        {about && (
          <span className="flex items-center gap-1.5 text-ink-2">
            <Logo client={about} size={16} />
            {about.name}
          </span>
        )}
        <span>
          {author || data.agency.name}, {date(note.created_at, true)}
        </span>
        {staff &&
          !lane &&
          (note.internal ? (
            <Tip text="Only your team can read this">
              <Chip icon={Lock} className="ml-auto">
                Team only
              </Chip>
            </Tip>
          ) : (
            <Chip icon={Users} tone="brand" className="ml-auto">
              Shared
            </Chip>
          ))}
      </footer>
    </article>
  )
}
