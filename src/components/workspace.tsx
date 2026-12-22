"use client"
import dynamic from "next/dynamic"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { MotionConfig } from "motion/react"
import { toast } from "sonner"
import { brandVariables } from "@/lib/color"
import { api, query, RequestError } from "@/lib/client"
import { matters as findMatters } from "@/lib/insight"
import { address } from "@/lib/location"
import { dateBefore, today, type Persona, type Portal, type Workspace } from "@/lib/models"
import { asOwner, narrow } from "@/lib/narrow"
import type { AssistantTool } from "@/reporting/types"
import { navigation, previewOnly, type AppState, type Modal, type Page, type Scope } from "./app"
import { demoLogin, Loading, SignIn } from "./account/sign-in"
import { useLensBudget } from "./glass/lens"
import { RoomProvider } from "./glass/room"
import { icons, pageName } from "./shell/icons"

/** Everything behind the login. It loads apart from the sign-in page, so an invitation opens quickly. */
let SignedIn: (typeof import("./signed-in"))["SignedIn"] | undefined
const signedIn = () =>
  import("./signed-in").then(
    (m) => void (SignedIn = m.SignedIn),
    () => {
      throw new RequestError(
        "The workspace didn’t finish loading. Check your connection and refresh the page.",
        0,
      )
    },
  )
/** Shows nothing. On the server it puts that code among the page's first downloads. */
const Early = dynamic(() => import("./signed-in").then(() => () => null))

type Nav = { page: Page; scope: Scope; attention: boolean }
type SignInState = {
  demo?: boolean
  token?: string
  issue?: string
  brand?: Portal
  recovery?: boolean
  reset?: string
}

function locationNav(): Nav {
  const p = address.query()
  const wanted = p.get("page")?.toLowerCase()
  const page = (Object.keys(icons) as Page[]).find((name) => name.toLowerCase() === wanted)
  // eBay sends people back with the store they were connecting. That names the store, it doesn't filter the figures.
  const back = p.has("ebay")
  return {
    page: back ? "Stores" : (page ?? "Overview"),
    attention: p.get("attention") === "true",
    scope: {
      agencyId: p.get("agencyId") || "",
      clientId: p.get("clientId") || "",
      storeId: (!back && p.get("storeId")) || "",
      start: p.get("start") || dateBefore(30),
      end: p.get("end") || today(),
    },
  }
}
const same = (a: Scope, b: Scope) => query(a) === query(b)

export function WorkspaceApp({ returning }: { returning: boolean }) {
  return (
    <MotionConfig reducedMotion="user">
      <RoomProvider>
        <App />
      </RoomProvider>
      {returning && <Early />}
    </MotionConfig>
  )
}

