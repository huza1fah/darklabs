import { createHmac } from "node:crypto"
import { z } from "zod"
import { withAdmin } from "@/db"

// The alias is used only for discovery. Account credentials, sessions and
// marketplace grants always stay on the configured central HTTPS origin.
export const domainName = z
  .string()
  .trim()
  .toLowerCase()
  .max(235)
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/)
export function proof(agency: string, domain: string, secret: string) {
  return (
    "darklabs-verification=" +
    createHmac("sha256", secret)
      .update(JSON.stringify(["dns", agency, domain]))
      .digest("base64url")
  )
}
export async function portal(domain: string | null) {
  if (!domain) return null
  const parsed = domainName.safeParse(domain)
  if (!parsed.success) return null
  return withAdmin(async (tx) => {
    const {
      rows: [agency],
    } = await tx.query(
      "select id,name,logo_url,brand_color,domain from agencies where lower(domain)=$1 and domain_verified",
      [parsed.data],
    )
    return agency ?? null
  })
}
