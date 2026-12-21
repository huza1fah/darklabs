"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { Download, FileSpreadsheet, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import type { CostPreview, TitleTemplate } from "@/lib/cost-import"
import { encodeCsv } from "@/reporting/period"
import { api, Box, Field, gbp, RequestError, useApp } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

const endpoint = "/api/platform/cost-import"
const maxSize = 30_000
const firstPage = { offset: 0, page: 1, feedback: "" }

function download(blob: Blob, filename: string) {
  const link = document.createElement("a")
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

async function readFile(file: File) {
  if (file.size > maxSize) throw new Error("Choose a CSV file of 30 KB or less.")
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw new Error("Could not read this file. Save it as a UTF-8 CSV and try again.")
  }
}

export function CostImport() {
  const { data, scope, show, staff, reload } = useApp()
  const client = scope.clientId || data.clientId
  const assigned = new Set(
    data.people.filter((m) => m.user_id === data.user.id && m.role === "operator").map((m) => m.client_id),
  )
  const stores = data.stores.filter(
    (s) => (!client || s.client_id === client) && (data.role === "admin" || assigned.has(s.client_id)),
  )
  const [storeId, select] = useState(
    stores.find((s) => s.id === scope.storeId)?.id ?? (stores.length === 1 ? stores[0].id : ""),
  )
  const [file, choose] = useState<File | null>(null)
  const [byTitle, setByTitle] = useState(false)
  const [batch, setBatch] = useState(firstPage)
  const [review, preview] = useState<(CostPreview & { csv: string }) | null>(null)
  const [pending, wait] = useState(false)
  const [error, report] = useState("")
  const summary = useRef<HTMLDivElement>(null)
  const store = stores.find((s) => s.id === storeId)
  const payload = {
    agencyId: data.agency.id,
    clientId: store?.client_id,
    storeId,
    mode: byTitle ? "title" : "sku",
  }
  const close = () => {
    if (!pending) show(null)
  }
  const label = (s: (typeof stores)[number]) =>
    (data.clients.find((c) => c.id === s.client_id)?.name || "") + " · " + s.name

  useEffect(() => {
    if (review) summary.current?.focus()
  }, [review])

  async function template() {
    if (byTitle) {
      if (!store || pending) return
      wait(true)
      report("")
      try {
        const { csv, count, skipped, next } = await api<TitleTemplate>(endpoint, {
          ...payload,
          operation: "template",
          offset: batch.offset,
        })
        if (count)
          download(
            new Blob([csv], { type: "text/csv;charset=utf-8" }),
            "title-costs-gbp-" + batch.page + ".csv",
          )
        const message = count
          ? "File " + batch.page + " contains " + count + (count === 1 ? " title." : " titles.")
          : skipped
            ? "This batch has no supported titles."
            : "No order lines without a SKU were found."
        setBatch({
          offset: next ?? 0,
          page: next === null ? 1 : batch.page + 1,
          feedback:
            message +
            (skipped ? " Skipped " + skipped + " unsafe or unsupported title(s)." : "") +
            (next === null ? "" : " More titles are available."),
        })
      } catch (e) {
        report(e instanceof Error ? e.message : "Could not prepare the title template.")
      } finally {
        wait(false)
      }
      return
    }
    const header = ["SKU", "Unit cost GBP"]
    const rows = (data.dashboard?.products ?? []).filter((p) => p.storeId === store?.id && p.sku)
    // Only prefill a file that can be safely opened and uploaded as-is. An
    // escaped spreadsheet formula could otherwise map to a different SKU.
    const canPrefill =
      rows.length <= 500 &&
      rows.every(
        ({ sku }) =>
          sku.trim() && sku.length <= 256 && !/[\p{Cc}\uFFFD]|^\s*[=+@\-\uFF1D\uFF0B\uFF20\uFF0D]/u.test(sku),
      )
    const values = canPrefill
      ? rows.map((p) => [p.sku, p.unitCost == null ? "" : (p.unitCost / 100).toFixed(2)])
      : []
    const type = "text/csv;charset=utf-8"
    let blob = new Blob([encodeCsv([header, ...values])], { type })
    if (!canPrefill || blob.size > maxSize) {
      blob = new Blob([encodeCsv([header])], { type })
      toast.info("Blank template downloaded. Add exact SKUs in batches of up to 500 products.")
    }
    download(blob, "unit-costs-gbp.csv")
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!staff || !store || !file || pending || review?.changed === 0) return
    wait(true)
    report("")
    try {
      if (!review) {
        const csv = await readFile(file)
        const result = await api<CostPreview>(endpoint, { ...payload, operation: "preview", csv })
        preview({ ...result, csv })
        return
      }
      const result = await api<{ changed: number }>(endpoint, {
        ...payload,
        operation: "confirm",
        csv: review.csv,
        token: review.token,
      })
      toast.success(
        result.changed +
          (result.changed === 1 ? " unit cost saved" : " unit costs saved") +
          " and orders recalculated",
      )
      show(null)
      reload()
    } catch (e) {
      preview(null)
      if (review && !(e instanceof RequestError)) {
        report("Could not verify the import. Preview the file again to check current costs.")
        reload()
      } else report(e instanceof Error ? e.message : "Could not read this file.")
    } finally {
      wait(false)
    }
  }

  return (
    <Box
      title={review ? "Review unit costs" : "Import unit costs"}
      description={
        byTitle
          ? "A cost applies to every past and future order line in this store with the exact same title and no SKU. Variations can have different costs. Only group them if they share a unit cost."
          : review
            ? "Changes apply to all imported orders for these SKUs, including past sales."
            : "Update multiple products in one store with a CSV file."
      }
      close={close}
    >
      {!staff || !stores.length ? (
        <p className="muted text-sm">Select a workspace where you manage products for a connected store.</p>
      ) : (
        <form className="flow min-w-0" onSubmit={submit} aria-busy={pending}>
          <div hidden={!!review}>
            <div className="flow">
              <Field label="Store">
                <select
                  required
                  value={storeId}
                  disabled={pending}
                  onChange={(event) => {
                    select(event.target.value)
                    setBatch(firstPage)
                    setByTitle(false)
                    choose(null)
                    report("")
                  }}
                >
                  <option value="">Select a store</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {label(s)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Match products by">
                <select
                  value={byTitle ? "title" : "sku"}
                  disabled={pending}
                  onChange={(event) => {
                    setByTitle(event.target.value === "title")
                    setBatch(firstPage)
                    choose(null)
                    report("")
                  }}
                >
                  <option value="sku">SKU</option>
                  <option value="title">Exact title · orders without a SKU</option>
                </select>
              </Field>
              <div className="rounded-xl border bg-muted/50 p-4 text-[13px] leading-relaxed">
                <div className="flex items-center gap-2 font-medium">
                  <FileSpreadsheet className="size-4 text-primary" aria-hidden />
                  {byTitle ? "Title,Unit cost GBP" : "SKU,Unit cost GBP"}
                </div>
                <p className="muted mt-1">
                  {byTitle
                    ? "Keep each title exactly as shown, including spacing and case. Use one row per title."
                    : "Keep leading zeros in SKUs. Use one row per SKU."}{" "}
                  Enter costs such as 12.50 or remove rows you want to skip.
                </p>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="mt-1 px-0 has-[>svg]:px-0"
                  disabled={pending || (byTitle && !store)}
                  onClick={template}
                >
                  <Download aria-hidden />{" "}
                  {batch.page > 1 ? "Download next CSV · file " + batch.page : "Download CSV template"}
                </Button>
                {byTitle && (
                  <p role="status" className="muted text-xs">
                    {batch.feedback}
                  </p>
                )}
              </div>
              <Field label="CSV file">
                <Input
                  key={JSON.stringify([storeId, byTitle])}
                  type="file"
                  accept=".csv,text/csv"
                  required
                  disabled={!store || pending}
                  aria-describedby="cost-file-help"
                  onChange={(event) => {
                    choose(event.target.files?.[0] ?? null)
                    report("")
                  }}
                />
              </Field>
              <p id="cost-file-help" className="muted -mt-2 text-xs">
                UTF-8 CSV · Up to 500 products and 30 KB per file
              </p>
            </div>
          </div>
          {review && (
            <>
              <div tabIndex={-1} ref={summary} className="min-w-0 text-sm outline-none">
                <p className="[overflow-wrap:anywhere] font-medium">
                  {store ? label(store) : "Store unavailable"}
                </p>
                <p role="status" className="muted mt-1 text-[13px]">
                  {review.changed
                    ? review.changed +
                      " of " +
                      review.rows.length +
                      (review.rows.length === 1 ? " cost will change." : " costs will change.")
                    : "All costs match. No changes to import."}
                </p>
              </div>
              <div
                className="max-h-[36dvh] overflow-auto rounded-xl border focus-visible:outline-2 focus-visible:outline-primary"
                role="region"
                aria-label="Cost changes"
                tabIndex={0}
              >
                <table className="tabular-nums">
                  <caption className="sr-only">
                    Current and proposed costs by{" "}
                    {byTitle ? "exact product title, excluding lines with SKUs" : "SKU"}, in pounds sterling
                  </caption>
                  <thead className="sticky top-0 bg-muted">
                    <tr>
                      <th scope="col">{byTitle ? "Title" : "SKU"}</th>
                      <th scope="col" className="text-right">
                        Current
                      </th>
                      <th scope="col" className="text-right">
                        New
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {review.rows.map((row) => {
                      const { current, cost, matches } = row
                      const key = "title" in row ? row.title : row.sku
                      return (
                        <tr key={key}>
                          <td className="max-w-44 whitespace-pre-wrap [overflow-wrap:anywhere]">
                            <bdi>{key}</bdi>
                            {matches !== undefined && (
                              <small className="muted block">
                                {matches} matching order {matches === 1 ? "line" : "lines"}
                              </small>
                            )}
                          </td>
                          <td className="text-right">{current === null ? "Unset" : gbp(current)}</td>
                          <td
                            className={
                              "text-right " + (current === cost ? "muted" : "font-semibold text-primary")
                            }
                          >
                            {current === cost ? "Unchanged" : gbp(cost)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="error text-sm">
              {error}
            </p>
          )}
          <div className="form-footer flex-wrap">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => (review ? preview(null) : close())}
            >
              {review ? "Back" : "Cancel"}
            </Button>
            {review?.changed === 0 ? (
              <Button type="button" onClick={close}>
                Done
              </Button>
            ) : (
              <Button type="submit" disabled={!file || !store || pending}>
                {pending && <LoaderCircle className="animate-spin" aria-hidden />}
                {review ? "Confirm import" : "Preview changes"}
              </Button>
            )}
          </div>
        </form>
      )}
    </Box>
  )
}
