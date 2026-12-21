import { ebayDeletion } from "@/ebay"
import { deletionToken, isManaged, loadManaged } from "@/ebay/managed"
import { origin } from "@/lib/server"
export async function GET(r: Request) {
  if (isManaged())
    return ebayDeletion(r, { token: deletionToken(), endpoint: new URL("/api/ebay/deletion", origin()).href })
  return ebayDeletion(r)
}
export async function POST(r: Request) {
  if (isManaged() && !(await loadManaged())) return new Response(null, { status: 503 })
  return ebayDeletion(r)
}
