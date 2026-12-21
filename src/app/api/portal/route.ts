import { portal } from "@/lib/portal"
import { origin } from "@/lib/server"

// Configure the TLS ingress for the verified agency domain to route GET /
// to this endpoint, preserving the Host header. Never forward an auth code.
export async function GET(request: Request) {
  const brand = await portal(request.headers.get("host")?.split(":")[0] || null)
  if (!brand) return new Response("Unknown portal", { status: 404 })
  const url = new URL("/", origin())
  url.searchParams.set("portal", brand.domain)
  return Response.redirect(url, 303)
}
