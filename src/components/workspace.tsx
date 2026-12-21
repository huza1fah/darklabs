"use client"
import { useEffect, useRef, useState, useCallback } from "react"
import { toast } from "sonner"
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Download,
  Upload,
  ChartNoAxesCombined,
  ListChecks,
  HeartPulse,
  Megaphone,
  Tags,
  Workflow,
  Users,
  LayoutGrid,
  ShoppingBag,
  Package,
  SquareCheckBig,
  FileChartColumn,
  Settings2,
  Sparkles,
  PanelLeft,
  Search,
  Bell,
  Plus,
  UsersRound,
  LogOut,
  Store,
  MessagesSquare,
  ShieldCheck,
  Monitor,
} from "lucide-react"
import { type Workspace, type Portal, type Persona, dateBefore, roles, today } from "@/lib/models"
import {
  Context,
  api,
  query,
  RequestError,
  type Scope,
  type Page,
  type Modal,
  Mark,
  Logo,
  Choice,
  Menu,
  initial,
  date,
  storeState,
  useApp,
} from "./shared"
import { ThemeToggleButton } from "./ui/theme-toggle-button"
import { Loading, SignIn, demoLogin } from "./sign-in"
import { Button } from "./ui/button"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu"
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet"
import { Overview, ClientTable } from "./analytics"
import { Sections, Onboarding } from "./sections"
import { Modals } from "./modals"
const pages = {
  Overview: LayoutGrid,
  Clients: Users,
  Orders: ShoppingBag,
  Products: Package,
  Profit: ChartNoAxesCombined,
  "Action centre": ListChecks,
  Advertising: Megaphone,
  "Account health": HeartPulse,
  Listings: Tags,
  Automations: Workflow,
  Tasks: SquareCheckBig,
  Reports: FileChartColumn,
  Updates: MessagesSquare,
  Stores: Store,
  Team: UsersRound,
  Assistant: Sparkles,
  Settings: Settings2,
}
export function navigation(d: Workspace): Page[] {
  if (d.role === "viewer") return ["Reports"]
  const staff = d.role !== "owner"
  return [
    "Overview",
    ...(staff ? ["Clients" as const] : []),
    "Orders",
    "Products",
    "Profit",
    "Advertising",
    "Listings",
    "Account health",
    ...(staff ? ["Action centre" as const] : []),
    ...(d.role === "admin" ? ["Automations" as const] : []),
    "Tasks",
    "Reports",
    ...(d.agency.branding.assistant !== false ? ["Assistant" as const] : []),
    "Updates",
    "Stores",
    ...(d.role === "admin" ? ["Team" as const, "Settings" as const] : []),
  ]
}

function Side() {
  const { data, staff, page, route, client, show } = useApp()
  const main = navigation(data).filter(
    (p) => !["Team", "Settings"].includes(p) && (!staff || p !== "Updates"),
  )
  const nav = (p: Page) => {
    const Icon = pages[p],
      n =
        p === "Tasks"
          ? data.tasks.filter((t) => t.status !== "done").length
          : p === "Action centre"
            ? data.actions.length
            : 0
    return (
      <button
        key={p}
        className={"navitem " + (page === p ? "active" : "")}
        onClick={() =>
          route(
            p,
            p === "Clients" || p === "Team" || p === "Settings" || (p === "Overview" && staff)
              ? { clientId: "", storeId: "" }
              : {},
          )
        }
      >
        <Icon />
        <span>{p}</span>
        {n > 0 && <em>{n}</em>}
      </button>
    )
  }
  return (
    <div className="side-inner">
      <button
        className="brand"
        onClick={() => route(main[0], { clientId: staff ? "" : data.clientId, storeId: "" })}
      >
        <Mark url={data.agency.logo_url} />
        <span>{data.agency.name}</span>
      </button>
      <div className="side-scroll">
        <div className="nav-heading">{staff ? "Workspace" : "Client portal"}</div>
        <nav>{main.map(nav)}</nav>
        {staff && (
          <>
            <div className="side-rule" />
            <div className="nav-heading">
              Clients
              {data.role === "admin" && (data.canInvite || data.internalClients) && (
                <button aria-label="Add client" onClick={() => show({ kind: "client" })}>
                  <Plus size={16} />
                </button>
              )}
            </div>
            <nav className="clientnav">
              {data.clients.map((c) => (
                <button
                  key={c.id}
                  className={"navitem " + (client?.id === c.id ? "chosen" : "")}
                  onClick={() => route("Overview", { clientId: c.id, storeId: "" })}
                >
                  <Logo client={c} size={23} />
                  <span>{c.name}</span>
                  {!data.portalOnly && (
                    <i className={"dot " + storeState(data.stores.filter((s) => s.client_id === c.id))} />
                  )}
                </button>
              ))}
            </nav>
          </>
        )}
      </div>
      <nav className="side-bottom">
        {data.role === "admin" && (
          <>
            {nav("Team")}
            {nav("Settings")}
          </>
        )}
        {data.demo && (
          <button className="demo-mode" onClick={() => show({ kind: "roles" })}>
            <Monitor size={16} />
            <span>Demo workspace</span>
            <ChevronsUpDown size={15} />
          </button>
        )}
        {data.agency.branding.support && (
          <a className="navitem" href={"mailto:" + data.agency.branding.support}>
            Contact support
          </a>
        )}
        {data.agency.branding.legal && (
          <a className="navitem" rel="noreferrer" href={data.agency.branding.legal}>
            Terms & privacy
          </a>
        )}
      </nav>
    </div>
  )
}

