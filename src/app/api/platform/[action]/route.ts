import { isDemo, withUser } from "@/db"
import { portal } from "@/lib/portal"
import { availability } from "@/lib/availability"
import { currentUser } from "@/db/auth"
import { initDemo, access, check, failure, json, input, id, lockMemberships } from "@/lib/server"
import { invite, invitation, deliver } from "@/lib/invites"
import { ownBusiness, write } from "@/lib/write"
import { read } from "@/lib/read"
import { download } from "@/lib/download"
import { EbayError, startEbay } from "@/ebay"
import { connectSample } from "@/ebay/demo"
import { isManaged, loadManaged } from "@/ebay/managed"

export const runtime = "nodejs"
type Params = { params: Promise<{ action: string }> }
export async function GET(request: Request, { params }: Params) {
  try {
    const { action } = await params
    await initDemo()
    const query = new URL(request.url).searchParams
    const seen = new Set<string>()
    for (const [key, value] of query) {
      check(!seen.has(key) && !value.includes("\0"), "Invalid query parameter.", 400)
      seen.add(key)
    }
    if (action === "invitation") return json(await invitation(query.get("token") || ""))
    const user = await currentUser(request.headers)
    if (action === "session")
      return json({
        signedIn: !!user,
        demo: isDemo(),
        recovery: !isDemo() && !!(process.env.SMTP_URL && process.env.SMTP_FROM),
        brand: await portal(query.get("portal")),
      })
    if (!user) return json({ error: "Please sign in.", demo: isDemo() }, 401)
    if (action === "workspace" && isManaged()) await loadManaged()
    if (action === "export") return await download(user, query, request.signal)
    return await withUser(
      user.id,
      async (tx) => {
        const ctx = await access(
          tx,
          user,
          query.get("agencyId") || undefined,
          query.get("clientId") || undefined,
          query.get("storeId") || undefined,
        )
        return read(action, query, tx, ctx)
      },
      { snapshot: true },
    )
  } catch (e) {
    return failure(e)
  }
}

export async function POST(request: Request, { params }: Params) {
  try {
    const { action } = await params
    const form = await input(request)
    await initDemo()
    const user = await currentUser(request.headers)
    if (action === "accept") return json(await invitation(id.parse(form.token), form, user))
    check(user, "Please sign in.", 401)
    if (isManaged()) await loadManaged()
    const agencyId = id.parse(form.agencyId)
    if (action === "own-business") return json(await ownBusiness(user.id, agencyId, form))
    const client = form.clientId ? id.parse(form.clientId) : undefined
    if (action === "demo-connect" && isDemo()) {
      const storeId = form.storeId ? id.parse(form.storeId) : undefined
      const { storeId: store, imported } = await connectSample(user.id, {
        agencyId,
        clientId: id.parse(client),
        storeId,
      })
      void imported.catch((e) =>
        console.error("Sample import stopped", e instanceof Error ? e.name : "error"),
      )
      return json({ ok: true, storeId: store })
    }
    if (action === "connect") {
      const storeId = form.storeId ? id.parse(form.storeId) : undefined
      await withUser(
        user.id,
        async (tx) => {
          const ctx = await access(tx, user, agencyId, id.parse(client), storeId)
          if (ctx.role === "admin") {
            const owner = await tx.query(
              `select 1 from memberships m join clients c on c.agency_id=m.agency_id and c.id=m.client_id
               where m.agency_id=$1 and m.client_id=$2 and m.user_id=$3 and m.role='owner' and c.business_confirmed`,
              [agencyId, client, user.id],
            )
            check(owner.rowCount)
          } else check(ctx.role === "owner")
        },
        { snapshot: true },
      )
      check(!isDemo(), "Connecting a live eBay store requires the configured server.", 409)
      check(!availability().portalOnly, "eBay connections are unavailable on this portal.", 409)
      return json({
        url: await startEbay(user.id, id.parse(client), storeId),
      })
    }
    const result = await withUser(user.id, async (tx) => {
      if (["invite", "client", "edit-client", "remove", "revoke", "task"].includes(action)) {
        await lockMemberships(tx, agencyId)
      }
      const ctx = await access(tx, user, agencyId, client)
      if (action === "invite" || action === "client")
        return { link: await invite(tx, ctx, form, action === "client"), ctx }
      await write(action, form, tx, ctx)
      return null
    })
    if (result) return json(await deliver(result.link, result.ctx))
    return json({ ok: true })
  } catch (e) {
    if (e instanceof EbayError) return json({ error: e.message }, e.status)
    return failure(e)
  }
}
