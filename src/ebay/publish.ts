import { isDeepStrictEqual } from "node:util"
import { restrictToStore, type Tx } from "../db"
import { check, type Access } from "../lib/server"
import { config, grant, open, read, request, seal, restrictGrant, type Store } from "./protocol"
import { normaliseListing } from "./normalise"
import { z } from "zod"

type Edit = {
  sku: string
  before: {
    title: string
    description: string | null
    condition: string | null
    aspects: Record<string, string[]> | null
  }
  after: { title: string; description: string }
}
const fields = [
  "availability",
  "condition",
  "conditionDescription",
  "conditionDescriptors",
  "packageWeightAndSize",
  "product",
]
// This API replaces an entire record. Never reconstruct the payload from our
// reduced dashboard projection or send a draft over a newer product revision.
export function replacement(raw: unknown, edit: Edit) {
  const record = z
    .object({
      sku: z.string(),
      locale: z.string().optional(),
      product: z.object({ title: z.string() }).passthrough(),
      inventoryItemGroupKeys: z.array(z.string()).optional(),
      groupIds: z.array(z.string()).optional(),
    })
    .passthrough()
    .parse(raw)
  check(
    record.sku === edit.sku && !record.inventoryItemGroupKeys?.length && !record.groupIds?.length,
    "Only individual inventory items can be published here. Review group listings on eBay.",
    409,
  )
  check(
    Object.keys(record).every((k) =>
      [...fields, "sku", "locale", "inventoryItemGroupKeys", "groupIds"].includes(k),
    ),
    "This item has unsupported fields. Review it on eBay.",
    409,
  )
  const { title, description, condition, aspects } = normaliseListing(record)
  check(
    isDeepStrictEqual({ title, description, condition, aspects }, edit.before),
    "This listing changed on eBay after the edit was approved. The new version arrives here within 45 minutes. Compare the two then, and ask for approval again.",
    409,
  )
  const lang = record.locale?.replace("_", "-")
  check(
    lang && /^[a-z]{2}-[A-Z]{2}$/.test(lang),
    "Check this item’s language on eBay before publishing.",
    409,
  )
  const product = { ...record.product, title: edit.after.title, description: edit.after.description }
  return {
    lang,
    body: {
      ...Object.fromEntries(fields.filter((k) => record[k] !== undefined).map((k) => [k, record[k]])),
      product,
    },
  }
}

// The caller checks the current client approval, locks the proposal and holds
// the membership lock. Serialize reconnect, token rotation and inventory sync.
export async function publishListing(tx: Tx, ctx: Access, edit: Edit): Promise<void> {
  const { agencyId, clientId, storeId } = ctx
  check(ctx.staff && clientId && storeId)
  check(
    edit.sku !== "." && edit.sku !== ".." && edit.sku.length > 0 && !/[\p{Cc}]/u.test(edit.sku),
    "Review this SKU on eBay.",
    409,
  )
  const { api, env } = config()
  const shop: Store = { agency_id: agencyId, client_id: clientId, store_id: storeId }
  await restrictToStore(tx, agencyId, clientId, storeId)
  const {
    rows: [connection],
  } = await tx.query(
    `select c.tokens from connections c join stores s on s.id=c.store_id
    where s.id=$1 and s.status='connected' and s.can_publish and split_part(s.seller_id,':',1)=$2 for update of s,c`,
    [storeId, env],
  )
  check(connection, "The seller needs to reconnect with publishing enabled.", 409)
  check(
    !(
      await tx.query(
        "select 1 from sync_history where store_id=$1 and kind='listings' and status='running' and started_at>now()-interval '30 minutes'",
        [storeId],
      )
    ).rowCount,
    "Inventory is syncing. Try again after it finishes.",
    409,
  )
  const auth = open(shop, connection.tokens)
  check(auth.publishing, "Reconnect with inventory publishing enabled.", 409)
  if (auth.expires < Date.now() + 90000) {
    const result = await grant({ grant_type: "refresh_token", refresh_token: auth.refresh })
    restrictGrant(auth, result.scope)
    check(auth.publishing, "Reconnect with inventory publishing enabled.", 409)
    auth.access = result.access_token
    auth.expires = Date.now() + 1000 * result.expires_in
    auth.refresh = result.refresh_token ?? auth.refresh
    await tx.query("update connections set tokens=$2 where store_id=$1", [storeId, seal(shop, auth)])
  }
  const url = new URL("/sell/inventory/v1/inventory_item/" + encodeURIComponent(edit.sku), api)
  const { lang, body } = replacement(await read(url, auth.access), edit)
  check(
    (
      await tx.query("update listings set title=$3,description=$4 where store_id=$1 and sku=$2", [
        storeId,
        edit.sku,
        edit.after.title,
        edit.after.description,
      ])
    ).rowCount === 1,
    "Inventory changed. Refresh the page.",
    409,
  )
  await request(url, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + auth.access,
      "Content-Language": lang,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  })
  await tx.query("SET LOCAL ROLE darklabs_member")
}
