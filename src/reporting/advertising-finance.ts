import { z } from "zod"
import type { Tx } from "../db"
import type { Store } from "../ebay/protocol"
import { pennies } from "../ebay/normalise"

// getTransactions has two distinct representations. Fees on a SALE / REFUND
// are already part of totalFeeAmount. A NON_SALE_CHARGE is a separate debit
// or credit. Never parse localised transactionMemo text or keep raw payloads.
// https://developer.ebay.com/api-docs/master/sell/finances/openapi/3/sell_finances_v1_oas3.json
const money = z.object({ currency: z.string(), value: z.string() })
const transaction = z.object({
  transactionType: z.enum(["SALE", "REFUND", "NON_SALE_CHARGE"]),
  bookingEntry: z.enum(["CREDIT", "DEBIT"]),
  feeType: z.string().optional(),
  amount: money,
  totalFeeAmount: money.optional(),
  orderLineItems: z
    .array(
      z.object({
        marketplaceFees: z.array(z.object({ feeType: z.string(), amount: money })).optional(),
      }),
    )
    .optional(),
})
const adType = (type: string) => type === "AD_FEE" || type.startsWith("AD_FEE_")

export function advertisingFee(raw: unknown): number | null {
  const result = transaction.safeParse(raw)
  if (!result.success) return null
  const t = result.data
  try {
    if (t.transactionType === "NON_SALE_CHARGE") {
      if (!t.feeType) return null
      return adType(t.feeType) ? pennies(t.amount) * (t.bookingEntry === "DEBIT" ? 1 : -1) : 0
    }
    if (!t.totalFeeAmount) return null
    const total = pennies(t.totalFeeAmount)
    const fees = t.orderLineItems?.flatMap((line) => line.marketplaceFees ?? []) ?? []
    let known = 0,
      advertising = 0
    for (const fee of fees) {
      const amount = pennies(fee.amount)
      known += amount
      if (adType(fee.feeType)) advertising += amount
    }
    if (known !== total) return null
    return advertising === 0 ? 0 : advertising * (t.bookingEntry === "CREDIT" ? 1 : -1)
  } catch {
    // Optional breakdowns must not interrupt the primary finance import.
    return null
  }
}

export async function saveAdvertisingFees(tx: Tx, store: Store, rows: unknown[]) {
  const fees = rows.flatMap((raw) => {
    const parsed = z
      .object({ transactionId: z.string(), transactionType: z.enum(["SALE", "REFUND", "NON_SALE_CHARGE"]) })
      .safeParse(raw)
    return parsed.success
      ? [{ ref: parsed.data.transactionId, kind: parsed.data.transactionType, ad_fee: advertisingFee(raw) }]
      : []
  })
  if (!fees.length) return
  await tx.query(
    `update finance_transactions f set ad_fee=i.ad_fee
    from jsonb_to_recordset($4::jsonb) i(ref text,kind text,ad_fee integer)
    where f.agency_id=$1 and f.client_id=$2 and f.store_id=$3
      and f.transaction_id=i.ref and f.kind=i.kind and f.ad_fee is distinct from i.ad_fee`,
    [store.agency_id, store.client_id, store.store_id, JSON.stringify(fees)],
  )
}

/** Sample orders have a single line. Attribute a share of their existing fees
 * without changing the sales, reconciliation or expense ledger. */
export async function seedAdvertising(tx: Tx) {
  await tx.query(`update order_items i set promoted=right(i.order_id,1) in ('0','1','5','8')
    from stores s where i.store_id=s.id and s.seller_id='sample-'||s.id and i.order_id like 'sample-%'`)
  await tx.query(`update finance_transactions f set ad_fee=
     case when i.promoted then round(f.fee*0.44)::int else 0 end
     from order_items i join stores s on s.id=i.store_id
     where s.seller_id='sample-'||s.id and i.order_id like 'sample-%'
       and f.store_id=s.id and (f.transaction_id=i.order_id or f.transaction_id=i.order_id||'-refund')`)
  await tx.query(`insert into advertising_campaigns(agency_id,client_id,store_id,day,campaign,spend,promoted_sales)
    select f.agency_id,f.client_id,f.store_id,(f.occurred_at at time zone 'UTC')::date,
      case when f.client_id='form' then 'Home essentials' when f.client_id='north' then 'Trail collection'
      when f.client_id='orbit' then 'Desk accessories' else 'Boat accessories' end,
      sum(f.ad_fee),sum(f.amount)
    from finance_transactions f join order_items i on i.order_id=f.transaction_id and i.store_id=f.store_id
    where f.kind='SALE' and f.transaction_id like 'sample-%' and i.promoted and f.ad_fee is not null
    group by f.agency_id,f.client_id,f.store_id,(f.occurred_at at time zone 'UTC')::date`)
  await tx.query(`insert into advertising_campaigns(agency_id,client_id,store_id,day,campaign,spend,promoted_sales)
    select agency_id,client_id,store_id,day,'Broad match test',280,0 from advertising_campaigns
    where client_id='form' and campaign='Home essentials' order by day desc limit 8`)
}
