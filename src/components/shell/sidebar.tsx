"use client"
import { ChevronsUpDown, Plus } from "lucide-react"
import { useCallback, useEffect, useRef, type CSSProperties, type ReactNode } from "react"
import { roles } from "@/lib/models"
import { cn } from "@/lib/utils"
import { canAddClient, sectionOf, sections, useApp, type Page } from "../app"
import { Avatar, Logo, Mark, Tip, storeState } from "../bits"
import { Glass } from "../glass/lens"
import { useLiquid } from "../glass/liquid"
import { useRoom } from "../glass/room"
import { icons, pageName } from "./icons"

const agencyWide: Page[] = ["Overview", "Clients", "Team", "Settings"]

function Item({
  id,
  icon,
  label,
  current,
  chosen,
  rail,
  end,
  ...props
}: {
  id: string
  icon: ReactNode
  label: string
  current: boolean
  chosen?: boolean
  rail: boolean
  end?: ReactNode
} & Omit<React.ComponentProps<"button">, "id">) {
  const button = (
    <button
      type="button"
      data-bead={id}
      aria-current={current ? "page" : undefined}
      aria-label={rail ? label : undefined}
      data-chosen={chosen || undefined}
      className="side-item"
      {...props}
    >
      <span className="side-icon">{icon}</span>
      <span className="side-label">{label}</span>
      {end && <span className="side-end">{end}</span>}
    </button>
  )
  return rail ? (
    <Tip text={label} side="right">
      {button}
    </Tip>
  ) : (
    button
  )
}

export function Sidebar({ rail }: { rail: boolean }) {
  const { data, page, client, route, prefetch, show } = useApp()
  const room = useRoom()
  const active = page === "Overview" && client ? "client:" + client.id : "page:" + sectionOf(page)
  const inClient = active.startsWith("client:")
  const pagesBead = useLiquid(inClient ? null : active, "y")
  const clientsBead = useLiquid(inClient ? active : null, "y")
  const list = useRef<HTMLElement | null>(null)
  const { track: trackClients } = clientsBead
  const attach = useCallback(
    (node: HTMLElement | null) => {
      list.current = node
      trackClients(node)
    },
    [trackClients],
  )
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" })
  }, [active])
  const open = data.tasks.filter((t) => t.status !== "done").length
  const drafts = data.reports.filter((r) => !r.published).length
  const counts: Partial<Record<Page, number>> = { Tasks: open, Reports: drafts }
  const pages = sections(data)
  const admin = data.role === "admin"
  const item = (p: Page) => {
    const Icon = icons[p]
    const scope = agencyWide.includes(p) ? { clientId: "", storeId: "" } : {}
    return (
      <Item
        key={p}
        id={"page:" + p}
        rail={rail}
        icon={<Icon size={18} />}
        label={pageName(p, true)}
        current={active === "page:" + p}
        end={counts[p] ? <span className="tabular">{counts[p]}</span> : undefined}
        onPointerEnter={() => agencyWide.includes(p) && client && prefetch(scope)}
        onClick={() => route(p, scope)}
      />
    )
  }
  return (
    <Glass className="side-glass" bezel={16} depth={34} frost={16}>
      <button
        type="button"
        className="side-brand"
        aria-label={data.agency.name + " overview"}
        onClick={() => route("Overview", { clientId: "", storeId: "" })}
      >
        <Mark url={data.agency.logo_url} name={data.agency.name} size={28} />
        <span className="side-label text-lg font-semibold tracking-[-0.02em]">{data.agency.name}</span>
      </button>
      <div className="side-scroll scroll-quiet">
        <div className="side-track" ref={pagesBead.track}>
          {pagesBead.bead}
          <nav aria-label="Pages" className="contents">
            {pages.filter((p) => p !== "Team" && p !== "Settings").map(item)}
          </nav>
          <div className="side-heading">
            <span className="side-label">Clients</span>
            {canAddClient(data) && (
              <Tip text="Add client" side="right">
                <button type="button" aria-label="Add client" onClick={() => show({ kind: "client" })}>
                  <Plus size={15} strokeWidth={2} />
                </button>
              </Tip>
            )}
          </div>
          <nav
            aria-label="Clients"
            className="side-clients scroll-quiet scroll-fade"
            style={{ "--clients": data.clients.length } as CSSProperties}
            ref={attach}
          >
            {clientsBead.bead}
            {data.clients.map((c) => {
              const state = storeState(data.stores.filter((s) => s.client_id === c.id))
              return (
                <Item
                  key={c.id}
                  id={"client:" + c.id}
                  rail={rail}
                  icon={<Logo client={c} size={22} />}
                  label={c.name}
                  current={active === "client:" + c.id}
                  chosen={client?.id === c.id}
                  end={
                    !data.portalOnly && state !== "connected" ? (
                      <Tip
                        side="right"
                        text={
                          {
                            reconnect: "eBay needs reconnecting",
                            importing: "Importing history",
                            pending: "Not connected",
                          }[state]
                        }
                      >
                        <i className={cn("side-dot", state)} />
                      </Tip>
                    ) : undefined
                  }
                  onPointerEnter={() => {
                    prefetch({ clientId: c.id, storeId: "" })
                    if (!client) room.emphasise(c.id)
                  }}
                  onPointerLeave={() => room.emphasise(null)}
                  onClick={() => route("Overview", { clientId: c.id, storeId: "" })}
                />
              )
            })}
          </nav>
          {admin && (
            <nav aria-label="Agency" className="mt-auto grid gap-0.5 pt-3">
              {item("Team")}
              {item("Settings")}
            </nav>
          )}
        </div>
      </div>
      {data.demo && (
        <button
          type="button"
          className="side-demo"
          onClick={() => show({ kind: "roles" })}
          aria-label={`${data.user.name}, ${roles[data.role]} demo. Switch demo login`}
        >
          <Avatar name={data.user.name} size={28} />
          <span className="side-label text-left">
            <span className="block truncate text-sm font-medium">{data.user.name}</span>
            <span className="block truncate text-xs text-ink-3">{roles[data.role]} demo</span>
          </span>
          <ChevronsUpDown size={15} className="side-end text-ink-3" />
        </button>
      )}
    </Glass>
  )
}
