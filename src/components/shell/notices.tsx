"use client"
import { useState } from "react"
import { Bell, CircleCheck, FileText, ListTodo, Package, Truck, Unplug, type LucideIcon } from "lucide-react"
import type { Matter } from "@/lib/insight"
import { useApp } from "../app"
import { Empty, Logo } from "../bits"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { cn } from "@/lib/utils"

const icons: Record<Matter["kind"], LucideIcon> = {
  store: Unplug,
  orders: Truck,
  task: ListTodo,
  stock: Package,
  report: FileText,
}
const looks = {
  critical: "bg-bad-soft text-bad",
  warning: "bg-warn-soft text-warn",
  info: "bg-well-2 text-ink-2",
}
const tones = { critical: "Urgent", warning: "Needs attention", info: "For review" }

export function useMatter() {
  const { route, show, read } = useApp()
  return (m: Matter) => {
    if (m.kind === "store") route("Stores", { clientId: m.store.client_id, storeId: "" })
    else if (m.kind === "orders") route("Orders", {}, true)
    else if (m.kind === "task") show({ kind: "view-task", task: m.task })
    else if (m.kind === "stock") route("Products", { clientId: m.product.clientId, storeId: "" })
    else read(m.report.id)
  }
}

/** One thing waiting on a person. Used on the overview, in the client's portal and under the bell. */
export function MatterRow({
  matter: m,
  onOpen,
  className,
}: {
  matter: Matter
  onOpen?: () => void
  className?: string
}) {
  const { data, staff, client } = useApp()
  const open = useMatter()
  const Icon = icons[m.kind]
  const owner = staff && !client ? data.clients.find((c) => c.id === m.clientId) : undefined
  return (
    <button
      type="button"
      className={cn("matter", className)}
      onClick={() => {
        onOpen?.()
        open(m)
      }}
    >
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-[10px]", looks[m.tone])}>
        <Icon size={16} strokeWidth={1.9} />
        <span className="sr-only">{tones[m.tone]}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{m.title}</span>
        <span className="block truncate text-xs text-ink-2">{m.detail}</span>
      </span>
      {owner && <Logo client={owner} size={20} />}
    </button>
  )
}

export function Notices() {
  const { matters } = useApp()
  const [open, setOpen] = useState(false)
  const urgent = matters.filter((m) => m.tone !== "info")
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={urgent.length ? `Notifications, ${urgent.length} need attention` : "Notifications"}
        >
          <Bell className="size-4.5!" />
          {urgent.length > 0 && (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-bad shadow-[0_0_0_2px_var(--paper)]" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-92" aria-label="Waiting on you">
        <h2 className="text-lg font-semibold">Waiting on you</h2>
        {matters.length ? (
          <div className="-mx-2 mt-2 grid">
            {matters.map((m) => (
              <MatterRow key={m.id} matter={m} onOpen={() => setOpen(false)} />
            ))}
          </div>
        ) : (
          <Empty icon={CircleCheck} title="Nothing is waiting" className="py-8">
            Expired connections, late orders and tasks due today appear here.
          </Empty>
        )}
      </PopoverContent>
    </Popover>
  )
}
