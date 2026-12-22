// Synthetic fixtures only. Prices and costs are in pence.
type Item = readonly [sku: string, title: string, price: number, unitCost: number, stock: number]
export type SampleShop = {
  agency: string
  client: string
  store: string
  name: string
  colour: string
  contact: string
  orders: number
  items: Item[]
  offline?: boolean
}

export const shops: SampleShop[] = [
  {
    agency: "darklabs",
    client: "form",
    store: "forma-uk",
    name: "Forma Studio",
    colour: "#6455e9",
    contact: "owner@darklabs.test",
    orders: 630,
    items: [
      ["FS-LM-01", "Luna ceramic table lamp", 7495, 3750, 32],
      ["FS-TR-08", "Travertine catchall tray", 3950, 2190, 76],
      ["FS-MR-20", "Arco oak wall mirror", 8950, 4690, 19],
      ["FS-VS-12", "Sandstone fluted vase", 3495, 1840, 93],
      ["FS-CK-04", "Stoneware mug set of four", 4200, 2020, 11],
      ["FS-CS-07", "Washed linen cushion pair", 4950, 2650, 8],
    ],
  },
  {
    agency: "darklabs",
    client: "north",
    store: "north-uk",
    name: "North & Co.",
    colour: "#0d9488",
    contact: "hello@north.example",
    orders: 529,
    items: [
      ["NC-PK-22", "Summit 22L daypack", 6495, 3495, 16],
      ["NC-JK-03", "Packable trail jacket", 5500, 3050, 40],
      ["NC-BT-75", "Insulated water bottle 750ml", 2395, 1050, 61],
      ["NC-FL-01", "Half-zip fleece in moss", 5200, 2830, 21],
      ["NC-HT-06", "Ribbed merino beanie", 2495, 1210, 34],
      ["NC-CB-08", "Waxed canvas crossbody bag", 4550, 2560, 15],
    ],
  },
  {
    agency: "darklabs",
    client: "orbit",
    store: "orbit-uk",
    name: "Orbit Supply",
    colour: "#ed873a",
    contact: "sales@orbit.example",
    orders: 341,
    offline: true,
    items: [
      ["OS-DS-14", "Aluminium laptop stand", 4499, 2295, 51],
      ["OS-CH-65", "65W dual USB-C charger", 3295, 1510, 75],
      ["OS-KB-67", "Compact mechanical keyboard", 7995, 4360, 4],
      ["OS-HB-08", "8-in-1 USB-C travel hub", 4999, 2650, 12],
      ["OS-MS-01", "Wireless silent mouse", 2995, 1330, 33],
      ["OS-PD-80", "Felt desk mat in charcoal", 2299, 1080, 92],
    ],
  },
  {
    agency: "harbour",
    client: "sail",
    store: "sail-uk",
    name: "Sail Outfitters",
    colour: "#136e85",
    contact: "sales@sail.example",
    orders: 15,
    items: [["SA-RP-20", "20m braided mooring line", 3499, 1395, 84]],
  },
]

/** Listings for stores that are connected while the demo is running. None of them has a unit cost yet. */
export const catalogues: Item[][] = [
  [
    ["HW-AP-02", "Linen apron in oat", 3400, 1490, 27],
    ["HW-SB-31", "Olive wood serving board", 4250, 2180, 18],
    ["HW-CN-06", "Beeswax candle pair", 1895, 720, 64],
    ["HW-TH-12", "Heather wool throw", 6900, 3650, 9],
    ["HW-PD-26", "Enamel pie dish 26cm", 2250, 980, 41],
  ],
  [
    ["GD-WC-15", "Copper watering can 1.5L", 4495, 2260, 22],
    ["GD-PL-03", "Terracotta planter set", 3650, 1740, 35],
    ["GD-SC-08", "Bypass secateurs", 2895, 1210, 12],
    ["GD-TW-10", "Jute garden twine 100m", 895, 260, 120],
    ["GD-KN-01", "Folding garden kneeler", 3995, 1980, 16],
  ],
  [
    ["ST-NB-05", "Dot grid notebook A5", 1450, 480, 88],
    ["ST-PN-14", "Brass ballpoint pen", 3200, 1360, 31],
    ["ST-DT-02", "Walnut desk tidy", 4800, 2390, 14],
    ["ST-WP-52", "Weekly planner pad", 1295, 390, 57],
    ["ST-LP-09", "Leather pencil roll", 2950, 1280, 7],
  ],
]

// Fixed seed lets integration tests compare balances across fresh demo databases.
function generator(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

const DAY = 86_400_000
export function sampleOrders(shop: SampleShop, shopIndex: number, now: Date) {
  const random = generator(6927 + shopIndex)
  const midnight = Math.floor(now.getTime() / DAY) * DAY
  const lastSync = shop.offline
    ? midnight - 2 * 3600_000
    : Math.max(midnight, now.getTime() - (shopIndex + 1) * 62_000)
  const rows = []
  let sequence = 0
  const growth = [1.18, 1.13, 1.11, 1.03][shopIndex] || 1.1
  for (let month = 0; month < 4; month++) {
    const target = Math.round(shop.orders / growth ** month)
    const weights = Array.from({ length: 30 }, (_, i) => {
      const age = month * 30 + i
      if (age === 0 && shop.offline) return 0
      const trend = 1.22 - i / 66
      const cycle = 1 + 0.18 * Math.sin(age * 1.35) + 0.11 * Math.cos(age * 0.76)
      const noise = 0.7 + random() * 0.6
      return trend * cycle * noise
    })
    const sum = weights.reduce((a, b) => a + b, 0)
    let cumulative = 0,
      allocated = 0
    for (const [i, weight] of weights.entries()) {
      cumulative += weight
      const age = month * 30 + i
      const day = midnight - age * DAY
      const count = Math.round((target * cumulative) / sum) - allocated
      allocated += count
      for (let j = 0; j < count; j++) {
        const n = ++sequence
        const [sku, title, price, unitCost] = shop.items[Math.floor(random() * shop.items.length)]
        const quantity = random() > 0.905 ? 2 : 1
        const total = price * quantity
        const refund = age > 2 && random() < 0.032 ? (random() < 0.6 ? total : Math.round(total / 3)) : 0
        const cost = age > 65 && n % 14 === 0 ? null : unitCost * quantity
        const fee = age > 65 && n % 9 === 0 ? null : Math.round((total - refund) * 0.128) + 30
        const ordered = day + Math.floor(random() * Math.min(DAY, lastSync - day))
        const status =
          refund === total
            ? "refunded"
            : age === 1 && shopIndex === 1 && j === 1
              ? "awaiting_dispatch"
              : age === Number(Boolean(shop.offline)) && j < (shopIndex === 0 ? 4 : 2)
                ? "awaiting_dispatch"
                : "shipped"
        const ref = `${22 + shopIndex}-${80510 + Math.floor(n / 500)}-${81650 - n}`
        rows.push({
          id: "sample-" + ref,
          ref,
          sku,
          title,
          quantity,
          total,
          refund,
          fee,
          cost,
          status,
          ordered: new Date(ordered).toISOString(),
          reconciled:
            fee === null || cost === null
              ? null
              : new Date(Math.min(ordered + 60 * 60 * 1000, lastSync)).toISOString(),
          attention: status === "awaiting_dispatch",
        })
      }
    }
  }
  return { rows, lastSync: new Date(lastSync).toISOString() }
}
export type SampleOrder = ReturnType<typeof sampleOrders>["rows"][number]
