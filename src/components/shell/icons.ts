import {
  ChartSpline,
  FileText,
  House,
  LayoutGrid,
  ListTodo,
  MessagesSquare,
  Package,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Store,
  UserRoundCog,
  type LucideIcon,
} from "lucide-react"
import type { Page } from "../app"

export const icons: Record<Page, LucideIcon> = {
  Overview: ChartSpline,
  Clients: LayoutGrid,
  Orders: ShoppingBag,
  Products: Package,
  Tasks: ListTodo,
  Reports: FileText,
  Updates: MessagesSquare,
  Stores: Store,
  Team: UserRoundCog,
  Assistant: Sparkles,
  Settings: SlidersHorizontal,
}
export const homeIcon = House

/** Names people see. The keys stay as they are because they appear in saved links. */
export function pageName(page: Page, staff: boolean) {
  if (page === "Overview") return staff ? "Overview" : "Home"
  if (page === "Updates") return staff ? "Notes" : "Updates"
  if (page === "Stores") return staff ? "Stores" : "Connection"
  if (page === "Settings") return "Brand and settings"
  return page
}
