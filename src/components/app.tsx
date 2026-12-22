"use client"
import { createContext, useContext } from "react"
import type { AssistantTool, Product } from "@/reporting/types"
import type { Client, Invitation, Member, Order, Persona, Report, Store, Task, Workspace } from "@/lib/models"
import type { Matter } from "@/lib/insight"
import type { HealthKind } from "@/ebay/health"
import type { ListingRow } from "@/lib/listing-review"
import type { Kind, Rule } from "@/lib/rule-types"
import type { CampaignDay } from "./dialogs/campaigns"

export type Page =
  | "Overview"
  | "Clients"
  | "Orders"
  | "Products"
  | "Listings"
  | "Profit"
  | "Advertising"
  | "Tasks"
  | "Action centre"
  | "Automations"
  | "Reports"
  | "Team"
  | "Assistant"
  | "Settings"
  | "Updates"
  | "Stores"
  | "Account health"

export type Modal =
  | { kind: "client" | "export" | "dates" | "search" | "profile" | "ebay-setup" | "mail-setup" | "roles" }
  | { kind: "cost-import"; storeId?: string }
  | { kind: "report-pdf"; clientId?: string }
  | { kind: "campaigns"; names: string[]; done: () => void }
  | { kind: "campaign-remove"; entry: CampaignDay }
  | { kind: "issue"; type: HealthKind; done: (type: HealthKind) => void }
  /** The rest of the rows wait their turn, for an owner going through several edits. */
  | { kind: "listing"; rows: ListingRow[]; ai: boolean; write?: boolean }
  | { kind: "listings"; rows: ListingRow[]; done: () => void }
  | { kind: "rule"; rule?: Rule; start: Kind }
  | { kind: "expenses"; order: Order }
  | { kind: "break-even"; product?: Product }
  | { kind: "invite"; clientId?: string }
  | { kind: "task"; status?: Task["status"] }
  | { kind: "connect"; store?: Store }
  | { kind: "nudge"; store: Store }
  | { kind: "edit-client"; client: Client }
  | { kind: "cost"; product: Product }
  | { kind: "view-task"; task: Task }
  | { kind: "order"; order: Order }
  | { kind: "report"; report?: Report; text?: string; clientId?: string }
  | { kind: "preview"; clientId: string }
  | { kind: "remove"; person: Member }
  | { kind: "revoke"; invite: Invitation }
  | { kind: "link"; url?: string; email: string; sent: boolean }

export type Scope = { agencyId: string; clientId: string; storeId: string; start: string; end: string }

export type AppState = {
  data: Workspace
  /** The scope has changed and the server's figures for it have not arrived yet. */
  partial: boolean
  staff: boolean
  /** A member of staff is looking at the client's portal. Nothing can be changed from there. */
  preview?: boolean
  scope: Scope
  page: Page
  attention: boolean
  /** A report opened from elsewhere, by id. */
  reading: string | null
  read: (id: string) => void
  route: (page: Page, scope?: Partial<Scope>, attention?: boolean) => void
  prefetch: (scope: Partial<Scope>) => void
  show: (modal: Modal | null) => void
  switchRole: (role: Persona) => void
  logout: () => void
  mutate: (action: string, body: Record<string, unknown>, message?: string) => Promise<any>
  /** Why the last change from the open dialog didn't go through. Outside a dialog this is a short message. */
  refusal: string
  busy: boolean
  reload: () => Promise<void>
  /** Why eBay sent someone back without a connection. It stays on screen until they move on. */
  ebayProblem: string
  /** Opens the guided setup again after a client set it aside. */
  resume: () => void
  /** Opens the assistant with one of its four tools already running. */
  ask: (tool: AssistantTool) => void
  asked: { tool: AssistantTool; at: number } | null
  client?: Client
  days: number
  matters: Matter[]
}

/** Said whenever staff press something in a preview that only the client could do. */
export const previewOnly = "This is a preview. Clients make changes from their own login."

export const Context = createContext<AppState | null>(null)
export const useApp = () => useContext(Context)!

type Access = Pick<Workspace, "role" | "agency">

/** Every page this person may open, in the order the menus list them. */
export function navigation(d: Access): Page[] {
  if (d.role === "viewer") return ["Reports"]
  const assistant = d.agency.branding.assistant !== false ? (["Assistant"] as const) : []
  const shop = ["Orders", "Products", "Listings", "Profit", "Advertising"] as const
  if (d.role === "owner")
    return ["Overview", ...shop, "Reports", "Tasks", ...assistant, "Updates", "Stores", "Account health"]
  const admin = d.role === "admin"
  return [
    "Overview",
    "Clients",
    ...shop,
    "Tasks",
    "Action centre",
    ...(admin ? (["Automations"] as const) : []),
    "Reports",
    "Updates",
    "Stores",
    "Account health",
    ...assistant,
    ...(admin ? (["Team", "Settings"] as const) : []),
  ]
}

/** Pages that belong together take one place in the menu, and the heading of each leads to the others. */
const families: Page[][] = [
  ["Products", "Listings"],
  ["Profit", "Advertising"],
  ["Tasks", "Action centre", "Automations"],
  ["Stores", "Account health"],
]
const familyOf = (page: Page) => families.find((f) => f.includes(page)) ?? [page]
export const sectionOf = (page: Page) => familyOf(page)[0]
export const siblings = (page: Page, d: Access) => {
  const allowed = navigation(d)
  return familyOf(page).filter((p) => allowed.includes(p))
}
export const sections = (d: Access) => navigation(d).filter((p) => sectionOf(p) === p)

const perPeriod: Page[] = [
  "Overview",
  "Clients",
  "Orders",
  "Products",
  "Listings",
  "Profit",
  "Advertising",
  "Action centre",
  "Assistant",
]
/** Pages whose figures follow the date range. Without a store there are no figures to date. */
export const dated = (page: Page, data: Workspace) =>
  perPeriod.includes(page) &&
  (!!data.dashboard?.perStore.length ||
    // Moving between clients keeps the range in place, even past one that has no store yet.
    (data.role !== "owner" && page !== "Assistant" && data.stores.length > 0))

export const canAddClient = (data: Workspace) =>
  data.role === "admin" && (data.canInvite || data.internalClients)
