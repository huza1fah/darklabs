import { z } from "zod"
import { EbayError, hash } from "./protocol"

const text = z.string().min(1)
const time = z.iso.datetime({ offset: true })
const money = z.object({ currency: text, value: text })
const positive = z.number().int().positive()

/** Exact GBP minor units. Reject malformed amounts and cross-currency summation. */
export function pennies({ value, currency }: z.infer<typeof money>) {
  if (currency !== "GBP") throw new EbayError("This import includes a currency other than GBP.", 422)
  const parts = /^(\d+)(?:\.(\d{1,2})0*)?$/.exec(value)
  const amount = parts && Number(parts[1]) * 100 + Number((parts[2] || "").padEnd(2, "0"))
  if (amount === null || !Number.isSafeInteger(amount) || amount > 2_147_483_647) {
    throw new EbayError("eBay returned an unsupported GBP amount.", 422)
  }
  return amount
}

const refund = z.object({
  amount: money.optional(),
  refundId: text.optional(),
  refundDate: time.optional(),
  refundReferenceId: text.optional(),
  refundStatus: text.optional(),
})
const orderSchema = z.object({
  orderId: text,
  creationDate: time,
  orderFulfillmentStatus: text,
  orderPaymentStatus: text,
  cancelStatus: z.object({ cancelState: text.optional() }).optional(),
  pricingSummary: z.object({ total: money }),
  paymentSummary: z.object({ refunds: refund.array().optional() }).optional(),
  lineItems: z
    .array(
      z.object({
        title: text,
        sku: z.string().optional(),
        properties: z.object({ soldViaAdCampaign: z.boolean().optional() }).nullish(),
        lineItemFulfillmentStatus: z.string().optional(),
        lineItemFulfillmentInstructions: z.object({ shipByDate: time.optional() }).nullish(),
        quantity: positive,
        lineItemCost: money,
        refunds: refund.array().optional(),
      }),
    )
    .min(1),
})

export function normaliseOrder(raw: unknown) {
  const order = orderSchema.parse(raw)
  const total = pennies(order.pricingSummary.total)
  const paid = order.orderPaymentStatus
  const cancelled = order.cancelStatus?.cancelState === "CANCELED"
  const top = order.paymentSummary?.refunds ?? []
  const lines = order.lineItems.flatMap((item) => item.refunds ?? [])
  const issued = (r: z.infer<typeof refund>) =>
    r.refundStatus === "REFUNDED" || (!r.refundStatus && !!r.refundDate)
  // paymentSummary is authoritative when available. A single refund may
  // also appear split across more than one line item.
  const completed = top.some(issued) ? top.filter(issued) : lines.filter(issued)
  const refunded = completed.reduce((sum, row) => sum + pennies(money.parse(row.amount)), 0)
  if (!cancelled && (refunded > total || (paid === "PARTIALLY_REFUNDED" && !refunded))) {
    throw new EbayError("An eBay refund requires review before import.", 422)
  }
  const refundAmount = paid === "FULLY_REFUNDED" ? total : refunded
  const status = cancelled
    ? "cancelled"
    : ["FAILED", "PENDING", "UNPAID"].includes(paid)
      ? "unpaid"
      : refundAmount === total && total > 0
        ? "refunded"
        : !["PAID", "PARTIALLY_REFUNDED"].includes(paid) ||
            order.cancelStatus?.cancelState === "CANCEL_REQUESTED"
          ? "disputed"
          : order.orderFulfillmentStatus === "FULFILLED"
            ? "shipped"
            : "awaiting_dispatch"
  const row = {
    ship_by:
      status !== "awaiting_dispatch"
        ? null
        : (order.lineItems
            .flatMap((i) =>
              i.lineItemFulfillmentStatus !== "FULFILLED" && i.lineItemFulfillmentInstructions?.shipByDate
                ? [i.lineItemFulfillmentInstructions.shipByDate]
                : [],
            )
            .sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null),
    order_ref: order.orderId,
    ordered_at: order.creationDate,
    status,
    total,
    refund: refundAmount,
    needs_attention:
      status === "awaiting_dispatch" ||
      status === "disputed" ||
      top.some((r) => r.refundStatus === "PENDING" || r.refundStatus === "FAILED"),
    items: order.lineItems.map((item) => ({
      promoted: item.properties?.soldViaAdCampaign === true,
      sku: item.sku || null,
      title: item.title,
      quantity: item.quantity,
      amount: pennies(item.lineItemCost),
    })),
  }
  return { ...row, import_hash: hash(JSON.stringify(row)) }
}

const listingSchema = z.object({
  sku: text,
  product: z
    .object({
      title: z.string().optional(),
      description: z.string().nullish(),
      aspects: z.record(z.string(), z.array(z.string())).nullish(),
    })
    .optional(),
  condition: z.string().nullish(),
  availability: z
    .object({
      shipToLocationAvailability: z
        .object({ quantity: z.number().int().nonnegative().optional() })
        .optional(),
    })
    .optional(),
})
export function normaliseListing(raw: unknown) {
  const item = listingSchema.parse(raw)
  return {
    sku: item.sku,
    title: item.product?.title || item.sku,
    description: item.product?.description ?? null,
    aspects: item.product?.aspects ?? null,
    condition: item.condition ?? null,
    stock: item.availability?.shipToLocationAvailability?.quantity ?? null,
  }
}

const financeSchema = z.object({
  transactionId: text,
  transactionType: text,
  transactionDate: time,
  orderId: text.optional(),
  amount: money,
  bookingEntry: z.enum(["CREDIT", "DEBIT"]),
  totalFeeAmount: money.optional(),
})
export function normaliseFinance(raw: unknown) {
  const entry = financeSchema.parse(raw)
  const sign = entry.bookingEntry === "CREDIT" ? 1 : -1
  // eBay gives the net seller posting. Reconstruct the gross order amount
  // to compare like-for-like against the fulfilment record before reconciliation.
  const fee = entry.totalFeeAmount ? sign * pennies(entry.totalFeeAmount) : null
  return {
    transaction_id: entry.transactionId,
    kind: entry.transactionType,
    order_ref: entry.orderId ?? null,
    amount: sign * pennies(entry.amount) + (fee ?? 0),
    fee,
    occurred_at: entry.transactionDate,
  }
}
