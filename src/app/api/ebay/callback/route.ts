import { currentUser } from "@/db/auth"
import { isDemo } from "@/db"
import { finishEbay, EbayError } from "@/ebay"
import { origin } from "@/lib/server"
import { isManaged, loadManaged } from "@/ebay/managed"
export async function GET(r: Request) {
  const url = new URL("/", origin())
  try {
    const user = await currentUser(r.headers)
    if (!user || isDemo()) throw new Error()
    if (isManaged()) await loadManaged()
    const { agencyId, clientId, storeId } = await finishEbay(user.id, new URL(r.url).searchParams)
    url.searchParams.set("agencyId", agencyId)
    url.searchParams.set("clientId", clientId)
    url.searchParams.set("storeId", storeId)
    url.searchParams.set("ebay", "connected")
  } catch (e) {
    url.searchParams.set(
      "ebay",
      e instanceof EbayError ? e.message : "Connection failed. Sign in and try again.",
    )
  }
  return Response.redirect(url, 303)
}
