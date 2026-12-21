import { z } from "zod"
import { withUser } from "@/db"
import { csvChunks } from "@/reporting/export"
import { period } from "@/reporting/period"
import { access, check } from "./server"
import { dateBefore, today, type User } from "./models"

/** Keep the snapshot open only while the consumer is reading. With no reader,
 * a bounded queue and an idle deadline prevent a stalled download holding the pool. */
export async function download(user: User, query: URLSearchParams, signal: AbortSignal) {
  const response = Promise.withResolvers<Response>()
  let started = false
  let controller!: ReadableStreamDefaultController<Uint8Array>
  let wake: (() => void) | undefined
  const cancel = new AbortController()
  const stopped = AbortSignal.any([signal, cancel.signal])
  const stream = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value
    },
    pull() {
      wake?.()
    },
    cancel() {
      cancel.abort()
    },
  })
  const ready = async () => {
    if (controller.desiredSize === 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => cancel.abort(), 30_000)
        wake = () => {
          clearTimeout(timer)
          stopped.removeEventListener("abort", wake!)
          wake = undefined
          resolve()
        }
        stopped.addEventListener("abort", wake, { once: true })
        if (stopped.aborted) wake()
      })
    }
    stopped.throwIfAborted()
  }
  void withUser(
    user.id,
    async (tx) => {
      const { agencyId, clientId, storeId, role } = await access(
        tx,
        user,
        query.get("agencyId") || undefined,
        query.get("clientId") || undefined,
        query.get("storeId") || undefined,
      )
      check(role !== "viewer")
      const kind = z.enum(["summary", "orders", "products"]).parse(query.get("kind") || "summary")
      const { start, end } = period(query.get("start") || dateBefore(30), query.get("end") || today())
      const encoder = new TextEncoder()
      for await (const page of csvChunks(tx, { agencyId, clientId, storeId, start, end }, kind)) {
        // One queued page plus the page being generated is the maximum. For a
        // single-page export, commit immediately even if the browser has not read it yet.
        await ready()
        if (!started) {
          response.resolve(
            new Response(stream, {
              headers: {
                "Content-Type": "text/csv; charset=utf-8",
                "Content-Disposition": `attachment; filename="${kind}-${start}-${end}.csv"`,
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
              },
            }),
          )
          started = true
        }
        controller.enqueue(encoder.encode(page))
      }
    },
    { snapshot: true },
  )
    .then(() => {
      controller.close()
    })
    .catch((error) => {
      if (!started) response.reject(error)
      else if (!stopped.aborted)
        console.error("CSV download interrupted", error instanceof Error ? error.name : "Error")
      // A partial file must not be mistaken for a completed export.
      controller.error(new Error("Download interrupted. Please retry."))
    })
  return response.promise
}
