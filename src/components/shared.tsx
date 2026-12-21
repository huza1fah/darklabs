"use client"
import { createContext, useContext, type ReactNode } from "react"
import { ArrowDownRight, ArrowUpRight, ChevronDown, Check, AlertCircle, Clock3 } from "lucide-react"
import type { Client, Store, Workspace, Order, Report, Task, Member, Invitation, Persona } from "@/lib/models"
import type { Product } from "@/reporting/types"
import { Button } from "./ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./ui/dialog"
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip"
import { Label } from "./ui/label"
export type Page =
  | "Overview"
  | "Clients"
  | "Orders"
  | "Products"
  | "Profit"
  | "Action centre"
  | "Account health"
  | "Listings"
  | "Advertising"
  | "Automations"
  | "Tasks"
  | "Reports"
  | "Team"
  | "Assistant"
  | "Settings"
  | "Updates"
  | "Stores"
export type Modal =
  | {
      kind:
        | "client"
        | "invite"
        | "task"
        | "export"
        | "dates"
        | "search"
        | "note"
        | "notice"
        | "profile"
        | "coverage"
        | "connect"
        | "ebay-setup"
        | "mail-setup"
        | "cost-import"
        | "help"
        | "roles"
      store?: Store
    }
  | { kind: "edit-client"; client: Client }
  | { kind: "cost"; product: Product }
  | { kind: "order"; order: Order }
  | { kind: "view-task"; task: Task }
  | { kind: "report" | "view-report"; report?: Report; text?: string }
  | { kind: "remove"; person: Member }
  | { kind: "revoke"; invite: Invitation }
  | { kind: "link"; url?: string; email: string; sent: boolean }
export type Scope = { agencyId: string; clientId: string; storeId: string; start: string; end: string }
export type AppState = {
  data: Workspace
  staff: boolean
  scope: Scope
  page: Page
  route: (page: Page, scope?: Partial<Scope>, attention?: boolean) => void
  attention: boolean
  show: (modal: Modal | null) => void
  switchRole: (role: Persona) => void
  logout: () => void
  mutate: (action: string, body: Record<string, unknown>, message?: string) => Promise<any>
  busy: boolean
  reload: () => void
  client?: Client
}
export const Context = createContext<AppState | null>(null)
export function useApp() {
  return useContext(Context)!
}
export const gbp = (n: number | null | undefined, d = 2) =>
  n == null
    ? "—"
    : (n / 100).toLocaleString("en-GB", {
        style: "currency",
        currency: "GBP",
        minimumFractionDigits: d,
        maximumFractionDigits: d,
      })
export const num = (n: number) => n.toLocaleString("en-GB")
export const date = (s: string, year = false) =>
  new Date(s).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: year ? "numeric" : undefined,
    timeZone: "UTC",
  })
export const initial = (name: string) =>
  name
    .split(" ")
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()
export const relative = (s: string | null) => {
  if (!s) return "Never"
  const m = Math.max(0, Math.floor((Date.now() - new Date(s).getTime()) / 60000))
  return m < 1
    ? "Just now"
    : m < 60
      ? m + "m ago"
      : m < 1440
        ? Math.floor(m / 60) + "h ago"
        : Math.floor(m / 1440) + "d ago"
}
export const storeState = (stores: Store[]) =>
  stores.find((s) => s.status === "reconnect")?.status ||
  stores.find((s) => s.status !== "connected")?.status ||
  stores[0]?.status ||
  "pending"
