"use client"
import { useEffect, useMemo, type ReactNode } from "react"
import { ChevronDown, Eye, X } from "lucide-react"
import { navigation, sectionOf, sections, useApp, type Page } from "../app"
import { Logo, Mark, tone } from "../bits"
import { Glass } from "../glass/lens"
import { useLiquid } from "../glass/liquid"
import { soloScene, useRoom, useScene } from "../glass/room"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { AccountMenu } from "./account-menu"
import { useArrival } from "./arrival"
import { Dock } from "./dock"
import { pageName } from "./icons"
import { useNear } from "./near"
import { Notices } from "./notices"
import { ClientPicker, StorePicker } from "./scope"
import { ThemeButton } from "./theme-button"

/** The client's side of the glass: the agency's brand on top, the client's own light behind. */
export function PortalShell({
  children,
  loading,
  bare = false,
  leave,
}: {
  children: ReactNode
  loading: boolean
  /** Setup has one thing to do at a time, so the navigation waits. */
  bare?: boolean
  /** Present when staff are previewing. */
  leave?: () => void
}) {
  const { data, page, client, route, preview } = useApp()
  const room = useRoom()
  const near = useNear(client?.id)
  const pages = navigation(data)
  const top = sections(data)
  const main = top.length > 6 ? top.slice(0, 5) : top
  const rest = pages.filter((p) => !main.includes(p))
  const here = sectionOf(page)
  const beyond = !main.includes(here)
  const { track, bead } = useLiquid(beyond ? "more" : here)
  const colour = client?.avatar_color ?? data.agency.brand_color
  const beams = useMemo(() => soloScene(client?.id ?? "agency", colour), [client?.id, colour])
  useScene(beams, data.agency.brand_color)
  useEffect(() => room.busy(loading), [room, loading])
  const shown = bare ? "setup" : page + (client?.id ?? "")
  const content = useArrival(shown)
  const link = (p: Page) => (
    <button
      key={p}
      type="button"
      data-bead={p}
      aria-current={here === p ? "page" : undefined}
      onClick={() => route(p)}
    >
      {pageName(p, false)}
    </button>
  )
  return (
    <div className="portal">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Glass className="portal-bar" bezel={14} depth={34} frost={12} role="banner">
        <span className="glint" data-on={loading} />
        <button type="button" className="portal-brand" onClick={() => route(pages[0])}>
          <Mark url={data.agency.logo_url} name={data.agency.name} size={26} />
          <span className="truncate">{data.agency.name}</span>
        </button>
        {pages.length > 1 && !bare && (
          <nav aria-label="Main" className="portal-nav" ref={track}>
            {bead}
            {main.map(link)}
            {rest.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" data-bead="more" aria-current={beyond ? "page" : undefined}>
                    {beyond ? pageName(here, false) : "More"}
                    <ChevronDown size={14} className="text-ink-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {rest.map((p) => (
                    <DropdownMenuItem key={p} active={p === page} onSelect={() => route(p)}>
                      {pageName(p, false)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </nav>
        )}
        <span className="flex-1" />
        {!preview && <ClientPicker />}
        <StorePicker />
        <ThemeButton />
        {data.role !== "viewer" && !bare && <Notices />}
        <AccountMenu />
      </Glass>
      <main
        id="main"
        className="page portal-page page-client tone"
        style={tone(colour)}
        key={shown}
        ref={content}
        data-near={near}
        tabIndex={-1}
        aria-busy={loading}
      >
        {children}
      </main>
      {!bare && <Dock />}
      {leave && client && (
        <Glass
          className="preview-bar"
          role="region"
          aria-label="Portal preview"
          bezel={14}
          depth={34}
          frost={12}
        >
          <Eye size={17} className="ml-1 text-ink-3" />
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <span className="max-sm:hidden">You’re seeing what</span>
            <Logo client={client} size={20} />
            <b className="truncate font-medium">{client.name}</b>
            <span className="max-sm:hidden">sees</span>
          </span>
          <Button size="sm" variant="outline" onClick={leave}>
            <X /> Exit preview
          </Button>
        </Glass>
      )}
    </div>
  )
}
