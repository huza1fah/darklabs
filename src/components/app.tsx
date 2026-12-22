"use client"
import { createContext, useContext } from "react"
import type { AssistantTool, Product } from "@/reporting/types"
import type { Client, Invitation, Member, Order, Persona, Report, Store, Task, Workspace } from "@/lib/models"
import type { Matter } from "@/lib/insight"

export type Page =
  | "Overview"
  | "Clients"
  | "Orders"
  | "Products"
  | "Tasks"
  | "Reports"
  | "Team"
  | "Assistant"
  | "Settings"
  | "Updates"
  | "Stores"

export type Modal =
  | { kind: "client" | "export" | "dates" | "search" | "profile" | "ebay-setup" | "roles" }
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

export const Context = createContext<AppState | null>(null)
export const useApp = () => useContext(Context)!

export function navigation(d: Pick<Workspace, "role" | "agency">): Page[] {
  if (d.role === "viewer") return ["Reports"]
  const assistant = d.agency.branding.assistant !== false ? (["Assistant"] as const) : []
  if (d.role === "owner")
    return ["Overview", "Orders", "Products", "Reports", "Tasks", ...assistant, "Updates", "Stores"]
  return [
    "Overview",
    "Clients",
    "Orders",
    "Products",
    "Tasks",
    "Reports",
    "Updates",
    "Stores",
    ...assistant,
    ...(d.role === "admin" ? (["Team", "Settings"] as const) : []),
  ]
}

/** Pages whose figures follow the date range. Without a store there are no figures to date. */
export const dated = (page: Page, data: Workspace) =>
  ["Overview", "Clients", "Products", "Orders", "Assistant"].includes(page) &&
  (!!data.dashboard?.perStore.length ||
    // Moving between clients keeps the range in place, even past one that has no store yet.
    (data.role !== "owner" && page !== "Assistant" && data.stores.length > 0))

export const canAddClient = (data: Workspace) =>
  data.role === "admin" && (data.canInvite || data.internalClients)
