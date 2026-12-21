import { getAuth } from "@/db/auth"
import { isDemo } from "@/db"
import { mailReady } from "@/lib/mail-transport"
import { initDemo, failure, input, json, check } from "@/lib/server"
import { z } from "zod"
export const runtime = "nodejs"
const login = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) })
const requests = new Map<string, z.ZodType>([
  ["/api/auth/sign-in/email", login],
  ["/api/auth/sign-out", z.object({})],
  [
    "/api/auth/change-password",
    z
      .object({
        currentPassword: z.string().min(1).max(128),
        newPassword: z.string().min(10).max(128),
      })
      .refine((v) => v.currentPassword !== v.newPassword, "Choose a different password.")
      .transform((v) => ({ ...v, revokeOtherSessions: true })),
  ],
  ["/api/auth/request-password-reset", z.object({ email: z.email().max(254).toLowerCase() })],
  [
    "/api/auth/reset-password",
    z.object({ token: z.string().min(16).max(128), newPassword: z.string().min(10).max(128) }),
  ],
])
async function route(r: Request) {
  try {
    const url = new URL(r.url)
    const path = url.pathname
    const schema = requests.get(path)
    if (r.method === "GET" ? path !== "/api/auth/get-session" : !schema)
      return new Response(null, { status: 404 })
    if (path === "/api/auth/change-password" && isDemo()) return new Response(null, { status: 404 })
    if (path.endsWith("reset-password") || path.endsWith("password-reset")) {
      if (isDemo() || !mailReady()) return json({ error: "Password recovery is unavailable." }, 404)
    }
    let request = r
    if (schema) {
      check(Number(r.headers.get("content-length")) <= 8192, "Request too large.", 413)
      const body = schema.parse(await input(r))
      const headers = new Headers(r.headers)
      headers.delete("content-length")
      headers.delete("transfer-encoding")
      url.search = ""
      request = new Request(url, { method: "POST", headers, body: JSON.stringify(body) })
    }
    await initDemo()
    const result = await (await getAuth()).handler(request)
    if (result.status >= 500) return json({ error: "Sign-in service unavailable. Please try again." }, 503)
    return result
  } catch (error) {
    return failure(error)
  }
}
export { route as GET, route as POST }
