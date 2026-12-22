"use client"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { useReducedMotion } from "motion/react"
import { CircleAlert, Info, Megaphone, Plus, Trash2, TriangleAlert } from "lucide-react"
import { query } from "@/lib/client"
import { date, gbp, num, plural, relative } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { AdvertisingData } from "@/reporting/advertising"
import { useApp } from "../app"
import { Chip, Empty, Figure, Logo, More, Panel, Problem, Skeleton } from "../bits"
import { Segments } from "../glass/liquid"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { useRead } from "../use-read"
import { Pair } from "./parts"
import { Paging } from "./table"

type Totals = AdvertisingData["totals"]
type Tab = "campaigns" | "stores" | "days"
const size = 25
const times = (n: number | null) => (n === null ? "–" : n.toFixed(n < 10 ? 2 : 1) + "×")

function finding(t: Totals) {
  if (t.conflicts)
    return `Figures for ${plural(t.conflicts, "day")} don’t add up, so the combined result is held back.`
  if (t.roas !== null) return `Every £1 spent on ads came back as ${gbp(t.roas * 100)} in promoted sales.`
  if (t.spend === 0) return "No ad spend is on record for this period."
  if (t.spend === null) return "eBay hasn’t itemised any ad charges for this period."
  return "Some sales or charges are still missing, so there is no return to work out yet."
}

export function Advertising() {
  const { data, staff, client, scope, partial, show } = useApp()
  const [tab, setTab] = useState<Tab>("campaigns")
  const [page, setPage] = useState(1)
  const detail = useRef<HTMLElement>(null)
  const still = useReducedMotion()
  const place = query(scope)
  useEffect(() => setPage(1), [place])
  const { result, error, old, again } = useRead<AdvertisingData>(
    "/api/platform/advertising?" + query({ ...scope, page }),
    { after: data },
  )
  // Removing the last row of a page leaves nothing to look at there.
  useEffect(() => {
    if (result && result.page > 1 && !result.entries.length) setPage(1)
  }, [result])
  const add = () =>
    show({
      kind: "campaigns",
      names: [...new Set(result?.campaigns.map((c) => c.campaign))],
      done: () => {
        setTab("days")
        setPage(1)
      },
    })
  if (!data.dashboard?.perStore.length)
    return (
      <>
        <PageHead title="Advertising" detail="What eBay ads cost, and what they sold." />
        <Panel>
          <Empty icon={Megaphone} title="No store to report on yet">
            Ad charges arrive with a store’s fees, once it is connected.
          </Empty>
        </Panel>
      </>
    )
  return (
    <>
      <PageHead
        title="Advertising"
        detail={result ? finding(result.totals) : "Adding up ad charges and sales."}
      >
        {staff && (
          <Button variant="outline" onClick={add}>
            <Plus /> Add campaign figures
          </Button>
        )}
      </PageHead>
      {error && (
        <Problem className="mb-5 flex-wrap">
          {error}
          <Button variant="outline" size="sm" className="ml-auto" onClick={again}>
            Try again
          </Button>
        </Problem>
      )}
      {!result ? (
        !error && (
          <Pair aria-hidden>
            {[1, 2].map((n) => (
              <div key={n} className="sheet grid h-72 content-start gap-3.5 p-6">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-9 w-40" />
                <Skeleton className="mt-7 h-7" />
                <Skeleton className="h-7 w-3/5" />
              </div>
            ))}
          </Pair>
        )
      ) : (
        <div className={cn("transition-opacity duration-200", (old || partial) && "opacity-45")}>
          <Pair>
            <Return t={result.totals} />
            <div className="sheet flex flex-col">
              <Mix t={result.totals} />
              <Wasted
                report={result}
                onOpen={() => {
                  setTab("campaigns")
                  detail.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" })
                }}
              />
            </div>
          </Pair>
          <Cautions t={result.totals} />
          <section
            ref={detail}
            className="sheet mt-5 scroll-mt-24 overflow-hidden"
            aria-label="Advertising in detail"
          >
            <div className="flex flex-wrap items-center gap-3 p-4 pb-2 sm:px-5">
              <Segments
                label="Advertising by"
                value={tab}
                onChange={setTab}
                options={[
                  { value: "campaigns", label: "Campaigns" },
                  { value: "stores", label: "Stores" },
                  { value: "days", label: "Days" },
                ]}
              />
            </div>
            {tab === "stores" ? (
              <ByStore report={result} />
            ) : !result.campaignCount ? (
              <Empty icon={Megaphone} title="No campaign figures in these dates">
                eBay’s fees say what ads cost, but not which campaign they were for.
                {staff && (
                  <>
                    {" "}
                    Add them to compare one with another.
                    <Button variant="outline" size="sm" onClick={add}>
                      Add campaign figures
                    </Button>
                  </>
                )}
              </Empty>
            ) : tab === "campaigns" ? (
              <ByCampaign report={result} />
            ) : (
              <>
                <ByDay report={result} />
                <Paging page={page} size={size} total={result.entryCount} onPage={setPage} />
              </>
            )}
          </section>
          {client && !staff && (
            <p className="mt-3 max-w-[80ch] px-2 text-sm text-ink-2">
              Campaign figures are entered by {data.agency.name}. Ad charges come from eBay with your fees.
            </p>
          )}
        </div>
      )}
    </>
  )
}

