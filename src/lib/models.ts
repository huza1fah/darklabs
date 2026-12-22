import type { Dashboard } from "@/reporting/types"
export type Role = "admin" | "operator" | "owner" | "viewer"
export type User = { id: string; name: string; email: string }
export type Branding = {
  weeklyDrafts?: boolean
  support?: string
  legal?: string
  favicon?: string
  reportTemplate?: string
  inviteTemplate?: string
  assistant?: boolean
  storeLimit?: number
}
export type Agency = {
  id: string
  name: string
  logo_url: string | null
  brand_color: string
  branding: Branding
  domain: string | null
  domain_verified: boolean
}
export type Portal = Pick<Agency, "id" | "name" | "brand_color" | "logo_url" | "domain">
export type Client = {
  id: string
  name: string
  contact_email: string | null
  avatar_color: string
  business_confirmed: boolean
}
export type Store = {
  can_publish: boolean
  can_analyse: boolean
  id: string
  client_id: string
  name: string
  status: "pending" | "connected" | "reconnect" | "importing"
  progress: number
  last_synced_at: string | null
}
export type Feed = {
  store_id: string
  kind: string
  status: string
  finished_at: string | null
  retry_at: string | null
  error: string | null
}
export type Task = {
  action_key: string | null
  id: string
  client_id: string
  title: string
  description: string | null
  internal: boolean
  priority: "high" | "medium" | "low"
  due_date: string | null
  status: "todo" | "in_progress" | "done"
  assignee_id: string | null
}
export type Report = {
  id: string
  client_id: string
  title: string
  body: string
  published: boolean
  period_start: string
  period_end: string
  created_at: string
}
export type Note = {
  id: string
  client_id: string
  author_id: string
  body: string
  internal: boolean
  created_at: string
}
export type Member = {
  id: string
  user_id: string
  role: Role
  name: string
  email: string
  client_id: string | null
}
export type Invitation = {
  id: string
  email: string
  client_id: string | null
  role: Role
  expires_at: string
}
export type Order = {
  id: string
  order_ref: string
  client_id: string
  store_id: string
  status: string
  needs_attention: boolean
  ordered_at: string
  total: number
  refund: number
  cost: number | null
  fee: number | null
  reconciled_at: string | null
  shipping: number | null
  packaging: number | null
  advertising: number | null
  version: number
  profit: number | null
  items: { sku: string | null; title: string; quantity: number; amount: number }[]
}
export type Workspace = {
  notices: { id: string; client_id: string; summary: string; created_at: string }[]
  actions: import("./action-task").Signal[]
  /** Listing edits somebody has to act on: the client approves them, then the agency puts them on eBay. */
  edits: { client_id: string; pending: number; approved: number }[]
  user: User
  role: Role
  agency: Agency
  agencies: { id: string; name: string }[]
  clients: Client[]
  stores: Store[]
  tasks: Task[]
  reports: Report[]
  notes: Note[]
  people: Member[]
  invitations: Invitation[]
  demo: boolean
  ebay: boolean
  ebaySetup: boolean
  financeConfigured: boolean
  internalClients: boolean
  portalOnly: boolean
  canInvite: boolean
  mailEnabled: boolean
  mailSetup: boolean
  emailVerified: boolean
  clientId?: string
  storeId?: string
  dashboard: Dashboard | null
  feeds: Feed[]
}
export const personas = {
  admin: "Alex Morgan",
  operator: "Jamie Lee",
  owner: "Sam Taylor",
  viewer: "Ella Walker",
  other: "Robin Khan",
}
export const roles = {
  admin: "Agency admin",
  operator: "Operator",
  owner: "Client owner",
  viewer: "Client viewer",
  other: "Second agency",
}
export type Persona = keyof typeof personas
export const today = () => new Date().toISOString().slice(0, 10)
export const dateBefore = (days: number) =>
  new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10)
