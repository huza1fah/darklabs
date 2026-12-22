"use client"
import { useState, type FormEvent } from "react"
import { Download, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/client"
import { date, plural } from "@/lib/format"
import { today } from "@/lib/models"
import { download } from "@/lib/save"
import type { AdvertisingData } from "@/reporting/advertising"
import { useApp } from "../app"
import { Field, Problem } from "../bits"
import { Segments } from "../glass/liquid"
import { Button } from "../ui/button"
import { Input, NativeSelect } from "../ui/input"
import { FileDrop, readCsv } from "./file-drop"
import { Actions, Box, Save } from "./frame"

const path = "/api/platform/advertising"
export type CampaignDay = AdvertisingData["entries"][number]

/** What each campaign spent and sold on a day. eBay's fee feed says what ads cost, but not which campaign. */
export function Campaigns({
  open,
  names,
  done,
}: {
  open: boolean
  /** Campaigns already on record, to pick from while typing. */
  names: string[]
  done: () => void
}) {
  const { data, scope, show, reload } = useApp()
  const stores = data.stores.filter(
    (s) => (!scope.clientId || s.client_id === scope.clientId) && (!scope.storeId || s.id === scope.storeId),
  )
  const [storeId, setStore] = useState(stores.length === 1 ? stores[0].id : "")
  const [way, setWay] = useState<"add" | "import">("add")
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const store = stores.find((s) => s.id === storeId)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!store || busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      const { saved } = await api<{ saved: number }>(path, {
        agencyId: scope.agencyId,
        clientId: store.client_id,
        storeId,
        action: way,
        replace: form.has("replace"),
        ...(way === "import"
          ? { csv: await readCsv(file!) }
          : {
              day: form.get("day"),
              campaign: form.get("campaign"),
              spend: form.get("spend"),
              sales: form.get("sales"),
            }),
      })
      toast.success(`${plural(saved, "campaign day")} saved`)
      done()
      show(null)
      void reload()
    } catch (e) {
      // A single entry has no row to point at.
      setError((e as Error).message.replace(way === "add" ? /^Row 1 needs / : /^$/, "Use "))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Box
      open={open}
      title="Add campaign figures"
      detail="Enter every campaign that ran on a day. Together they replace that day’s ad total here, so include ads already charged in eBay’s fees."
    >
      <form className="grid gap-4" onSubmit={submit} aria-busy={busy}>
        <Segments
          label="How to add them"
          value={way}
          onChange={(v) => {
            setWay(v)
            setError("")
          }}
          className="flex! *:flex-1"
          options={[
            { value: "add", label: "One campaign" },
            { value: "import", label: "From a file" },
          ]}
        />
        {stores.length > 1 && (
          <Field label="Store">
            <NativeSelect required value={storeId} onChange={(e) => setStore(e.target.value)}>
              <option value="">Choose a store</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        {way === "add" ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto]">
              <Field label="Campaign">
                <Input name="campaign" required maxLength={120} list="campaign-names" autoComplete="off" />
              </Field>
              <Field label="Day">
                <Input
                  type="date"
                  name="day"
                  required
                  max={today()}
                  defaultValue={scope.end > today() ? today() : scope.end}
                />
              </Field>
            </div>
            <datalist id="campaign-names">
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Spent, £">
                <Input name="spend" required inputMode="decimal" autoComplete="off" placeholder="0.00" />
              </Field>
              <Field label="Promoted sales, £">
                <Input name="sales" required inputMode="decimal" autoComplete="off" placeholder="0.00" />
              </Field>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 text-sm">
              <p className="min-w-0 flex-1 basis-56 text-ink-2">
                One campaign and day a row, up to 500. Write dates as 2026-12-31 and amounts in pounds.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => download("date,campaign,spend_gbp,promoted_sales_gbp\r\n", "campaigns.csv")}
              >
                <Download /> Template
              </Button>
            </div>
            <FileDrop
              file={file}
              onFile={(f) => {
                setFile(f)
                setError("")
              }}
              hint="Up to 30 KB"
            />
          </>
        )}
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input type="checkbox" name="replace" className="mt-0.5 size-4.5 shrink-0" />
          <span>
            Replace figures already entered
            <span className="block text-xs text-ink-2">
              Only for the same campaign on the same day. Everything else stays as it is.
            </span>
          </span>
        </label>
        <p className="text-xs text-ink-3">
          Count sales on the day of the order and before refunds. eBay’s campaign pages can count them on the
          day of the click, which won’t match your orders.
        </p>
        {error && <Problem>{error}</Problem>}
        <Actions>
          <Button disabled={busy || !store || (way === "import" && !file)}>
            {busy && <LoaderCircle className="animate-spin" />}
            {way === "import" ? "Import figures" : "Save figures"}
          </Button>
        </Actions>
      </form>
    </Box>
  )
}

export function RemoveCampaign({ open, entry: e }: { open: boolean; entry: CampaignDay }) {
  const { data, mutate } = useApp()
  const store = data.stores.find((s) => s.id === e.store_id)
  return (
    <Box
      open={open}
      title="Remove these figures?"
      detail={`${e.campaign} on ${date(e.day, true)} at ${store?.name}. eBay’s own fees and any expenses on orders stay as they are.`}
    >
      <Actions>
        <Save
          destructive
          onClick={() =>
            void mutate(
              "advertising",
              {
                clientId: store?.client_id,
                storeId: e.store_id,
                action: "remove",
                id: e.id,
                spend: e.spend,
                promoted_sales: e.promoted_sales,
              },
              "Campaign figures removed",
            )
          }
        >
          Remove
        </Save>
      </Actions>
    </Box>
  )
}