/** Spend and what it sold on one scale, so the return is something to see as well as a number. */
function Return({ t }: { t: Totals }) {
  const sold = t.synced || t.sales ? (t.unattributed && !t.promoted ? null : t.promoted) : null
  const most = Math.max(t.spend ?? 0, sold ?? 0) || 1
  const digits = most < 100000 ? 2 : 0
  const bars = [
    { label: "Spent on ads", amount: t.spend, look: "split-1", info: <Counted t={t} /> },
    {
      label: t.unattributed ? "Promoted sales so far" : "Promoted sales",
      amount: sold,
      look: "split-profit",
      info: null,
    },
  ]
  return (
    <section className="sheet flex flex-col gap-7 p-5 sm:p-6" aria-label="Return on ad spend">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h2 className="text-sm text-ink-2">Return on ad spend</h2>
          <p className="mt-1 text-5xl">
            {t.roas === null ? (
              <span className="figure text-3xl text-ink-3">{t.spend === 0 ? "No spend" : "Incomplete"}</span>
            ) : (
              <Figure value={t.roas} kind="times" digits={t.roas < 10 ? 2 : 1} />
            )}
          </p>
        </div>
        <p className="max-w-[34ch] text-sm text-ink-2">
          Promoted sales for each £1 of spend. It counts sales that involved an ad, not sales the ad caused.
        </p>
      </div>
      <dl className="grid gap-4">
        {bars.map((b) => (
          <div key={b.label} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5">
            <dt className="flex items-center gap-1.5 text-sm">
              {b.label}
              {b.info}
            </dt>
            <dd className="text-sm font-medium tabular">
              {b.amount === null ? (
                <span className="font-normal text-ink-3">Not known</span>
              ) : (
                gbp(b.amount, digits)
              )}
            </dd>
            {!!b.amount && (
              <dd aria-hidden className="col-span-2 h-6">
                <i
                  className={cn(
                    "block h-full rounded-[5px] transition-[width] duration-700 ease-glide",
                    b.look,
                  )}
                  style={{ width: `max(3px, ${(100 * b.amount) / most}%)` }}
                />
              </dd>
            )}
          </div>
        ))}
      </dl>
      <dl className="mt-auto grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-5">
        <div>
          <dt className="text-sm text-ink-2">Profit after ads</dt>
          <dd className={cn("mt-0.5 text-2xl", t.profit !== null && t.profit < 0 && "text-bad")}>
            <Figure value={t.profit} className={t.profit === null ? "text-xl" : ""} />
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink-2">Ads as a share of all sales</dt>
          <dd className="mt-0.5 text-2xl">
            {t.spend !== null && t.sales > 0 ? (
              <Figure value={(100 * t.spend) / t.sales} kind="percent" digits={1} />
            ) : (
              <span className="figure text-xl text-ink-3">–</span>
            )}
          </dd>
        </div>
      </dl>
    </section>
  )
}

/** Where each pound of ad spend was found, and how the same pound is kept from being counted twice. */
function Counted({ t }: { t: Totals }) {
  const rows: [string, string][] = [
    ["Taken with order fees", gbp(t.embedded)],
    ["Charged separately by eBay", gbp(t.separate)],
    ["Recorded on orders by hand", gbp(t.manual)],
    ["Store days with campaign figures", num(t.covered)],
  ]
  return (
    <Popover>
      <PopoverTrigger
        className="grid size-6 place-items-center rounded-full text-ink-3 hover:text-ink"
        aria-label="How spend is counted"
      >
        <Info size={14} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-88" aria-label="How spend is counted">
        <h3 className="text-lg font-semibold">How spend is counted</h3>
        <dl className="mt-3 grid gap-2 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt>{label}</dt>
              <dd className="text-ink-2 tabular">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 border-t pt-3 text-sm text-ink-2">
          On a day with campaign figures, their total takes the place of everything else recorded for that
          day. Each pound comes off profit once.
        </p>
        <p className="mt-2 text-sm text-ink-2">
          Sales count on the day of the order, in UTC. A mixed basket is split by the value of its promoted
          items. Separate charges count on the day eBay posted them.
        </p>
      </PopoverContent>
    </Popover>
  )
}

