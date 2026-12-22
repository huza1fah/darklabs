import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { closeDb, withAdmin, withStore, withUser } from "../db"
import { access } from "../lib/server"
import { advertising, parseAdvertising, type AdvertisingData } from "./advertising"
import { advertisingFee, saveAdvertisingFees } from "./advertising-finance"

const store = { agency_id: "a", client_id: "c", store_id: "s" }
const gbp = (value: string) => ({ value, currency: "GBP" })
const charge = {
  bookingEntry: "DEBIT",
  transactionType: "NON_SALE_CHARGE",
  feeType: "AD_FEE",
  amount: gbp("1.30"),
  transactionId: "ad",
}
const sale = {
  bookingEntry: "CREDIT",
  transactionType: "SALE",
  transactionId: "tx",
  amount: gbp("94.99"),
  totalFeeAmount: gbp("5.00"),
  orderLineItems: [
    {
      marketplaceFees: [
        { feeType: "AD_FEE", amount: gbp("2.00") },
        { feeType: "FINAL_VALUE_FEE", amount: gbp("3.00") },
      ],
    },
  ],
}
const csvHeader = "date,campaign,spend_gbp,promoted_sales_gbp\n"
const day = "2023-08-02"
const payload = { action: "add", campaign: "Summer", day, spend: "6.00", sales: "25.00" }
function run(q: URLSearchParams | Record<string, unknown>, user = "admin", clientId = "c", storeId = "s") {
  return withUser(user, async (tx) => {
    const ctx = await access(tx, { id: user, name: user, email: user + "@ad.test" }, "a", clientId, storeId)
    return advertising(tx, ctx, q instanceof URLSearchParams ? q : { agencyId: "a", clientId, storeId, ...q })
  })
}
const report = (when = day, user = "admin") =>
  run(new URLSearchParams({ start: when, end: when }), user) as Promise<AdvertisingData>
before(async () => {
  delete process.env.DATABASE_URL
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  await withAdmin(async (tx) => {
    await tx.query(`insert into agencies(id,name) values ('a','A'),('b','B')`)
    await tx.query(`insert into clients(agency_id,id,name) values('a','c','C'),('a','d','D'),('b','x','X')`)
    await tx.query(
      `insert into "user"(id,name,email) select r,r,r||'@ad.test' from unnest(array['admin','owner','viewer','operator','outside']) r`,
    )
    await tx.query(`insert into memberships(agency_id,client_id,user_id,role) values
       ('a',null,'admin','admin'),('a','c','owner','owner'),('a','c','viewer','viewer'),
       ('a','c','operator','operator'),('b',null,'outside','admin')`)
    await tx.query(`insert into stores(agency_id,client_id,id,name,status,last_synced_at) values
       ('a','c','s','Store','connected',now()),('a','d','t','Other','connected',now()),('b','x','y','Cross','connected',now())`)
    await tx.query(`insert into orders(id,agency_id,client_id,store_id,order_ref,total,fee,cost,status,ordered_at,reconciled_at) values
      ('o','a','c','s','O',10000,500,3000,'shipped','2023-08-02T23:59:59Z',now()),
      ('z','a','c','s','Z',99999,0,0,'cancelled','2023-08-02T07:00:00Z',now()),
      ('old','a','c','s','OLD',9900,null,null,'shipped','2023-08-03T00:00:00Z',null),
      ('n','a','d','t','N',50000,0,0,'shipped','2023-08-02T00:00:00Z',now())`)
    await tx.query(`insert into order_items(agency_id,client_id,store_id,order_id,promoted,quantity,title,amount) values
      ('a','c','s','o',true,1,'Promoted',2250),('a','c','s','o',false,1,'Organic',6750),
      ('a','c','s','old',null,1,'Legacy',9900)`)
    await tx.query(`insert into finance_transactions(agency_id,client_id,store_id,transaction_id,order_ref,kind,amount,fee,occurred_at)
      values ('a','c','s','tx','O','SALE',10000,500,'2023-08-03T00:00:00Z'),
             ('a','c','s','ad',null,'NON_SALE_CHARGE',-130,null,'2023-08-02T15:20:00Z')`)
  })
  await withStore("a", "c", "s", async (tx) => {
    await saveAdvertisingFees(tx, store, [sale, charge])
    await saveAdvertisingFees(tx, store, [sale, charge])
  })
})
after(closeDb)

