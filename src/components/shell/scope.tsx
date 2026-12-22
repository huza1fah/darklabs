"use client"
import { CalendarDays, ChevronDown, Layers2, Store } from "lucide-react"
import { dateBefore, today } from "@/lib/models"
import { dateRange } from "@/lib/format"
import { dated, useApp } from "../app"
import { Logo, storeState } from "../bits"
import { Segments } from "../glass/liquid"
import { Button } from "../ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"

/** The client list, team and settings cover the whole agency, so there is no client to choose there. */
export function useChoosesClient() {
  const { data, staff, page } = useApp()
  return data.clients.length > (staff ? 0 : 1) && !["Clients", "Team", "Settings"].includes(page)
}

/** Which client's figures the page shows. The page itself stays where it is. */
export function ClientPicker() {
  const { data, client, staff, page, route, prefetch } = useApp()
  const chooses = useChoosesClient()
  if (!chooses) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="max-w-56 min-w-0 shrink pl-2! text-ink">
          {client ? <Logo client={client} size={22} /> : <Layers2 className="mx-0.5 text-ink-3" />}
          <span className="truncate">{client?.name || "All clients"}</span>
          <ChevronDown className="size-3.5! text-ink-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {staff && (
          <DropdownMenuItem active={!client} onSelect={() => route(page, { clientId: "", storeId: "" })}>
            <Layers2 className="mx-0.5" />
            All clients
          </DropdownMenuItem>
        )}
        {data.clients.map((c) => (
          <DropdownMenuItem
            key={c.id}
            active={c.id === client?.id}
            onPointerEnter={() => prefetch({ clientId: c.id, storeId: "" })}
            onSelect={() => route(page, { clientId: c.id, storeId: "" })}
          >
            <Logo client={c} size={22} />
            <span className="truncate">{c.name}</span>
            {!data.portalOnly &&
              storeState(data.stores.filter((s) => s.client_id === c.id)) === "reconnect" && (
                <span className="ml-auto text-xs text-bad">Reconnect</span>
              )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** For a client with several stores. On a phone it sits in the page's own header, where it has the room. */
export function StorePicker({ header = false }: { header?: boolean }) {
  const { data, client, page, route, scope } = useApp()
  const stores = data.stores.filter((s) => s.client_id === client?.id)
  if (stores.length < 2 || !(dated(page, data) || page === "Account health" || page === "Automations"))
    return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={header ? "outline" : "ghost"}
          className={header ? "max-w-full md:hidden" : "max-w-48 min-w-0 shrink text-ink max-md:hidden"}
        >
          <Store className="text-ink-3" />
          <span className="truncate">{stores.find((s) => s.id === scope.storeId)?.name || "All stores"}</span>
          <ChevronDown className="size-3.5! text-ink-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem active={!scope.storeId} onSelect={() => route(page, { storeId: "" })}>
          All stores
        </DropdownMenuItem>
        {stores.map((s) => (
          <DropdownMenuItem
            key={s.id}
            active={s.id === scope.storeId}
            onSelect={() => route(page, { storeId: s.id })}
          >
            {s.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const ranges = [7, 30, 90]
export function DateScope({ menu = false }: { menu?: boolean }) {
  const { data, page, scope, days, attention, route, show, prefetch } = useApp()
  if (!dated(page, data) || !data.clients.length) return null
  const preset = scope.end === today() && ranges.includes(days) ? String(days) : null
  const custom = dateRange(scope.start, scope.end)
  const pick = (n: number) => route(page, { start: dateBefore(n), end: today() }, attention)
  if (menu)
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <CalendarDays className="text-ink-3" />
            {preset ? `Last ${preset} days` : custom}
            <ChevronDown className="size-3.5! text-ink-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {ranges.map((n) => (
            <DropdownMenuItem key={n} active={preset === String(n)} onSelect={() => pick(n)}>
              Last {n} days
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem active={!preset} onSelect={() => show({ kind: "dates" })}>
            Choose dates
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )
  return (
    <Segments
      label="Date range"
      value={preset ?? "custom"}
      onChange={(v) => (v === "custom" ? show({ kind: "dates" }) : pick(Number(v)))}
      onPointerOver={(e) => {
        const n = Number((e.target as HTMLElement).closest<HTMLElement>("[data-bead]")?.dataset.bead)
        if (n) prefetch({ start: dateBefore(n), end: today() })
      }}
      options={[
        ...ranges.map((n) => ({ value: String(n), label: n + " days" })),
        { value: "custom", label: preset ? "Custom" : custom },
      ]}
    />
  )
}