function Mix({ t }: { t: Totals }) {
  const parts = [
    {
      key: "promoted",
      label: "Promoted",
      amount: t.promoted,
      look: "split-profit",
      note: "A promoted listing sold",
    },
    { key: "organic", label: "Organic", amount: t.organic, look: "split-3", note: "Sold without an ad" },
    {
      key: "unknown",
      label: "Not classified",
      amount: t.unattributed,
      look: "split-unknown",
      note: "eBay sent no item details",
    },
  ].filter((p) => p.amount > 0 || p.key !== "unknown")
  return (
    <div className="p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Where sales came from</h2>
      {t.sales ? (
        <>
          <div
            className="mt-4 flex h-11 gap-[2px]"
            role="img"
            aria-label={parts.map((p) => `${p.label} ${gbp(p.amount)}`).join(", ")}
          >
            {parts
              .filter((p) => p.amount > 0)
              .map((p) => (
                <span
                  key={p.key}
                  className={cn("split-part", p.look)}
                  style={{ flexGrow: p.amount / t.sales }}
                >
                  {p.amount / t.sales > 0.12 && <b>{Math.round((100 * p.amount) / t.sales)}%</b>}
                </span>
              ))}
          </div>
          <dl className="mt-2">
            {parts.map((p) => (
              <div
                key={p.key}
                className="flex items-start gap-3 border-b py-2.5 text-sm last:border-0 last:pb-0"
              >
                <dt className="flex min-w-0 flex-1 items-start gap-3">
                  <i className={cn("split-key mt-1.5", p.look)} />
                  <span>
                    {p.label}
                    <small className="block text-xs text-ink-3">{p.note}</small>
                  </span>
                </dt>
                <dd className="text-right font-medium tabular">
                  {gbp(p.amount, t.sales < 100000 ? 2 : 0)}
                  <small className="block text-xs font-normal text-ink-3">
                    {((100 * p.amount) / t.sales).toFixed(1)}%
                  </small>
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <p className="mt-3 text-sm text-ink-2">
          {t.synced ? "Nothing was sold in this period." : "Waiting for the first import."}
        </p>
      )}
    </div>
  )
}

function Wasted({ report: r, onOpen }: { report: AdvertisingData; onOpen: () => void }) {
  if (!r.campaignCount) return null
  return (
    <div className="mt-auto flex items-center gap-3.5 border-t p-5 text-sm sm:px-6">
      {r.wasteCount ? (
        <>
          <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-warn-soft text-warn">
            <CircleAlert size={18} strokeWidth={1.9} />
          </span>
          <p className="min-w-0 flex-1">
            <b className="font-medium">
              {gbp(r.wasted)} went on {plural(r.wasteCount, "campaign")} without a sale
            </b>
            <span className="block text-ink-2">
              Late sales can still arrive, so check before you change a bid.
            </span>
          </p>
          <More onClick={onOpen} className="shrink-0">
            Show
          </More>
        </>
      ) : (
        <p className="text-ink-2">Every campaign with spend has at least one sale to show for it.</p>
      )}
    </div>
  )
}

/** Anything that makes the figures above less than whole, said before somebody relies on them. */
function Cautions({ t }: { t: Totals }) {
  const { data } = useApp()
  const shown = new Set(data.dashboard!.perStore.map((s) => s.id))
  const behind = data.stores.filter((s) => shown.has(s.id) && s.status !== "connected")
  const list: { bad?: boolean; text: ReactNode }[] = []
  if (t.conflicts)
    list.push({
      bad: true,
      text: `On ${plural(t.conflicts, "day")}, the campaign figures don’t fit the fees or sales eBay reported. Enter every campaign for ${t.conflicts === 1 ? "that day" : "those days"}, and look for ad fees recorded twice by hand.`,
    })
  if (t.missingFees || t.missingCosts || !t.synced)
    list.push({
      text: "Some fee breakdowns, order costs or imports are missing. Spend counts what is on record, and profit waits until every order is reconciled.",
    })
  if (t.unattributed)
    list.push({
      text: `${gbp(t.unattributed)} of sales came without item details, so nobody can say whether an ad was involved. Complete campaign figures for those days settle it.`,
    })
  if (behind.length)
    list.push({
      text:
        behind.length === 1
          ? `${behind[0].name} is ${behind[0].status === "importing" ? "still importing" : "not importing"}, so its figures are as of its last sync.`
          : `${behind.length} stores are not up to date, so their figures are as of their last sync.`,
    })
  if (!list.length) return null
  return (
    <ul className="sheet mt-5 grid gap-3 p-5 text-sm sm:px-6" aria-label="Before you rely on these figures">
      {list.map(({ bad, text }, i) => (
        <li key={i} className="flex max-w-[92ch] items-start gap-3">
          {bad ? (
            <TriangleAlert size={17} className="mt-0.5 shrink-0 text-bad" />
          ) : (
            <Info size={17} className="mt-0.5 shrink-0 text-ink-3" />
          )}
          <span className={bad ? "" : "text-ink-2"}>{text}</span>
        </li>
      ))}
    </ul>
  )
}

const Pane = ({ children }: { children: ReactNode }) => (
  <div className="table-pane @container/table">
    <table className="data-table">{children}</table>
  </div>
)

/** The store under a row's name, once there is more than one to tell apart. */
function Place({ id }: { id: string }) {
  const { data } = useApp()
  const store = data.stores.find((s) => s.id === id)
  if (!store || data.dashboard!.perStore.length < 2) return null
  return <span className="block truncate text-xs text-ink-3">{store.name}</span>
}

function ByCampaign({ report: r }: { report: AdvertisingData }) {
  return (
    <>
      <Pane>
        <thead>
          <tr>
            <th>Campaign</th>
            <th className="num spare">Days</th>
            <th className="num">Spent</th>
            <th className="num extra">Promoted sales</th>
            <th className="num">Return</th>
          </tr>
        </thead>
        <tbody>
          {r.campaigns.map((c) => (
            <tr key={c.store_id + "/" + c.campaign}>
              <td>
                <span className="block truncate font-medium">{c.campaign}</span>
                <Place id={c.store_id} />
                <span className="narrow-only text-xs text-ink-2">
                  {gbp(c.promoted_sales)} in promoted sales
                </span>
              </td>
              <td className="num spare">{num(c.days)}</td>
              <td className="num">{gbp(c.spend)}</td>
              <td className="num extra">{gbp(c.promoted_sales)}</td>
              <td className="num font-medium">
                {c.spend > 0 && !c.promoted_sales ? (
                  <Chip tone="warn">No sales</Chip>
                ) : (
                  times(c.spend ? c.promoted_sales / c.spend : null)
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Pane>
      {r.campaignCount > r.campaigns.length && (
        <p className="border-t px-5 py-3 text-sm text-ink-2">
          The first {num(r.campaigns.length)} of {num(r.campaignCount)} campaigns, starting with those that
          spent and sold nothing.
        </p>
      )}
    </>
  )
}

function ByStore({ report: r }: { report: AdvertisingData }) {
  const { data, client } = useApp()
  return (
    <Pane>
      <thead>
        <tr>
          <th>Store</th>
          <th className="num extra">Spent</th>
          <th className="num spare">Promoted</th>
          <th className="num spare">Organic</th>
          <th className="num">Return</th>
          <th className="num">Profit after ads</th>
        </tr>
      </thead>
      <tbody>
        {r.stores.map((s) => (
          <tr key={s.id}>
            <td>
              <span className="flex items-center gap-3">
                {!client && (
                  <span className="shrink-0 @max-[340px]/table:hidden">
                    <Logo client={data.clients.find((c) => c.id === s.clientId)} size={26} />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate font-medium">{s.name}</span>
                  <span className="block text-xs text-ink-3">Synced {relative(s.lastSyncedAt)}</span>
                </span>
              </span>
            </td>
            <td className="num extra">{gbp(s.spend)}</td>
            <td className="num spare">{gbp(s.promoted)}</td>
            <td className="num spare">{gbp(s.organic)}</td>
            <td className="num">{times(s.roas)}</td>
            <td className={cn("num font-medium", s.profit !== null && s.profit < 0 && "text-bad")}>
              {s.profit === null ? <span className="font-normal text-ink-3">Incomplete</span> : gbp(s.profit)}
            </td>
          </tr>
        ))}
      </tbody>
    </Pane>
  )
}

function ByDay({ report: r }: { report: AdvertisingData }) {
  const { staff, show } = useApp()
  return (
    <Pane>
      <thead>
        <tr>
          <th>Campaign</th>
          <th className="extra">Day</th>
          <th className="num">Spent</th>
          <th className="num extra">Promoted sales</th>
          {staff && (
            <th className="w-px">
              <span className="sr-only">Remove</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {r.entries.map((e) => (
          <tr key={e.id}>
            <td>
              <span className="block truncate font-medium">{e.campaign}</span>
              <Place id={e.store_id} />
              <span className="narrow-only text-xs text-ink-2">
                {date(e.day)}, {gbp(e.promoted_sales)} in sales
              </span>
            </td>
            <td className="extra">{date(e.day, true)}</td>
            <td className="num">{gbp(e.spend)}</td>
            <td className="num extra">{gbp(e.promoted_sales)}</td>
            {staff && (
              <td className="w-px">
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Remove ${e.campaign} on ${date(e.day)}`}
                  onClick={() => show({ kind: "campaign-remove", entry: e })}
                >
                  <Trash2 />
                </Button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </Pane>
  )
}
