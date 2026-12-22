import { randomBytes } from "node:crypto"
import { z } from "zod"
import { withAdmin, type Tx } from "../db"
import { config, EbayError, ebayConfigured, grant, hash, read, scope, scopeRoot, seal } from "./protocol"

export { EbayError, ebayConfigured }
export { ebayDeletion } from "./notifications"

/** The one rule for who may connect which store. The demo's stand-in for eBay asks it too. */
export async function owner(tx: Tx, userId: string, clientId: string, storeId: string | null) {
  // A fresh authority check is required on callback too. Lock the client while
  // checking capacity to prevent two consent windows exceeding the store limit.
  const {
    rows: [client],
  } = await tx.query(
    `
    SELECT m.agency_id, a.branding FROM memberships m
    JOIN clients c ON c.id=m.client_id AND c.agency_id=m.agency_id
    JOIN agencies a ON a.id=m.agency_id
    WHERE m.user_id=$1 AND m.client_id=$2 AND m.role='owner' AND c.business_confirmed
    FOR UPDATE OF c, m`,
    [userId, clientId],
  )
  if (!client) throw new EbayError("Only the owner of a confirmed business can connect a store.", 403)

  const { rows } = await tx.query(
    "SELECT id, seller_id FROM stores WHERE agency_id=$1 AND client_id=$2 FOR UPDATE",
    [client.agency_id, clientId],
  )
  const selected = rows.find((row) => row.id === storeId)
  if (storeId !== null && !selected) throw new EbayError("Store unavailable.", 404)
  const limit = Number(client.branding?.storeLimit)
  if (storeId === null && limit > 0 && rows.length >= limit) {
    throw new EbayError("This workspace has reached its store limit.", 409)
  }
  return { agency: String(client.agency_id), seller: selected?.seller_id as string | null }
}

export async function startEbay(
  userId: string,
  clientId: string,
  storeId?: string,
  options: { analytics?: boolean; publishing?: boolean } = {},
): Promise<string> {
  if (!ebayConfigured())
    throw new EbayError("Set up PostgreSQL and eBay credentials to connect a live store.", 503)
  const { auth, id, ruName, scopes, finance } = config()
  const state = randomBytes(32).toString("base64url")
  await withAdmin(async (tx) => {
    const { agency } = await owner(tx, userId, clientId, storeId ?? null)
    await tx.query("DELETE FROM oauth_attempts WHERE expires_at < now()")
    // At most one outstanding attempt for this owner and connection target.
    await tx.query(
      "DELETE FROM oauth_attempts WHERE user_id=$1 AND client_id=$2 AND store_id IS NOT DISTINCT FROM $3",
      [userId, clientId, storeId ?? null],
    )
    await tx.query(
      `
      INSERT INTO oauth_attempts (state_hash, user_id, agency_id, client_id, store_id, expires_at,analytics,publishing)
      VALUES ($1,$2,$3,$4,$5,now() + interval '10 minutes',$6,$7)`,
      // Bind the requested scope to the one-use attempt. A later change in
      // signing settings cannot add permission to an earlier consent window.
      [
        hash(finance ? "finance:" + state : state),
        userId,
        agency,
        clientId,
        storeId ?? null,
        options.analytics === true,
        options.publishing === true,
      ],
    )
  })
  const url = new URL("/oauth2/authorize", auth)
  url.search = new URLSearchParams({
    client_id: id,
    redirect_uri: ruName,
    response_type: "code",
    scope:
      (options.publishing ? scopes.replace("/sell.inventory.readonly", "/sell.inventory") : scopes) +
      (options.analytics ? " " + scopeRoot + "/sell.analytics.readonly" : ""),
    state,
    prompt: "login",
  }).toString()
  return url.toString()
}

