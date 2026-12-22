"use client"
import { useState, type FormEvent } from "react"
import { Download, LoaderCircle, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { api, RequestError } from "@/lib/client"
import type { CostPreview, TitleTemplate } from "@/lib/cost-import"
import { gbp, num, plural } from "@/lib/format"
import { typed } from "@/lib/profit"
import { download } from "@/lib/save"
import { encodeCsv } from "@/reporting/period"
import { useApp } from "../app"
import { Field, Problem } from "../bits"
import { Segments } from "../glass/liquid"
import { Button } from "../ui/button"
import { NativeSelect } from "../ui/input"
import { FileDrop, readCsv } from "./file-drop"
import { Actions, Box } from "./frame"

const path = "/api/platform/cost-import"
const start = { offset: 0, page: 1, said: "" }

export function CostImport({ open, storeId: given }: { open: boolean; storeId?: string }) {
  const { data, scope, show, reload } = useApp()
  const mine = new Set(
    data.people.filter((m) => m.user_id === data.user.id && m.role === "operator").map((m) => m.client_id),
  )
  const stores = data.stores.filter(
    (s) =>
      (!scope.clientId || s.client_id === scope.clientId) && (data.role === "admin" || mine.has(s.client_id)),
  )
  const [storeId, setStore] = useState(
    stores.find((s) => s.id === (given ?? scope.storeId))?.id ?? (stores.length === 1 ? stores[0].id : ""),
  )
  const [mode, setMode] = useState<"sku" | "title">("sku")
  const [file, setFile] = useState<File | null>(null)
  const [batch, setBatch] = useState(start)
  const [review, setReview] = useState<(CostPreview & { csv: string }) | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const store = stores.find((s) => s.id === storeId)
  const owner = data.clients.find((c) => c.id === store?.client_id)
  const target = { agencyId: scope.agencyId, clientId: store?.client_id, storeId, mode }
  const reset = () => {
    setFile(null)
    setBatch(start)
    setError("")
  }

  async function template() {
    if (mode === "sku") {
      const products = (data.dashboard?.products ?? []).filter((p) => p.storeId === storeId && p.sku)
      // A SKU that a spreadsheet would change, or read as a formula, could come back as a different product.
      const safe =
        products.length <= 500 &&
        products.every(
          ({ sku }) =>
            sku.trim() &&
            sku.length <= 256 &&
            !/[\p{Cc}\uFFFD]|^\s*[=+@\-\uFF1D\uFF0B\uFF20\uFF0D]/u.test(sku),
        )
      const head = ["SKU", "Unit cost GBP"]
      const filled = encodeCsv([head, ...(safe ? products.map((p) => [p.sku, typed(p.unitCost)]) : [])])
      const fits = safe && new Blob([filled]).size <= 30_000
      download(fits ? filled : encodeCsv([head]), "unit-costs-gbp.csv")
      if (!fits)
        toast.info(
          "The template is empty, because these SKUs can’t be filled in safely. Add up to 500 a file.",
        )
      return
    }
    setPending(true)
    setError("")
    try {
      const { csv, count, skipped, next } = await api<TitleTemplate>(path, {
        ...target,
        operation: "template",
        offset: batch.offset,
      })
      if (count) download(csv, `title-costs-gbp-${batch.page}.csv`)
      setBatch({
        offset: next ?? 0,
        page: next === null ? 1 : batch.page + 1,
        said: [
          count
            ? `File ${batch.page} has ${plural(count, "title")}.`
            : skipped
              ? "None of these titles can go in a spreadsheet safely."
              : "Every order line in this store has a SKU, so there is nothing to match by title.",
          skipped && count
            ? `${plural(skipped, "title")} left out, because a spreadsheet could change them.`
            : "",
          next !== null && "There are more to download.",
        ]
          .filter(Boolean)
          .join(" "),
      })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!store || !file || pending) return
    setPending(true)
    setError("")
    try {
      if (!review) {
        const csv = await readCsv(file)
        setReview({ ...(await api<CostPreview>(path, { ...target, operation: "preview", csv })), csv })
        return
      }
      const { changed } = await api<{ changed: number }>(path, {
        ...target,
        operation: "confirm",
        csv: review.csv,
        token: review.token,
      })
      toast.success(`${plural(changed, "unit cost")} saved. Profit has been worked out again.`)
      show(null)
      void reload()
    } catch (e) {
      // Prices or products can change while a preview is open, so a refusal goes back to the file.
      setReview(null)
      if (review && !(e instanceof RequestError && e.status)) {
        setError(
          "The connection dropped before the import was confirmed. Check the file again to see what was saved.",
        )
        void reload()
      } else setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }

  if (!stores.length)
    return (
      <Box open={open} title="Import unit costs">
        <p className="text-ink-2">Connect a store first. Its products are what the costs belong to.</p>
      </Box>
    )
  if (review) {
    const changes = (r: CostPreview["rows"][number]) => r.current !== r.cost
    return (
      <Box
        open={open}
        title={review.changed ? `Change ${plural(review.changed, "unit cost")}?` : "Nothing to change"}
        detail={
          review.changed
            ? `In ${store?.name}. Profit on past orders for ${review.changed === 1 ? "this product" : "these products"} is worked out again too.`
            : `Every cost in this file already matches ${store?.name}.`
        }
      >
        <form className="grid gap-4" onSubmit={submit} aria-busy={pending}>
          <div
            className="@container/table scroll-quiet scroll-fade max-h-[42dvh] overflow-auto rounded-[16px] bg-well"
            role="region"
            aria-label="Costs in this file"
            tabIndex={0}
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th>{mode === "title" ? "Title" : "SKU"}</th>
                  <th className="num">Now</th>
                  <th className="num">New</th>
                </tr>
              </thead>
              <tbody>
                {[...review.rows]
                  .sort((a, b) => Number(changes(b)) - Number(changes(a)))
                  .map((r) => (
                    <tr key={r.line} className={changes(r) ? "" : "text-ink-3"}>
                      <td>
                        <bdi className="block whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {"title" in r ? r.title : r.sku}
                        </bdi>
                        {r.matches !== undefined && (
                          <span className="block text-xs text-ink-3">
                            In {plural(r.matches, "order line")}
                          </span>
                        )}
                      </td>
                      <td className="num">{r.current === null ? "Not set" : gbp(r.current)}</td>
                      <td className={changes(r) ? "num font-medium" : "num"}>
                        {changes(r) ? gbp(r.cost) : "Same"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Actions cancel="Back" onCancel={() => setReview(null)}>
            {review.changed ? (
              <Button disabled={pending}>
                {pending && <LoaderCircle className="animate-spin" />}
                Import {plural(review.changed, "cost")}
              </Button>
            ) : (
              <Button type="button" onClick={() => show(null)}>
                Done
              </Button>
            )}
          </Actions>
        </form>
      </Box>
    )
  }
  return (
    <Box
      open={open}
      title="Import unit costs"
      detail="Set what a store pays for its products from a spreadsheet. You’ll see every change before it’s saved."
    >
      <form className="grid gap-5" onSubmit={submit} aria-busy={pending}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Store">
            <NativeSelect
              required
              value={storeId}
              disabled={pending}
              onChange={(e) => {
                setStore(e.target.value)
                reset()
              }}
            >
              <option value="">Choose a store</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid content-start gap-1.5 text-sm font-medium">
            Match products by
            <Segments
              label="Match products by"
              value={mode}
              onChange={(v) => {
                setMode(v)
                reset()
              }}
              className="flex! h-10 *:h-8.5! *:flex-1"
              options={[
                { value: "sku", label: "SKU" },
                { value: "title", label: "Exact title" },
              ]}
            />
          </div>
        </div>
        {mode === "title" && (
          <p className="flex items-start gap-2.5 rounded-[14px] bg-warn-soft px-3.5 py-2.5 text-sm text-warn">
            <TriangleAlert size={17} className="mt-0.5 shrink-0" />
            For orders eBay sent without a SKU. One cost covers every variation sold under the same title, so
            leave a title out if its variations cost different amounts.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-56 text-sm">
            <p className="font-medium">{mode === "title" ? "Title, Unit cost GBP" : "SKU, Unit cost GBP"}</p>
            <p className="mt-0.5 text-ink-2">
              One product a row, such as 12.50. Leave out the ones you don’t know, and use 0 for something
              free.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!store || pending}
            onClick={() => void template()}
          >
            <Download />
            {batch.page > 1 ? `Template, file ${batch.page}` : "Template"}
          </Button>
          {batch.said && (
            <p role="status" className="w-full text-sm text-ink-2">
              {batch.said}
            </p>
          )}
        </div>
        <FileDrop
          file={file}
          disabled={!store || pending}
          onFile={(f) => {
            setFile(f)
            setError("")
          }}
          hint={store ? `Up to ${num(500)} products and 30 KB` : "Choose a store first"}
        />
        {error && <Problem>{error}</Problem>}
        <Actions>
          <Button disabled={!file || !store || pending}>
            {pending && <LoaderCircle className="animate-spin" />}
            Check the file
          </Button>
        </Actions>
      </form>
    </Box>
  )
}
