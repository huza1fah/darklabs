"use client"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useApp } from "../app"
import { tone } from "../bits"
import { sharedScene, soloScene, useRoom, useScene } from "../glass/room"
import { useArrival } from "./arrival"
import { Dock } from "./dock"
import { useNear } from "./near"
import { Sidebar } from "./sidebar"
import { Toolbar } from "./toolbar"

const key = "darklabs.sidebar"

/** The room holds one light per client. Opening a client lets its light fill the room. */
export function useStaffScene() {
  const { data, client } = useApp()
  const sales = data.dashboard?.perClient
  const beams = useMemo(() => {
    if (client) return soloScene(client.id, client.avatar_color)
    if (!data.clients.length) return soloScene("agency", data.agency.brand_color)
    const total = sales?.reduce((n, c) => n + c.sales, 0) || 0
    const ranked = data.clients
      .map((c) => ({
        id: c.id,
        colour: c.avatar_color,
        share: total ? (sales?.find((s) => s.id === c.id)?.sales ?? 0) / total : 1 / data.clients.length,
      }))
      .sort((a, b) => b.share - a.share)
    return sharedScene(ranked)
  }, [client, data.clients, data.agency.brand_color, sales])
  useScene(beams, data.agency.brand_color)
}

export function OperatorShell({ children, loading }: { children: ReactNode; loading: boolean }) {
  const { page, client } = useApp()
  const room = useRoom()
  const [rail, setRail] = useState(false)
  const near = useNear(client?.id)
  useStaffScene()
  useEffect(() => {
    try {
      setRail(localStorage.getItem(key) === "rail")
    } catch {
      // Private browsing can refuse storage. The sidebar then starts open.
    }
  }, [])
  useEffect(() => room.busy(loading), [room, loading])
  const here = page + (client?.id ?? "")
  const main = useArrival(here)
  function toggle() {
    setRail(!rail)
    try {
      localStorage.setItem(key, rail ? "open" : "rail")
    } catch {}
  }
  return (
    <div className="operator" data-rail={rail}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="side" aria-label="Workspace">
        <Sidebar rail={rail} />
      </aside>
      <div className="stage">
        <Toolbar toggle={toggle} loading={loading} rail={rail} />
        <main
          id="main"
          className={client ? "page page-client tone" : "page"}
          style={client && tone(client.avatar_color)}
          key={here}
          ref={main}
          data-near={near}
          tabIndex={-1}
          aria-busy={loading}
        >
          {children}
        </main>
      </div>
      <Dock />
    </div>
  )
}
