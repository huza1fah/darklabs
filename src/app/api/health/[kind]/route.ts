import { probe } from "@/ops/health"
export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export async function GET(_request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params
  if (kind !== "live" && kind !== "ready" && kind !== "worker") return new Response(null, { status: 404 })
  const ok = kind === "live" || (await probe(kind))
  return Response.json(
    { status: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  )
}
