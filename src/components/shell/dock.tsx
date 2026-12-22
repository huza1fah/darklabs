"use client"
import { useState } from "react"
import { Ellipsis } from "lucide-react"
import { navigation, useApp, type Page } from "../app"
import { Logo, storeState } from "../bits"
import { Glass } from "../glass/lens"
import { useLiquid } from "../glass/liquid"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { homeIcon, icons, pageName } from "./icons"

/** Thumb-reach navigation on phones and small tablets. */
export function Dock() {
  const { data, staff, page, client, route } = useApp()
  const [more, setMore] = useState(false)
  const pages = navigation(data)
  const main = staff
    ? (["Overview", "Orders", "Tasks", "Reports"] as Page[])
    : pages.length > 5
      ? pages.slice(0, 4)
      : pages
  const rest = pages.filter((p) => !main.includes(p))
  const { track, bead } = useLiquid(main.includes(page) ? page : rest.length ? "more" : null)
  if (pages.length < 2) return null
  const go = (p: Page) => {
    setMore(false)
    route(p, staff && ["Clients", "Team", "Settings"].includes(p) ? { clientId: "", storeId: "" } : {})
  }
  const iconFor = (p: Page) => (p === "Overview" && !staff ? homeIcon : icons[p])
  return (
    <>
      <Glass className="dock" bezel={16} depth={38} frost={9}>
        <nav aria-label="Main" className="dock-track" ref={track}>
          {bead}
          {main.map((p) => {
            const Icon = iconFor(p)
            return (
              <button
                key={p}
                type="button"
                data-bead={p}
                aria-current={page === p ? "page" : undefined}
                onClick={() => go(p)}
              >
                <Icon size={21} />
                {pageName(p, staff)}
              </button>
            )
          })}
          {rest.length > 0 && (
            <button
              type="button"
              data-bead="more"
              data-on={rest.includes(page) || undefined}
              aria-haspopup="dialog"
              onClick={() => setMore(true)}
            >
              <Ellipsis size={21} />
              More
            </button>
          )}
        </nav>
      </Glass>
      <Dialog open={more} onOpenChange={setMore}>
        <DialogContent onDismiss={() => setMore(false)}>
          <DialogTitle>{staff ? "Go to" : "More"}</DialogTitle>
          <DialogDescription className="sr-only">Pages and clients</DialogDescription>
          <div className="mt-4 grid grid-cols-2 gap-2">
            {rest.map((p) => {
              const Icon = iconFor(p)
              return (
                <button
                  key={p}
                  type="button"
                  className="tile"
                  aria-current={page === p ? "page" : undefined}
                  onClick={() => go(p)}
                >
                  <Icon size={19} />
                  {pageName(p, staff)}
                </button>
              )
            })}
          </div>
          {staff && data.clients.length > 0 && (
            <>
              <h3 className="mt-6 mb-2 text-base font-semibold">Clients</h3>
              <div className="grid gap-1">
                {data.clients.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="matter"
                    aria-current={client?.id === c.id ? "true" : undefined}
                    onClick={() => {
                      setMore(false)
                      route("Overview", { clientId: c.id, storeId: "" })
                    }}
                  >
                    <Logo client={c} size={30} />
                    <span className="flex-1 truncate text-base font-medium">{c.name}</span>
                    {!data.portalOnly &&
                      storeState(data.stores.filter((s) => s.client_id === c.id)) === "reconnect" && (
                        <span className="text-xs text-bad">Reconnect</span>
                      )}
                  </button>
                ))}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
