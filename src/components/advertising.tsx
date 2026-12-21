"use client"

import { useEffect, useState, type FormEvent } from "react"
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  Megaphone,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { toast } from "sonner"
import type { AdvertisingData } from "@/reporting/advertising"
import { today } from "@/lib/models"
import { api, Box, date, Empty, Field, gbp, num, query, relative, useApp } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Badge } from "./ui/badge"
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs"

type Entry = AdvertisingData["entries"][number]
const endpoint = "/api/platform/advertising"
const multiple = (n: number | null) => (n === null ? "—" : n.toFixed(2) + "×")
const template = "date,campaign,spend_gbp,promoted_sales_gbp\r\n"

function Activity({
  mode,
  close,
  refresh,
}: {
  mode: "add" | "import" | Entry
  close: () => void
  refresh: () => void
}) {
  const { data, scope } = useApp()
  const stores = data.stores.filter(
    (s) => (!scope.clientId || s.client_id === scope.clientId) && (!scope.storeId || s.id === scope.storeId),
  )
  const [busy, wait] = useState(false)
  const [error, setError] = useState("")
  const removing = typeof mode === "object"
  const bulk = mode === "import"
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const body = new FormData(event.currentTarget)
    const target = stores.find((s) => s.id === (removing ? mode.store_id : body.get("store")))
    if (!target) return setError("Choose a store first.")
    wait(true)
    setError("")
    try {
      const scopeIds = { agencyId: scope.agencyId, clientId: target.client_id, storeId: target.id }
      let csv: string | undefined
      if (bulk) {
        const file = body.get("file")
        if (!(file instanceof File) || !file.size || file.size > 30000)
          throw new Error("Choose a non-empty CSV of 30 KB or less.")
        csv = await file.text()
      }
      const result = await api(
        endpoint,
        removing
          ? {
              ...scopeIds,
              action: "remove",
              id: mode.id,
              spend: mode.spend,
              promoted_sales: mode.promoted_sales,
            }
          : {
              ...scopeIds,
              action: mode,
              csv,
              day: body.get("day"),
              campaign: body.get("campaign"),
              spend: body.get("spend"),
              sales: body.get("sales"),
              replace: body.has("replace"),
            },
      )
      toast.success(
        removing
          ? "Campaign day removed"
          : result.saved === 1
            ? "Campaign day saved"
            : num(result.saved) + " campaign days saved",
      )
      refresh()
      close()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <Box
      title={removing ? "Remove campaign day" : bulk ? "Import campaigns" : "Add campaign day"}
      close={close}
    >
      <form className="grid min-w-0 gap-4 text-sm" onSubmit={submit}>
        {removing ? (
          <p>
            Remove <b>{mode.campaign}</b> from {stores.find((s) => s.id === mode.store_id)?.name} on{" "}
            {date(mode.day, true)}? The eBay feed and recorded order expenses will stay unchanged.
          </p>
        ) : (
          <>
            <Field label="Store">
              <select name="store" defaultValue={stores.length === 1 ? stores[0].id : ""} required>
                <option value="">Choose a store</option>
                {stores.map((s) => (
                  <option value={s.id} key={s.id}>
                    {data.clients.find((c) => c.id === s.client_id)?.name} · {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <p className="rounded-lg bg-primary/5 p-3 text-[13px] leading-5">
              Enter all campaigns for each UTC day. Their combined spend replaces that day's ad total in this
              view. Include any ads already recorded in orders or fees.
            </p>
            {bulk ? (
              <>
                <p className="text-[13px] leading-5">
                  Use one row per campaign per day. Enter dates as YYYY-MM-DD and amounts in GBP. Up to 500
                  rows and 30 KB per file.
                </p>
                <Button type="button" asChild variant="outline">
                  <a
                    href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)}
                    download="campaigns.csv"
                  >
                    <Download />
                    Download template
                  </a>
                </Button>
                <Field label="Campaign CSV">
                  <Input type="file" required name="file" accept=".csv,text/csv" />
                </Field>
              </>
            ) : (
              <>
                <Field label="Date (UTC)">
                  <Input
                    type="date"
                    required
                    max={today()}
                    name="day"
                    defaultValue={scope.end > today() ? today() : scope.end}
                  />
                </Field>
                <Field label="Campaign">
                  <Input required name="campaign" maxLength={120} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Ad spend (£)">
                    <Input inputMode="decimal" name="spend" required placeholder="0.00" />
                  </Field>
                  <Field label="Promoted sales (£)">
                    <Input inputMode="decimal" name="sales" required placeholder="0.00" />
                  </Field>
                </div>
              </>
            )}
            <label className="checkline">
              <input type="checkbox" name="replace" />
              Replace existing figures for matching campaigns and dates
            </label>
            <p className="muted text-xs leading-5">
              Use gross sales by order date. Campaigns assigned by click date may disagree with your orders.
              Other campaign rows stay unchanged.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="form-footer">
          <Button type="button" variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button disabled={busy} variant={removing ? "destructive" : "default"}>
            {busy && <LoaderCircle className="animate-spin" />}
            {removing ? "Remove" : bulk ? "Import CSV" : "Save campaign"}
          </Button>
        </div>
      </form>
    </Box>
  )
}

function Summary({ report }: { report: AdvertisingData }) {
  const { data } = useApp()
  const t = report.totals
  const hasSalesData = t.synced || t.sales > 0
  const incomplete = t.unattributed > 0
  const stale = report.stores.some(
    (s) => data.stores.find((store) => store.id === s.id)?.status !== "connected",
  )
  const mix = [
    { label: "Promoted", amount: t.promoted, colour: "var(--primary)" },
    { label: "Organic", amount: t.organic, colour: "#159987" },
    { label: "Unclassified", amount: t.unattributed, colour: "#a6adc1" },
  ]
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Recorded ad spend", gbp(t.spend), "Net of ad credits"],
          [
            "Promoted sales",
            gbp(!hasSalesData || (incomplete && !t.promoted) ? null : t.promoted),
            incomplete ? "Identified sales only" : "Before refunds",
          ],
          ["Return on ad spend", multiple(t.roas), "Promoted sales ÷ spend"],
          ["Profit after ads", gbp(t.profit), "Reconciled orders"],
        ].map(([label, value, help]) => (
          <section key={label} className="panel grid min-w-0 gap-2 p-4">
            <span className="text-[13px] font-medium">{label}</span>
            <strong className="text-xl tracking-tight tabular-nums [overflow-wrap:anywhere] lg:text-2xl">
              {value}
            </strong>
            <span className="muted text-xs">{help}</span>
          </section>
        ))}
      </div>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <section className="panel padded grid content-start gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2>Sales attribution</h2>
            <b>{gbp(hasSalesData ? t.sales : null)}</b>
          </div>
          <div className="flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden>
            {mix.map((s) => (
              <span
                key={s.label}
                style={{ background: s.colour, width: t.sales ? (100 * s.amount) / t.sales + "%" : "0%" }}
              />
            ))}
          </div>
          {mix.map((s) => (
            <div key={s.label} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="size-2.5 rounded-full" style={{ background: s.colour }} />
              {s.label}
              <span className="ml-auto tabular-nums">{gbp(hasSalesData ? s.amount : null)}</span>
              <span className="muted w-14 text-right text-xs">
                {t.sales ? ((100 * s.amount) / t.sales).toFixed(1) + "%" : "—"}
              </span>
            </div>
          ))}
        </section>
        <section className="panel padded grid content-start gap-3">
          <div className="flex items-center gap-2">
            <Megaphone className="size-4 text-primary" />
            <h2>Spend without sales</h2>
          </div>
          {report.campaignCount ? (
            <>
              <strong className="text-2xl tracking-tight">{gbp(report.wasted)}</strong>
              <p className="text-sm">
                {report.wasteCount
                  ? `${num(report.wasteCount)} campaign${report.wasteCount === 1 ? "" : "s"} recorded spend with no attributed sales. Check for delayed conversions before changing bids.`
                  : "No campaigns with spend and zero attributed sales in this period."}
              </p>
            </>
          ) : (
            <p className="muted text-sm">
              Add daily campaign figures to find spend with no attributed sales. Order and fee feeds alone
              don’t identify individual campaigns.
            </p>
          )}
          <p className="muted text-xs leading-5">
            This check covers entered campaign days only. It cannot establish whether an ad caused a sale.
          </p>
        </section>
      </div>
      <section className="panel padded grid gap-2 text-[13px] leading-5">
        <h2>How spend is counted</h2>
        <p>
          {t.missingFees && !t.embedded && !t.separate
            ? "No itemised eBay ad charges are available for this period."
            : `Identified ad fees include ${gbp(t.embedded)} in order fees and ${gbp(t.separate)} in separate eBay charges.`}{" "}
          Orders have {gbp(t.manual)} in manual advertising. Complete campaign totals replace overlapping
          spend for the same store and day.
        </p>
        {stale && (
          <p className="muted">
            One or more stores are still importing or need to reconnect. Results reflect the last sync.
          </p>
        )}
        {t.conflicts > 0 && (
          <p className="flex items-start gap-2 text-[var(--warning,#985717)]">
            <TriangleAlert className="mt-0.5 size-4" />
            {num(t.conflicts)} daily {t.conflicts === 1 ? "total conflicts" : "totals conflict"} with the
            recorded fees or sales. Check duplicate manual fees and enter every campaign for the affected
            days. Combined results are hidden.
          </p>
        )}
        {(t.missingFees > 0 || t.missingCosts > 0 || !t.synced) && (
          <p className="muted">
            Some fee breakdowns, order costs or sync results are missing. Spend shows recorded amounts only.
            Profit requires complete reconciliation and ad fee details.
          </p>
        )}
        {t.unattributed > 0 && (
          <p className="muted">
            Unclassified sales lack item attribution. Refresh the order data or enter complete daily campaign
            totals to calculate ROAS.
          </p>
        )}
        <details className="muted">
          <summary className="cursor-pointer font-medium">Dates and attribution</summary>
          <p className="pt-2">
            Orders use their UTC sale date. Mixed orders split gross sales in proportion to promoted item
            values. Standalone fees use their posting date. Profit reflects recorded expenses and deducts each
            ad total once. ROAS needs positive spend and complete attribution.
          </p>
        </details>
      </section>
    </>
  )
}

function Results() {
  const { scope, staff, data } = useApp()
  const [tab, choose] = useState("stores")
  const [page, go] = useState(1)
  const [version, refresh] = useState(0)
  const [report, setReport] = useState<AdvertisingData>()
  const [error, setError] = useState("")
  const [mode, open] = useState<Entry | "add" | "import">()
  const params = query({ ...scope, page })
  useEffect(() => {
    let active = true
    setError("")
    api<AdvertisingData>(endpoint + "?" + params)
      .then((r) => {
        if (active) setReport(r)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [params, version, data])
  if (error)
    return (
      <section className="panel padded">
        <Empty alert>
          {error}
          <Button variant="outline" onClick={() => refresh((n) => n + 1)}>
            Retry
          </Button>
        </Empty>
      </section>
    )
  if (!report)
    return (
      <section className="panel">
        <Empty>Loading advertising results…</Empty>
      </section>
    )
  if (!report.stores.length)
    return (
      <section className="panel">
        <Empty>Advertising data will appear once this workspace has a store.</Empty>
      </section>
    )
  const stores = new Map(report.stores.map((s) => [s.id, s.name]))
  return (
    <div className="stack">
      <Summary report={report} />
      <section className="panel table-panel">
        <div className="panel-title flex-wrap gap-2">
          <h2>Advertising activity</h2>
          {staff && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => open("import")}>
                <FileSpreadsheet />
                Import CSV
              </Button>
              <Button onClick={() => open("add")}>
                <Plus />
                Add campaign day
              </Button>
            </div>
          )}
        </div>
        <Tabs value={tab} onValueChange={choose} className="mb-3 overflow-x-auto px-4">
          <TabsList>
            <TabsTrigger value="stores">Stores</TabsTrigger>
            <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
            <TabsTrigger value="entries">Daily entries</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="table-area">
          {tab === "stores" ? (
            <table>
              <thead>
                <tr>
                  <th>Store</th>
                  <th>Spend</th>
                  <th>Promoted</th>
                  <th>Organic</th>
                  <th>ROAS</th>
                  <th>Profit after ads</th>
                </tr>
              </thead>
              <tbody>
                {report.stores.map((s) => (
                  <tr key={s.id}>
                    <td data-label="Store">
                      <b>{s.name}</b>
                      <div className="muted text-xs">Synced · {relative(s.lastSyncedAt)}</div>
                    </td>
                    <td data-label="Spend">{gbp(s.spend)}</td>
                    <td data-label="Promoted">{gbp(s.promoted)}</td>
                    <td data-label="Organic">{gbp(s.organic)}</td>
                    <td data-label="ROAS">{multiple(s.roas)}</td>
                    <td data-label="Profit after ads">{gbp(s.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : tab === "campaigns" ? (
            <table>
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Store</th>
                  <th>Days</th>
                  <th>Spend</th>
                  <th>Promoted sales</th>
                  <th>ROAS</th>
                </tr>
              </thead>
              <tbody>
                {report.campaigns.map((c) => (
                  <tr key={JSON.stringify([c.store_id, c.campaign])}>
                    <td data-label="Campaign">
                      <b>{c.campaign}</b>
                      {c.spend > 0 && !c.promoted_sales && (
                        <div>
                          <Badge variant="outline">No sales</Badge>
                        </div>
                      )}
                    </td>
                    <td data-label="Store">{stores.get(c.store_id)}</td>
                    <td data-label="Days">{c.days}</td>
                    <td data-label="Spend">{gbp(c.spend)}</td>
                    <td data-label="Promoted sales">{gbp(c.promoted_sales)}</td>
                    <td data-label="ROAS">{multiple(c.spend ? c.promoted_sales / c.spend : null)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Campaign</th>
                  <th>Store</th>
                  <th>Spend</th>
                  <th>Promoted sales</th>
                  {staff && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {report.entries.map((row) => (
                  <tr key={row.id}>
                    <td data-label="Date">{date(row.day, true)}</td>
                    <td data-label="Campaign">
                      <b>{row.campaign}</b>
                    </td>
                    <td data-label="Store">{stores.get(row.store_id)}</td>
                    <td data-label="Spend">{gbp(row.spend)}</td>
                    <td data-label="Promoted sales">{gbp(row.promoted_sales)}</td>
                    {staff && (
                      <td data-label="Actions">
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={"Remove " + row.campaign + " on " + row.day}
                          onClick={() => open(row)}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {tab !== "stores" && !report.campaignCount && (
          <Empty>No campaign entries in the selected dates.</Empty>
        )}
        {tab === "campaigns" && report.campaignCount > 100 && (
          <p className="p-4 text-xs muted">
            Showing 100 of {num(report.campaignCount)} campaigns. Zero-sales spend appears first.
          </p>
        )}
        {tab === "entries" && report.entryCount > 25 && (
          <div className="pagination">
            <span>
              Page {report.page} of {Math.ceil(report.entryCount / 25)}
            </span>
            <div className="flex gap-1">
              <Button
                aria-label="Previous entries"
                variant="outline"
                size="icon-sm"
                disabled={page === 1}
                onClick={() => go(page - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                aria-label="Next entries"
                variant="outline"
                size="icon-sm"
                disabled={page * 25 >= report.entryCount}
                onClick={() => go(page + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </section>
      {mode && (
        <Activity
          mode={mode}
          close={() => open(undefined)}
          refresh={() => {
            go(1)
            choose("entries")
            refresh((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}

export function Advertising() {
  const { scope } = useApp()
  return <Results key={query(scope)} />
}
