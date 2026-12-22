import {
  Bell,
  ChartSpline,
  Coins,
  FileText,
  Flag,
  HeartPulse,
  House,
  LayoutGrid,
  ListChecks,
  ListTodo,
  Megaphone,
  MessageSquareWarning,
  MessagesSquare,
  Package,
  PackageOpen,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Store,
  Tags,
  TrendingDown,
  Truck,
  Undo2,
  UserRoundCog,
  Workflow,
  type LucideIcon,
} from "lucide-react"
import type { Signal } from "@/lib/action-task"
import type { Effect, Kind } from "@/lib/rule-types"
import type { Page } from "../app"

export const icons: Record<Page, LucideIcon> = {
  Overview: ChartSpline,
  Clients: LayoutGrid,
  Orders: ShoppingBag,
  Products: Package,
  Listings: Tags,
  Profit: Coins,
  Advertising: Megaphone,
  Tasks: ListTodo,
  "Action centre": ListChecks,
  Automations: Workflow,
  Reports: FileText,
  Updates: MessagesSquare,
  Stores: Store,
  "Account health": HeartPulse,
  Team: UserRoundCog,
  Assistant: Sparkles,
  Settings: SlidersHorizontal,
}
export const homeIcon = House

/** What an alert is about. */
export const signalIcons: Record<Signal["rule"], LucideIcon> = {
  loss: Coins,
  sales: TrendingDown,
  refunds: Undo2,
  stock: PackageOpen,
  costs: Tags,
}

/** What an automation watches for, and what it does about it. */
export const ruleIcons: Record<Kind, LucideIcon> = {
  stock: PackageOpen,
  sales: TrendingDown,
  feedback: MessageSquareWarning,
  dispatch: Truck,
  margin: Coins,
  refunds: Undo2,
  target: Flag,
}
export const effectIcons: Record<Effect, LucideIcon> = { task: ListTodo, notify: Bell, report: FileText }

/** Names people see. The keys stay as they are because they appear in saved links. */
export function pageName(page: Page, staff: boolean) {
  if (page === "Overview") return staff ? "Overview" : "Home"
  if (page === "Updates") return staff ? "Notes" : "Updates"
  if (page === "Stores") return staff ? "Stores" : "Connection"
  if (page === "Settings") return "Brand and settings"
  return page
}
