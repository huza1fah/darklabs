"use client"
import { useState } from "react"
import {
  Bell,
  Check,
  CircleCheck,
  FileText,
  ListTodo,
  Package,
  Tags,
  Truck,
  Unplug,
  type LucideIcon,
} from "lucide-react"
import { plural, relative, spokenDates } from "@/lib/format"
import type { Matter } from "@/lib/insight"
import { useApp } from "../app"
import { Empty, Logo, More, Tip } from "../bits"
import { Button } from "../ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover"
import { cn } from "@/lib/utils"
import { signalIcons } from "./icons"

const icons: Record<Exclude<Matter["kind"], "signal">, LucideIcon> = {
  store: Unplug,
  orders: Truck,
  task: ListTodo,
  stock: Package,
  report: FileText,
  edits: Tags,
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
    else if (m.kind === "signal") route("Action centre", { clientId: m.signal.clientId, storeId: "" })
    else if (m.kind === "edits") route("Listings", { clientId: m.clientId, storeId: "" })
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
  const Icon = m.kind === "signal" ? signalIcons[m.signal.rule] : icons[m.kind]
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
  const { data, matters, staff, route } = useApp()
  const [open, setOpen] = useState(false)
  const urgent = matters.filter((m) => m.tone !== "info").length + data.notices.length
  const close = () => setOpen(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={urgent ? `Notifications, ${urgent} need attention` : "Notifications"}
        >
          <Bell className="size-4.5!" />
          {urgent > 0 && (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-bad shadow-[0_0_0_2px_var(--paper)]" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-92" aria-label="Waiting on you">
        <h2 className="text-lg font-semibold">Waiting on you</h2>
        {matters.length ? (
          <div className="-mx-2 mt-2 grid">
            {matters.map((m) => (
              <MatterRow key={m.id} matter={m} onOpen={close} />
            ))}
          </div>
        ) : data.notices.length ? null : (
          <Empty icon={CircleCheck} title="Nothing is waiting" className="py-8">
            Expired connections, late orders and tasks due today appear here.
          </Empty>
        )}
        {staff && data.actions.length > 0 && (
          <More
            className="mt-3"
            onClick={() => {
              close()
              route("Action centre")
            }}
          >
            All {plural(data.actions.length, "alert")} in the action centre
          </More>
        )}
        {data.notices.length > 0 && <Automatic />}
      </PopoverContent>
    </Popover>
  )
}

/** What automations have reported since somebody last looked. Reading one clears it for the whole team. */
function Automatic() {
  const { data, client, mutate, busy } = useApp()
  return (
    <section className="mt-4 border-t pt-4">
      <h3 className="text-sm font-semibold">From your automations</h3>
      <ul className="mt-1.5 grid">
        {data.notices.map((n) => (
          <li key={n.id} className="flex items-start gap-3 py-2">
            <span className="min-w-0 flex-1 text-sm">
              <span className="block [overflow-wrap:anywhere]">{spokenDates(n.summary)}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-2">
                {!client && <Logo client={data.clients.find((c) => c.id === n.client_id)} size={15} />}
                {relative(n.created_at)}
              </span>
            </span>
            <Tip text="Mark as read">
              <Button
                variant="outline"
                size="icon-xs"
                disabled={busy}
                aria-label={`Mark as read: ${n.summary}`}
                onClick={() =>
                  mutate("rules", { op: "seen", id: n.id, clientId: n.client_id }, "Marked as read")
                }
              >
                <Check />
              </Button>
            </Tip>
          </li>
        ))}
      </ul>
    </section>
  )
}