function Top({ toggle }: { toggle: () => void }) {
  const { data, staff, page, route, client, show, logout } = useApp()
  const alert =
    data.role !== "viewer" &&
    (data.notices.length > 0 ||
      data.actions.length > 0 ||
      data.stores.some((s) => s.status === "reconnect") ||
      !!data.dashboard?.totals.attention ||
      data.tasks.some((t) => t.status !== "done" && t.due_date && t.due_date <= today()))
  return (
    <header className="top">
      <div className="crumb">
        <button aria-label="Toggle navigation" onClick={toggle}>
          <PanelLeft size={19} />
        </button>
        <i />
        <button
          className="crumb-root"
          onClick={() =>
            route(data.role === "viewer" ? "Reports" : "Overview", staff ? { clientId: "", storeId: "" } : {})
          }
        >
          {staff ? "Workspace" : client?.name || "Client portal"}
        </button>
        <ChevronRight size={14} />
        <strong>{page}</strong>
      </div>
      <div className="tools">
        <button
          className="searchbar"
          onClick={() => show({ kind: "search" })}
          aria-label="Search workspace"
          aria-keyshortcuts="Control+k Meta+k"
        >
          <Search size={16} />
          <span>Search...</span>
          <kbd>Ctrl K</kbd>
        </button>
        <ThemeToggleButton />
        {data.role !== "viewer" && (
          <button aria-label="Notifications" className="bell" onClick={() => show({ kind: "notice" })}>
            <Bell size={19} />
            {alert && <i />}
          </button>
        )}
        <i />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="profile" aria-label="Account menu">
              <span className="avatar">{initial(data.user.name)}</span>
              <ChevronDown size={14} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-56">
            <DropdownMenuLabel>
              {data.user.name}
              <small className="block text-muted-foreground font-normal">{data.user.email}</small>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <Choice onClick={() => show({ kind: "profile" })}>
              <ShieldCheck /> {data.demo ? roles[data.role] : "Account settings"}
            </Choice>
            {data.demo && (
              <Choice onClick={() => show({ kind: "roles" })}>
                <Monitor />
                Switch demo account
              </Choice>
            )}
            {data.agencies.length > 1 &&
              data.agencies.map((a) => (
                <Choice
                  key={a.id}
                  active={a.id === data.agency.id}
                  onClick={() => route("Overview", { agencyId: a.id, clientId: "", storeId: "" })}
                >
                  {a.name}
                </Choice>
              ))}
            <DropdownMenuSeparator />
            <Choice onClick={logout}>
              <LogOut />
              Sign out
            </Choice>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}

function Heading() {
  const { data, page, route, staff, client, scope, show } = useApp()
  const admin = data.role === "admin",
    stores = data.stores.filter((s) => s.client_id === client?.id)
  const filters = !["Team", "Settings", "Clients"].includes(page)
  const dated =
    ["Overview", "Products", "Orders", "Profit", "Action centre", "Advertising", "Listings"].includes(page) ||
    (page === "Assistant" && !!data.dashboard?.perStore.length)
  const label =
    page === "Overview"
      ? client?.name || "Agency overview"
      : page === "Team"
        ? "Team & access"
        : page === "Updates" && staff
          ? "Notes & updates"
          : page
  const days = Math.round((Date.parse(scope.end) - Date.parse(scope.start)) / 86400000) + 1
  const dateLabel =
    scope.end === today() && [7, 14, 30, 90].includes(days)
      ? "Last " + days + " days"
      : date(scope.start) + " – " + date(scope.end)
  const needsClient = ["Tasks", "Reports", "Updates", "Assistant"].includes(page) && !data.clients.length
  const action =
    page === "Clients" || needsClient
      ? admin
        ? "client"
        : null
      : page === "Team" && admin && data.canInvite
        ? "invite"
        : page === "Updates" && staff
          ? "note"
          : page === "Reports" && staff
            ? "report"
            : page === "Tasks" && staff
              ? "task"
              : null
  return (
    <>
      {staff && client && (
        <button className="link back" onClick={() => route("Overview", { clientId: "", storeId: "" })}>
          <ArrowLeft size={15} /> Agency overview
        </button>
      )}
      <div className="heading">
        <h1>
          {page === "Overview" && client && <Logo client={client} size={32} />}
          {label}
        </h1>
        <div className="filters">
          {filters &&
            data.clients.length > 0 &&
            data.role !== "viewer" &&
            (staff || data.clients.length > 1) && (
              <Menu
                label={client?.name || "All clients"}
                icon={client ? <Logo size={17} client={client} /> : <Users size={16} />}
              >
                {staff && (
                  <Choice active={!client} onClick={() => route(page, { clientId: "", storeId: "" })}>
                    <Users />
                    All clients
                  </Choice>
                )}
                {data.clients.map((c) => (
                  <Choice
                    key={c.id}
                    active={c.id === client?.id}
                    onClick={() => route(page, { clientId: c.id, storeId: "" })}
                  >
                    <Logo size={18} client={c} />
                    {c.name}
                  </Choice>
                ))}
              </Menu>
            )}
          {filters && (dated || page === "Account health" || page === "Automations") && stores.length > 1 && (
            <Menu label={stores.find((s) => s.id === scope.storeId)?.name || "All stores"} icon={<Store />}>
              <Choice active={!scope.storeId} onClick={() => route(page, { storeId: "" })}>
                All stores
              </Choice>
              {stores.map((s) => (
                <Choice
                  key={s.id}
                  active={s.id === scope.storeId}
                  onClick={() => route(page, { storeId: s.id })}
                >
                  {s.name}
                </Choice>
              ))}
            </Menu>
          )}
          {dated && (
            <Menu label={dateLabel} icon={<CalendarDays />}>
              {[7, 14, 30, 90].map((n) => (
                <Choice
                  key={n}
                  active={scope.end === today() && n === days}
                  onClick={() => route(page, { start: dateBefore(n), end: today() })}
                >
                  Last {n} days
                </Choice>
              ))}
              <DropdownMenuSeparator />
              <Choice onClick={() => show({ kind: "dates" })}>Custom dates</Choice>
            </Menu>
          )}
          {staff && page === "Products" && data.stores.length > 0 && (
            <Button variant="outline" onClick={() => show({ kind: "cost-import" })}>
              <Upload />
              Import costs
            </Button>
          )}
          {dated && ["Overview", "Orders", "Products", "Profit"].includes(page) && (
            <Button onClick={() => show({ kind: "export" })}>
              <Download />
              Export
            </Button>
          )}
          {action && (action !== "client" || data.canInvite || data.internalClients) && (
            <Button onClick={() => show({ kind: action })}>
              <Plus />
              {
                {
                  client: "Add client",
                  task: "New task",
                  invite: "Invite member",
                  note: "Add note",
                  report: "New report",
                }[action]
              }
            </Button>
          )}
        </div>
      </div>
      {staff && client && (
        <div className="client-tabs">
          {(["Overview", "Stores", "Updates", "Reports", "Tasks"] as Page[]).map((p) => (
            <button key={p} className={p === page ? "selected" : ""} onClick={() => route(p)}>
              {p === "Updates" ? "Notes & updates" : p}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

type Nav = { page: Page; scope: Scope; attention: boolean }
function locationNav(): Nav {
  const p = new URLSearchParams(window.location.search)
  const page = p.get("page") as Page
  return {
    page: p.has("ebay") ? "Stores" : Object.hasOwn(pages, page) ? page : "Overview",
    attention: p.get("attention") === "true",
    scope: {
      agencyId: p.get("agencyId") || "",
      clientId: p.get("clientId") || "",
      storeId: p.get("storeId") || "",
      start: p.get("start") || dateBefore(30),
      end: p.get("end") || today(),
    },
  }
}

export function WorkspaceApp() {
  const [nav, setNav] = useState<Nav>(),
    [data, setData] = useState<Workspace>(),
    [modal, show] = useState<Modal | null>(null),
    [signin, setSignin] = useState<{
      demo?: boolean
      token?: string
      issue?: string
      brand?: Portal
      recovery?: boolean
      reset?: string
    }>(),
    [busy, setBusy] = useState(false),
    [collapsed, collapse] = useState(false),
    [mobile, setMobile] = useState(false),
    [loading, setLoading] = useState(false)
  const started = useRef(false),
    recovery = useRef(false),
    generation = useRef(0)
  const load = useCallback(async (n: Nav, auto = false, silent = false) => {
    const version = ++generation.current
    if (!silent) setLoading(true)
    try {
      if (auto) {
        const params = new URLSearchParams(location.search)
        const portal = params.get("portal")
        const session = await api<{ signedIn: boolean; demo: boolean; recovery: boolean; brand?: Portal }>(
          "/api/platform/session?" + query({ portal }),
        )
        recovery.current = session.recovery
        if (session.brand) n.scope.agencyId = session.brand.id
        if (!session.signedIn) {
          if (session.demo && !params.has("signedout")) await demoLogin("admin")
          else {
            setSignin({ demo: session.demo, brand: session.brand, recovery: session.recovery })
            return
          }
        }
      }
      const result = await api<Workspace>("/api/platform/workspace?" + query(n.scope))
      if (generation.current !== version) return
      if (!navigation(result).includes(n.page)) n.page = navigation(result)[0]
      if (result.role === "viewer")
        show((current) =>
          current && ["view-report", "profile", "search", "roles"].includes(current.kind) ? current : null,
        )
      n.scope = {
        ...n.scope,
        agencyId: result.agency.id,
        clientId: result.clientId || "",
        storeId: result.storeId || "",
      }
      setNav({ ...n })
      setData(result)
      setSignin(undefined)
      document.documentElement.style.setProperty("--brand", result.agency.brand_color)
      document.title = result.agency.name + " · " + n.page
      const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
      if (icon) icon.href = result.agency.branding.favicon || "/icon.svg"
    } catch (e) {
      if (generation.current !== version) return
      const err = e as RequestError
      if (err.status === 401) {
        setSignin({ demo: err.demo, recovery: recovery.current })
        setData(undefined)
      } else if (err.status === 403 || auto) {
        setData(undefined)
        setSignin({ issue: err.message })
      } else toast.error(err.message)
    } finally {
      if (generation.current === version) setLoading(false)
    }
  }, [])
  useEffect(() => {
    if (!started.current) {
      started.current = true
      const p = new URLSearchParams(location.search)
      const fragment = new URLSearchParams(location.hash.slice(1))
      const recoveryToken = fragment.get("reset")
      if (recoveryToken) {
        history.replaceState(null, "", "/?signedout=1")
        setSignin({ reset: recoveryToken, recovery: true })
      } else if (fragment.has("invite") || p.has("invite")) {
        history.replaceState(null, "", "/?signedout=1")
        setSignin({ token: fragment.get("invite") || p.get("invite") || "invalid" })
      } else {
        load(locationNav(), true)
        if (p.has("ebay")) {
          p.get("ebay") === "connected"
            ? toast.success("eBay connected. Import queued.")
            : toast.error(p.get("ebay"))
        }
      }
    }
    const pop = () => {
      show(null)
      load(locationNav())
    }
    window.addEventListener("popstate", pop)
    return () => window.removeEventListener("popstate", pop)
  }, [load])
  useEffect(() => {
    if (!data || signin) return
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        if (!e.repeat)
          show((current) => (current?.kind === "search" ? null : (current ?? { kind: "search" })))
      }
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [data, signin])
  useEffect(() => {
    if (!data || !nav || busy || loading) return
    const timer = setInterval(
      () => {
        if (!document.hidden) load(nav, false, true)
      },
      data.stores.some((s) => s.status === "importing") ? 6000 : 60000,
    )
    return () => clearInterval(timer)
  }, [data, nav, busy, loading, load])
  if (signin) return <SignIn {...signin} />
  if (!nav || !data) return <Loading />
  const { page, scope, attention } = nav,
    staff = data.role === "admin" || data.role === "operator",
    client = data.clients.find((c) => c.id === scope.clientId)
  const route = (page: Page, patch: Partial<Scope> = {}, attention = false) => {
    const n = { page, scope: { ...scope, ...patch }, attention }
    show(null)
    setMobile(false)
    history.pushState(null, "", "/?" + query({ ...n.scope, page, attention }))
    if (Object.keys(patch).length) load(n)
    else {
      generation.current++
      setLoading(false)
      setNav(n)
    }
    window.scrollTo(0, 0)
  }
  const reload = () => load(nav, false, true)
  async function mutate(action: string, body: Record<string, unknown>, message?: string) {
    if (busy) return
    setBusy(true)
    try {
      const result = await api("/api/platform/" + action, {
        agencyId: scope.agencyId,
        clientId: scope.clientId,
        ...body,
      })
      if (action === "connect") {
        location.assign(result.url)
        return
      }
      const invitation = typeof result.sent === "boolean" && !!result.email
      show(invitation ? { kind: "link", ...result } : null)
      if (message && !invitation) toast.success(message)
      await reload()
      return result
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const logout = () =>
    api("/api/auth/sign-out", {})
      .then(() => location.replace("/?signedout=1"))
      .catch((e) => toast.error(e.message))
  const switchRole = async (key: Persona) => {
    try {
      setBusy(true)
      await api("/api/auth/sign-out", {})
      await demoLogin(key)
      location.replace("/")
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }
  const onboarding =
    data.role === "owner" &&
    (!client?.business_confirmed || !data.stores.some((s) => s.client_id === client.id))
  return (
    <Context.Provider
      value={{
        data,
        staff,
        scope,
        page,
        route,
        attention,
        show,
        switchRole,
        logout,
        mutate,
        busy,
        reload,
        client,
      }}
    >
      <div className={"shell " + (collapsed ? "collapsed" : "")}>
        <aside>
          <Side />
        </aside>
        <Sheet open={mobile} onOpenChange={setMobile}>
          <SheetContent side="left" className="w-64 p-0">
            <SheetTitle className="sr-only">Workspace menu</SheetTitle>
            <div
              className="h-full min-h-0"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("button")) setMobile(false)
              }}
            >
              <Side />
            </div>
          </SheetContent>
        </Sheet>
        <div className="main">
          <Top toggle={() => (window.innerWidth <= 940 ? setMobile(true) : collapse(!collapsed))} />
          {loading && <div className="progress-line" />}
          <main className="content">
            {onboarding && (page === "Overview" || page === "Stores") ? (
              <Onboarding />
            ) : (
              <>
                <Heading />
                {page === "Overview" ? (
                  <Overview />
                ) : page === "Clients" ? (
                  <ClientTable full />
                ) : (
                  <Sections key={JSON.stringify([page, scope.agencyId, scope.clientId, scope.storeId])} />
                )}
              </>
            )}
          </main>
        </div>
        {modal && <Modals key={modal.kind} modal={modal} />}
      </div>
    </Context.Provider>
  )
}
