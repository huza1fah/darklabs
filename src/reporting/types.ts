/** All monetary amounts are GBP minor units. All dates use UTC. */
export type Scope = {
  agencyId: string
  clientId?: string
  storeId?: string
  start: string
  end: string
}

export type Totals = {
  sales: number
  orders: number
  profit: number | null
  refunds: number
  fees: number | null
  costs: number | null
  shipping: number
  packaging: number
  advertising: number
  expensesRecorded: number
  aov: number | null
  attention: number
  reconciled: number
  costed: number
  withFees: number
  lastSyncedAt: string | null
}

export type Change = Record<
  "sales" | "orders" | "profit" | "refunds" | "fees" | "costs" | "aov",
  number | null
>

export type Daily = {
  date: string
  sales: number
  orders: number
  profit: number | null
  refunds: number
  aov: number | null
  previousSales: number
  previousOrders: number
  previousProfit: number | null
  previousAov: number | null
  byClient: Record<string, number>
  byStore: Record<string, number>
}

export type Segment = Totals & {
  id: string
  name: string
  previous: Totals
  change: Change
}

export type Product = {
  sku: string
  title: string
  clientId: string
  storeId: string
  sales: number
  units: number
  orders: number
  stock: number | null
  price: number | null
  unitCost: number | null
  allocatedSales: number
  profit: number | null
  expensesRecorded: number
}

export type Dashboard = {
  totals: Totals
  previous: Totals
  change: Change
  daily: Daily[]
  perClient: Segment[]
  perStore: (Segment & { clientId: string })[]
  products: Product[]
}

export type AssistantTool = "performance" | "changes" | "tasks" | "draft"
export type ExportKind = "summary" | "orders" | "products"
