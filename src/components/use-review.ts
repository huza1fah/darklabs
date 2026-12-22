"use client"
import { useState } from "react"
import { toast } from "sonner"
import { api, RequestError } from "@/lib/client"
import type { ListingCopy } from "@/lib/listing-copy"
import type { ListingRow } from "@/lib/listing-review"
import { download } from "@/lib/save"
import { previewOnly, useApp } from "./app"

type Step = "save" | "submit" | "approve" | "reject" | "export" | "publish"
type Extra = { copies?: ListingCopy[]; requestReview?: boolean; feedback?: string; confirm?: boolean }

/** Takes one step in a listing's review and says whether it was taken. `refused` gets the reason when it wasn't. */
export function useReview(refused: (reason: string) => void) {
  const { scope, preview, reload } = useApp()
  const [busy, setBusy] = useState(false)
  async function send(operation: Step, rows: ListingRow[], { copies, ...extra }: Extra = {}) {
    if (busy) return false
    if (preview) {
      toast.info(previewOnly)
      return false
    }
    const body = {
      agencyId: scope.agencyId,
      clientId: rows[0].clientId,
      storeId: rows[0].storeId,
      operation,
      ...extra,
      // The fingerprint and version make sure that nothing is decided about a listing that has since changed.
      entries: rows.map((r, i) => ({
        listingId: r.id,
        hash: r.hash,
        version: r.draft?.version ?? 0,
        ...copies?.[i],
      })),
    }
    setBusy(true)
    try {
      if (new Blob([JSON.stringify(body)]).size > 63000)
        throw new Error("That’s more text than can be saved at once. Choose fewer listings.")
      const { csv } = await api<{ csv?: string }>("/api/platform/listing-review", body)
      if (csv) download(csv, "approved-ebay-listings.csv")
      else void reload()
      return true
    } catch (e) {
      refused((e as Error).message)
      // Somebody else got there first. The list behind catches up, so opening it again shows the latest.
      if (e instanceof RequestError && e.status === 409) void reload()
      return false
    } finally {
      setBusy(false)
    }
  }
  return { send, busy }
}