test("typed GBP fee components and standalone debit/credit signs, no memo guessing", () => {
  assert.equal(advertisingFee(sale), 200)
  assert.equal(advertisingFee({ ...sale, transactionType: "REFUND", bookingEntry: "DEBIT" }), -200)
  assert.equal(advertisingFee(charge), 130)
  assert.equal(advertisingFee({ ...charge, bookingEntry: "CREDIT" }), -130)
  assert.equal(advertisingFee({ ...charge, feeType: "OTHER", transactionMemo: "Promoted Listings" }), 0)
  assert.equal(advertisingFee({ ...sale, totalFeeAmount: gbp("5.10") }), null)
  assert.equal(advertisingFee({ ...charge, amount: { currency: "EUR", value: "9" } }), null)
})

test("UTF-8 CSV handles quoted names, rejects duplicate or malformed records", () => {
  assert.deepEqual(parseAdvertising("\uFEFF" + csvHeader + '2023-08-02,"Ad, ""Gold""",£33.5,2\r\n'), [
    { day, campaign: 'Ad, "Gold"', spend: 3350, promoted_sales: 200 },
  ])
  for (const row of [
    "bad,advert,5,2",
    "2023-08-02,A,-2,3",
    "2023-08-02,=X,2,1",
    "2023-08-02,A,2,0.004",
    "2023-08-02,A,2,1\n2023-08-02,a,3,4",
    '2023-08-02,"a,3,4',
  ]) {
    assert.throws(() => parseAdvertising(csvHeader + row))
  }
})

test("mixed item weights balance gross, anonymous charges use ledger dates, embedded ad fees are deducted once", async () => {
  const { totals } = await report()
  assert.equal(totals.sales, 10000)
  assert.equal(totals.promoted, 2500)
  assert.equal(totals.organic, 7500)
  assert.equal(totals.spend, 330)
  assert.equal(totals.profit, 6370)
  assert.equal(totals.roas, 2500 / 330)
  const legacy = (await report("2023-08-03")).totals
  assert.equal(legacy.unattributed, 9900)
  assert.equal(legacy.organic, 0)
  assert.equal(legacy.profit, null)
  assert.equal(legacy.spend, null)
})

test("campaign import is idempotent, atomic and staff-only. RLS isolates stores and viewers", async () => {
  for (const uid of ["owner", "viewer", "outside"]) await assert.rejects(run(payload, uid))
  await assert.rejects(run(payload, "operator", "d", "t"))
  await assert.rejects(run({ ...payload, storeId: "t" }))
  await run(payload, "operator")
  await run(payload)
  await assert.rejects(
    run({ action: "import", csv: csvHeader + "2023-08-02,Autumn,5,1\n2023-08-02,SUMMER,25,2" }),
    /differ/,
  )
  const result = await report(day, "owner")
  assert.equal(result.entryCount, 1)
  assert.equal(result.totals.spend, 600)
  assert.equal(result.totals.profit, 6100)
  for (const uid of ["viewer", "outside"]) {
    await assert.rejects(report(day, uid))
    assert.equal((await withUser(uid, (tx) => tx.query("select * from advertising_campaigns"))).rowCount, 0)
  }
  await assert.rejects(
    withUser("owner", (tx) =>
      tx.query(`insert into advertising_campaigns(agency_id,client_id,store_id,day,campaign,spend,promoted_sales)
    values ('a','c','s','2023-08-02','forbidden',20,20)`),
    ),
    { code: "42501" },
  )
})

test("campaign totals prevent double subtraction, overlaps need a complete day, no-sales flags are explicit", async () => {
  await withAdmin((tx) =>
    tx.query(
      "insert into order_expenses(id,agency_id,client_id,store_id,shipping,packaging,advertising) values('o','a','c','s',0,0,600)",
    ),
  )
  const before = await report()
  assert.equal(before.totals.profit, 6100)
  const record = before.entries[0]
  await run({ action: "remove", ...record })
  assert.equal((await report()).totals.profit, null)
  await run({ action: "import", csv: csvHeader + "2023-08-02,Summer,5,25\n2023-08-02,Trial,1,0" })
  const result = await report()
  assert.equal(result.wasted, 100)
  assert.equal(result.wasteCount, 1)
  assert.equal(result.totals.profit, 6100)
  await run({ ...payload, replace: true, sales: "200" })
  assert.equal((await report()).totals.roas, null)
})