export const query = (o: object) =>
  new URLSearchParams(
    Object.entries(o)
      .filter(([, v]) => !!v)
      .map(([k, v]) => [k, String(v)]),
  ).toString()
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public demo = false,
  ) {
    super(message)
  }
}
export async function api<T = any>(path: string, payload?: object): Promise<T> {
  const r = await fetch(path, {
    cache: "no-store",
    ...(payload
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
      : {}),
  })
  const data = await r.json().catch(() => null)
  if (!r.ok || data === null)
    throw new RequestError(
      data?.error || data?.message || "Unable to load the workspace.",
      r.status,
      data?.demo,
    )
  return data
}
export function Mark({ url }: { url?: string | null }) {
  return url ? (
    <img className="brand-image" src={url} alt="" />
  ) : (
    <svg viewBox="0 0 36 36" width="33" height="33" fill="none" aria-hidden="true">
      <path
        d="M4 3.5h13C27.3 3.5 34 10 34 18S27.3 32.5 17 32.5H2L7.3 24H17c4.2 0 7-2.4 7-6s-2.8-6-7-6H4Z"
        fill="var(--primary)"
      />
      <path d="M3.5 15.2h12.7L3.5 32.5Z" fill="var(--primary)" />
    </svg>
  )
}
export function Logo({ client, size = 30 }: { client?: Client; size?: number }) {
  const icon = client?.id,
    colour = client?.avatar_color || "var(--primary)"
  return (
    <span
      className="client-logo"
      style={{ width: size, height: size, background: colour, fontSize: size * 0.41 }}
    >
      {icon === "form" ? (
        <svg viewBox="0 0 24 24">
          <path d="M4 5a2 2 0 0 1 2-2h15l-4 5H4zm0 5h12l-4 5H4zm0 7h7l-4 5H4z" />
        </svg>
      ) : icon === "north" ? (
        <svg viewBox="0 0 24 24">
          <path d="M2 20 10 4l3 6-5 10zm8 0 6-12 6 12h-5l-1-3-1.5 3z" />
        </svg>
      ) : icon === "orbit" ? (
        <svg viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="7" stroke="white" strokeWidth="2.5" fill="none" />
          <ellipse
            cx="12"
            cy="12"
            rx="12"
            ry="3.5"
            fill="none"
            stroke="white"
            strokeWidth="1.5"
            transform="rotate(-38 12 12)"
          />
        </svg>
      ) : (
        initial(client?.name || "C")
      )}
    </span>
  )
}
export function Status({ status }: { status: Store["status"] }) {
  const { data } = useApp()
  if (data.portalOnly)
    return <span className="pill pending">{status === "pending" ? "eBay unavailable" : "Sync paused"}</span>
  return (
    <span className={"pill " + status}>
      <i />
      {{ connected: "Connected", reconnect: "Reconnect", pending: "Pending", importing: "Importing" }[status]}
    </span>
  )
}
export function Delta({ value, reverse = false }: { value: number | null; reverse?: boolean }) {
  if (value === null) return <span className="muted text-xs">No comparison</span>
  const negative = reverse ? value > 0 : value < 0
  return (
    <span className={"delta " + (negative ? "loss" : "")}>
      {value < 0 ? <ArrowDownRight /> : <ArrowUpRight />}
      {Math.abs(value).toFixed(1)}%
    </span>
  )
}
export function Tip({ children, text }: { children: ReactNode; text: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent className="max-w-64">{text}</TooltipContent>
    </Tooltip>
  )
}
export function Menu({
  children,
  label,
  small = false,
  icon,
}: {
  children: ReactNode
  label: ReactNode
  small?: boolean
  icon?: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size={small ? "sm" : "default"} className="selector">
          {icon}
          {label}
          <ChevronDown className="size-3.5! opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}
export function Choice({
  children,
  active,
  onClick,
}: {
  children: ReactNode
  active?: boolean
  onClick: () => void
}) {
  return (
    <DropdownMenuItem onSelect={onClick}>
      {children}
      {active && <Check className="ml-auto text-primary" />}
    </DropdownMenuItem>
  )
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Label className="field">
      {label}
      {children}
    </Label>
  )
}
export function Box({
  title,
  description,
  children,
  close,
}: {
  title: string
  description?: string
  children: ReactNode
  close: () => void
}) {
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close()
      }}
    >
      <DialogContent className="modal">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className={description ? "" : "sr-only"}>{description || title}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  )
}
export function Empty({ children, alert = false }: { children: ReactNode; alert?: boolean }) {
  return (
    <div className="empty">
      {alert ? <AlertCircle /> : <Clock3 />}
      {children}
    </div>
  )
}
export function ClientName({ id }: { id: string }) {
  const { data } = useApp(),
    client = data.clients.find((c) => c.id === id)
  return (
    <span className="inline-flex items-center gap-2.5">
      <Logo client={client} size={24} />
      {client?.name}
    </span>
  )
}