export async function finishEbay(
  userId: string,
  params: URLSearchParams,
): Promise<{ agencyId: string; clientId: string; storeId: string }> {
  const state = params.get("state")
  if (!state || params.getAll("state").length !== 1 || !/^[a-zA-Z0-9_-]{43}$/.test(state))
    throw new EbayError("Invalid connection attempt.")
  const attempt = await withAdmin(async (tx) => {
    const { rows } = await tx.query<{
      agency_id: string
      client_id: string
      store_id: string | null
      issued_at: string
      requested_finance: boolean
      analytics: boolean
      publishing: boolean
    }>(
      `
      DELETE FROM oauth_attempts WHERE state_hash IN ($1,$3) AND user_id=$2 AND expires_at > now()
      RETURNING agency_id,client_id,store_id,analytics,publishing,created_at::text AS issued_at,state_hash=$3 AS requested_finance`,
      [hash(state), userId, hash("finance:" + state)],
    )
    return rows[0]
  })
  if (!attempt) throw new EbayError("Connection attempt is invalid or expired. Please start again.", 403)
  const code = params.get("code")
  if (params.has("error") || !code || params.getAll("code").length !== 1 || code.length > 8192)
    throw new EbayError("eBay access was not approved.")
  await withAdmin((tx) => owner(tx, userId, attempt.client_id, attempt.store_id))
  const { api, apiz, ruName, env, finance } = config()
  const result = await grant({ grant_type: "authorization_code", code, redirect_uri: ruName })
  const refresh = result.refresh_token
  if (!refresh) throw new EbayError("eBay did not issue a refresh token. Please reconnect.", 502)

  const identity = z
    .object({ userId: z.string().min(1), username: z.string().optional() })
    .parse(await read(new URL("/commerce/identity/v1/user", apiz), result.access_token))
  // Confirm the returned grant can actually access seller data. Store no buyer details.
  await read(new URL("/sell/fulfillment/v1/order?limit=1", api), result.access_token)
  const seller = env + ":" + identity.userId
  const clientId = attempt.client_id
  const name = identity.username || "eBay store"
  return withAdmin(async (tx) => {
    const verified = await owner(tx, userId, clientId, attempt.store_id)
    if (verified.agency !== attempt.agency_id || (verified.seller && verified.seller !== seller)) {
      throw new EbayError("Reconnect using the original seller account.", 409)
    }
    let storeId = attempt.store_id
    if (storeId === null) {
      const { rows } = await tx.query<{ id: string }>(
        `
        INSERT INTO stores (agency_id,client_id,seller_id,name,status,progress)
        VALUES ($1,$2,$3,$4,'importing',0) RETURNING id`,
        [attempt.agency_id, clientId, seller, name],
      )
      storeId = rows[0].id
    } else {
      const newer = await tx.query(
        "SELECT 1 FROM connections WHERE store_id=$1 AND updated_at > $2::timestamptz",
        [storeId, attempt.issued_at],
      )
      if (newer.rowCount) throw new EbayError("The connection has changed. Please reconnect again.", 409)
      await tx.query(
        `
        UPDATE sync_history SET status='failed',finished_at=now(),error='New seller consent received.'
        WHERE store_id=$1 AND status='running'`,
        [storeId],
      )
      await tx.query(
        `
        UPDATE stores SET seller_id=$4,name=$5,status='importing',progress=0
        WHERE agency_id=$1 AND client_id=$2 AND id=$3`,
        [attempt.agency_id, clientId, storeId, seller, name],
      )
    }
    const store = { ...attempt, store_id: storeId }
    const allowed = (name: string) =>
      result.scope === undefined || result.scope.split(/\s+/).includes(scopeRoot + "/" + name)
    const analytics = attempt.analytics && allowed("sell.analytics.readonly")
    const publishing = attempt.publishing && allowed("sell.inventory")
    await tx.query("update stores set can_publish=$2,can_analyse=$3 where id=$1", [
      storeId,
      publishing,
      analytics,
    ])
    const encrypted = seal(store, {
      analytics,
      publishing,
      access: result.access_token,
      refresh,
      finance:
        finance &&
        attempt.requested_finance &&
        (result.scope === undefined || result.scope.split(/\s+/).includes(scopeRoot + "/sell.finances")),
      expires: Date.now() + result.expires_in * 1000,
    })
    await tx.query(
      `
      INSERT INTO connections (agency_id,client_id,store_id,tokens)
      VALUES ($1,$2,$3,$4) ON CONFLICT (store_id) DO UPDATE SET tokens=excluded.tokens,updated_at=clock_timestamp()
      WHERE connections.agency_id=excluded.agency_id AND connections.client_id=excluded.client_id`,
      [...scope(store), encrypted],
    )
    // The committed importing row is a durable signal to the worker's minute sweep.
    return { agencyId: attempt.agency_id, clientId, storeId }
  }).catch((err) => {
    if (err?.code === "23505")
      throw new EbayError("This seller already has a connection. Use Reconnect.", 409)
    throw err
  })
}