function App() {
  const [nav, setNav] = useState<Nav>()
  const [data, setData] = useState<Workspace>()
  const [partial, setPartial] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [signin, setSignin] = useState<SignInState>()
  const [modal, setModal] = useState<{ value: Modal; open: boolean; key: number }>()
  const [reading, setReading] = useState<string | null>(null)
  const [asked, setAsked] = useState<AppState["asked"]>(null)
  const [preview, setPreview] = useState(false)
  const [setup, setSetup] = useState<"open" | "closed">()
  const [ebayProblem, setEbayProblem] = useState("")
  const [refusal, setRefusal] = useState("")
  const inDialog = useRef(false)
  useEffect(() => {
    inDialog.current = !!modal?.open
  }, [modal])
  const started = useRef(false)
  const recovery = useRef(false)
  const generation = useRef(0)
  /** Recent answers by scope. Lives in memory only and is dropped on every change, sign-out and error. */
  const cache = useRef(new Map<string, { at: number; data: Workspace }>())
  const hover = useRef(0)
  useLensBudget()

  const show = useCallback((value: Modal | null) => {
    setRefusal("")
    setModal((current) =>
      value ? { value, open: true, key: (current?.key ?? 0) + 1 } : current && { ...current, open: false },
    )
  }, [])

  const load = useCallback(async (scope: Scope, { auto = false, silent = false } = {}) => {
    const version = ++generation.current
    if (!silent) setLoading(true)
    try {
      if (auto) {
        const params = address.query()
        const portal = params.get("portal")
        const session = await api<{ signedIn: boolean; demo: boolean; recovery: boolean; brand?: Portal }>(
          "/api/platform/session?" + query({ portal }),
        )
        recovery.current = session.recovery
        if (session.brand) scope = { ...scope, agencyId: session.brand.id }
        if (!session.signedIn) {
          if (session.demo && !params.has("signedout")) await demoLogin("admin")
          else {
            setSignin({ demo: session.demo, brand: session.brand, recovery: session.recovery })
            return
          }
        }
      }
      const [result] = await Promise.all([
        api<Workspace>("/api/platform/workspace?" + query(scope)),
        signedIn(),
      ])
      if (generation.current !== version) return
      const settled: Scope = {
        ...scope,
        agencyId: result.agency.id,
        clientId: result.clientId || "",
        storeId: result.storeId || "",
      }
      const entry = { at: Date.now(), data: result }
      cache.current.set(query(scope), entry)
      cache.current.set(query(settled), entry)
      setNav((current) => {
        const next = current ?? { ...locationNav(), scope }
        const allowed = navigation(result)
        return { ...next, scope: settled, page: allowed.includes(next.page) ? next.page : allowed[0] }
      })
      setData(result)
      setPartial(false)
      setSignin(undefined)
      if (result.role === "viewer")
        setModal((m) => (m && ["profile", "search", "roles"].includes(m.value.kind) ? m : undefined))
    } catch (e) {
      if (generation.current !== version) return
      const err = e as RequestError
      if (err.status === 401) {
        cache.current.clear()
        setSignin({ demo: err.demo, recovery: recovery.current })
        setData(undefined)
      } else if (err.status === 403 || auto) {
        cache.current.clear()
        setData(undefined)
        setSignin({ issue: err.message })
      } else if (!silent) toast.error(err.message)
    } finally {
      if (generation.current === version) setLoading(false)
    }
  }, [])

  /** Shows the best answer already in memory, then asks the server. */
  const enter = useCallback(
    (next: Nav, current: Workspace | undefined, from?: Scope) => {
      setNav(next)
      const hit = cache.current.get(query(next.scope))
      const fresh = hit && Date.now() - hit.at < 60000
      const sameView =
        from &&
        query({ ...from, clientId: "", storeId: "" }) === query({ ...next.scope, clientId: "", storeId: "" })
      if (from && from.agencyId !== next.scope.agencyId) setData(undefined)
      else if (fresh) setData(hit.data)
      else if (current && sameView && next.scope.clientId && !next.scope.storeId) {
        const instant = narrow(current, next.scope.clientId)
        if (instant) setData(instant)
      }
      setPartial(!fresh)
      void load(next.scope, { silent: !!fresh })
    },
    [load],
  )

  useEffect(() => {
    if (!started.current) {
      started.current = true
      const p = address.query()
      const hash = address.hash()
      const reset = hash.get("reset")
      // Emailed invitations carry their token after the #, which keeps it out of server logs.
      const invite = hash.get("invite") ?? p.get("invite")
      if (reset || invite !== null) {
        // A one-use token leaves the address bar before anything else happens.
        address.replace("/?signedout=1")
        setSignin(reset ? { reset, recovery: true } : { token: invite || "invalid" })
      } else {
        if (!p.has("signedout")) signedIn().catch(() => {})
        const first = locationNav()
        setNav(first)
        void load(first.scope, { auto: true })
        const outcome = p.get("ebay")
        if (outcome === "connected") toast.success("eBay connected. Your order history is importing.")
        else if (outcome) setEbayProblem(outcome)
      }
    }
  }, [load])

  // Refreshing the page must not repeat eBay's outcome. Someone who has to sign in first still gets to see it.
  const opened = !!data
  useEffect(() => {
    const p = address.query()
    if (!opened || !p.has("ebay")) return
    p.delete("ebay")
    p.delete("storeId")
    p.set("page", "Stores")
    address.replace("/?" + p)
  }, [opened])

  // Someone signing in needs the workspace next, so it arrives while they type.
  useEffect(() => {
    if (!signin) return
    const timer = setTimeout(() => signedIn().catch(() => {}), 1500)
    return () => clearTimeout(timer)
  }, [signin])

  const latest = useRef({ nav, data })
  latest.current = { nav, data }
  useEffect(
    () =>
      address.onBack(() => {
        const { nav, data } = latest.current
        const next = locationNav()
        show(null)
        if (nav && same(nav.scope, next.scope)) setNav(next)
        else enter(next, data, nav?.scope)
      }),
    [enter, show],
  )

  useEffect(() => {
    if (!data || signin) return
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        if (e.repeat) return
        setModal((m) =>
          m?.open
            ? m.value.kind === "search"
              ? { ...m, open: false }
              : m
            : { value: { kind: "search" }, open: true, key: (m?.key ?? 0) + 1 },
        )
      }
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [data, signin])

  const importing = data?.stores.some((s) => s.status === "importing")
  const pace = !importing ? 60000 : data?.demo ? 1200 : 6000
  useEffect(() => {
    if (!data || !nav || busy || loading) return
    const timer = setInterval(() => {
      if (!document.hidden) void load(nav.scope, { silent: true })
    }, pace)
    return () => clearInterval(timer)
  }, [data, nav, busy, loading, load, pace])

  // Settings previews a colour by writing the same variables, so a poll must not put the saved one back.
  const brandColour = data?.agency.brand_color
  const favicon = data?.agency.branding.favicon
  useEffect(() => {
    if (!brandColour) return
    for (const [name, value] of Object.entries(brandVariables(brandColour)))
      document.documentElement.style.setProperty(name, value)
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (icon) icon.href = favicon || "/icon.svg"
  }, [brandColour, favicon])
  const staff = !!data && (data.role === "admin" || data.role === "operator") && !preview
  useEffect(() => {
    if (data && nav) document.title = pageName(nav.page, staff) + " · " + data.agency.name
  }, [data, nav, staff])
  useEffect(() => {
    const scroll = () => document.documentElement.classList.toggle("scrolled", window.scrollY > 6)
    scroll()
    window.addEventListener("scroll", scroll, { passive: true })
    return () => window.removeEventListener("scroll", scroll)
  }, [])

  const view = useMemo(
    () => (data && preview && nav?.scope.clientId ? asOwner(data, nav.scope.clientId) : data),
    [data, preview, nav?.scope.clientId],
  )
  const days = nav ? Math.round((Date.parse(nav.scope.end) - Date.parse(nav.scope.start)) / 86400000) + 1 : 30
  const matters = useMemo(() => (view ? findMatters(view, { today: today(), days }) : []), [view, days])

  if (signin) return <SignIn {...signin} />
  if (!nav || !data || !view || !SignedIn) return <Loading />
  const { page, scope, attention } = nav
  const client = view.clients.find((c) => c.id === scope.clientId)

  const route: AppState["route"] = (page, patch = {}, attention = false) => {
    const next: Nav = { page, scope: { ...scope, ...patch }, attention }
    show(null)
    setEbayProblem("")
    if (page !== "Reports") setReading(null)
    address.push(query({ ...next.scope, page, attention }))
    if (same(scope, next.scope)) setNav(next)
    else enter(next, data, scope)
    window.scrollTo(0, 0)
  }
  const prefetch: AppState["prefetch"] = (patch) => {
    const next = { ...scope, ...patch }
    const key = query(next)
    clearTimeout(hover.current)
    if (preview || same(scope, next) || Date.now() - (cache.current.get(key)?.at ?? 0) < 60000) return
    // A short pause separates intent from a pointer passing over.
    hover.current = window.setTimeout(() => {
      const version = generation.current
      api<Workspace>("/api/platform/workspace?" + query(next))
        .then(
          (result) =>
            version === generation.current && cache.current.set(key, { at: Date.now(), data: result }),
        )
        .catch(() => {})
    }, 90)
  }
  const reload = () => {
    cache.current.clear()
    return load(scope, { silent: true })
  }
  const mutate: AppState["mutate"] = async (action, body, message) => {
    if (preview) {
      toast.info(previewOnly)
      return
    }
    if (busy) return
    setBusy(true)
    setRefusal("")
    try {
      const result = await api("/api/platform/" + action, {
        agencyId: scope.agencyId,
        clientId: scope.clientId,
        ...body,
      })
      const invitation = typeof result.sent === "boolean" && !!result.email
      show(invitation ? { kind: "link", ...result } : null)
      if (message && !invitation) toast.success(message)
      await reload()
      return result
    } catch (e) {
      const { message } = e as Error
      if (inDialog.current) setRefusal(message)
      else toast.error(message)
    } finally {
      setBusy(false)
    }
  }
  const logout = () =>
    void api("/api/auth/sign-out", {})
      .then(() => address.restart("/?signedout=1"))
      .catch((e) => toast.error(e.message))
  const switchRole = async (key: Persona) => {
    try {
      setBusy(true)
      await api("/api/auth/sign-out", {})
      await demoLogin(key)
      address.restart("/")
    } catch (e) {
      toast.error((e as Error).message)
      setBusy(false)
    }
  }

  const stores = data.stores.filter((s) => s.client_id === client?.id)
  const unfinished =
    data.role === "owner" &&
    (!client?.business_confirmed ||
      !stores.length ||
      stores.every((s) => !s.last_synced_at && s.status !== "reconnect"))
  const onboarding =
    setup !== "closed" && (unfinished || setup === "open") && (page === "Overview" || page === "Stores")

  const state: AppState = {
    data: view,
    partial,
    staff,
    preview,
    scope,
    page,
    attention,
    reading,
    read: (id) => {
      setReading(id)
      if (page !== "Reports") route("Reports")
      else show(null)
      setReading(id)
    },
    route,
    prefetch,
    show: (value) => {
      if (value?.kind !== "preview") return show(value)
      setPreview(true)
      route("Overview", { clientId: value.clientId, storeId: "" })
    },
    switchRole,
    logout,
    mutate,
    refusal,
    busy,
    reload,
    ebayProblem,
    resume: () => {
      setSetup(undefined)
      route("Overview")
    },
    asked,
    ask: (tool: AssistantTool) => {
      setAsked({ tool, at: Date.now() })
      if (page !== "Assistant") route("Assistant")
      else show(null)
    },
    client,
    days,
    matters,
  }
  return (
    <SignedIn
      state={state}
      loading={loading}
      modal={modal}
      setup={
        onboarding
          ? {
              started: () => setSetup("open"),
              finish: () => {
                setSetup("closed")
                setEbayProblem("")
                // eBay returns people to the connection page. Setup ends at the dashboard, wherever it began.
                if (page !== "Overview") route("Overview")
              },
            }
          : undefined
      }
      leave={
        preview
          ? () => {
              setPreview(false)
              window.scrollTo(0, 0)
            }
          : undefined
      }
    />
  )
}
