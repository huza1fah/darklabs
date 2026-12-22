"use client"
import { useEffect, useMemo, useRef, useState, type ComponentProps, type FormEvent } from "react"
import { motion, useReducedMotion, useSpring } from "motion/react"
import { LoaderCircle } from "lucide-react"
import { brandVariables } from "@/lib/color"
import { api, query } from "@/lib/client"
import { address } from "@/lib/location"
import { personas, roles, type Persona, type Portal, type Role } from "@/lib/models"
import type { Page } from "../app"
import { Avatar, Field, Mark, Problem } from "../bits"
import { Glass } from "../glass/lens"
import { useRoom, useScene } from "../glass/room"
import type { Beam } from "../glass/room-engine"
import { ThemeButton } from "../shell/theme-button"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Recovery } from "./recovery"

export const login = (email: string, password: string) => api("/api/auth/sign-in/email", { email, password })
export const demoLogin = (key: Persona) => login(key + "@darklabs.test", "DarkLabs-Local-Demo!")

type Invite = {
  email: string
  agency: string
  role: Role
  client?: string
  existing: boolean
  brand_color: string
  logo_url: string
}
const fallback = "#6455e9"

function doorway(colour: string): Beam[] {
  return [
    { id: "agency", colour, x: 0.5, y: 0.34, size: 0.95, power: 0.86 },
    { id: "agency-low", colour, x: 0.5, y: 1.16, size: 0.7, power: 0.4 },
  ]
}

/** One light, waiting. It divides into the clients' lights once the workspace opens. */
export function Loading() {
  const room = useRoom()
  const beams = useMemo(() => doorway(fallback), [])
  useScene(beams, fallback)
  useEffect(() => {
    room.busy(true)
    return () => room.busy(false)
  }, [room])
  return (
    <main className="doorway" aria-busy="true">
      <p role="status" className="sr-only">
        Opening your workspace
      </p>
      <span className="grid place-items-center">
        <Mark size={44} />
      </span>
    </main>
  )
}

/** Pages worth returning to after signing in. A link in an email can point at any of them. */
const lasting: Page[] = [
  "Stores",
  "Settings",
  "Team",
  "Profit",
  "Products",
  "Action centre",
  "Reports",
  "Advertising",
  "Listings",
  "Account health",
  "Automations",
]

const what: Record<Role, string> = {
  admin: "You’ll have full access to the agency and every client.",
  operator: "You’ll manage this client’s stores, tasks and reports.",
  owner: "You’ll connect your eBay store and follow its sales, fees and profit here.",
  viewer: "You’ll be able to read the reports published for this business.",
}

export function SignIn({
  demo = false,
  recovery = false,
  reset,
  token,
  issue,
  brand,
}: {
  brand?: Portal
  demo?: boolean
  recovery?: boolean
  reset?: string
  token?: string
  issue?: string
}) {
  const [recover, setRecover] = useState(!!reset)
  const [invite, setInvite] = useState<Invite>()
  const [error, setError] = useState(issue || "")
  const [busy, setBusy] = useState(false)
  const tried = useRef(false)
  /** The server's answer to the invitation. It works once, so another try after that only signs in. */
  const accepted = useRef<{ agencyId?: string; clientId?: string | null }>(undefined)
  const agency = invite?.agency || brand?.name || "DarkLabs"
  const colour = invite?.brand_color || brand?.brand_color || fallback
  const joining = !!invite && !invite.existing
  const beams = useMemo(() => doorway(colour), [colour])
  useScene(beams, colour)
  useEffect(() => {
    for (const [name, value] of Object.entries(brandVariables(colour)))
      document.documentElement.style.setProperty(name, value)
  }, [colour])
  useEffect(() => {
    if (token)
      // Sent in the body, so the token never appears in an address.
      api("/api/platform/invitation", { token })
        .then(setInvite)
        .catch((e) => setError(e.message))
  }, [token])
  useEffect(() => {
    document.title = (token ? "Join" : "Sign in") + " · " + agency
  }, [agency, token])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const email = invite?.email || String(f.get("email"))
    const password = String(f.get("password"))
    setError("")
    setBusy(true)
    try {
      if (!invite || invite.existing) await login(email, password)
      if (invite) {
        const again = tried.current
        tried.current = true
        accepted.current ??= await api("/api/platform/accept", {
          token,
          name: f.get("name"),
          password: invite.existing ? undefined : password,
        }).catch((e) => {
          // The signal can drop just after the server accepted an earlier try. The new login then works.
          if (!again || invite.existing) throw e
          return login(email, password).catch(() => {
            throw e
          })
        })
        if (joining) await login(email, password)
        const { agencyId, clientId } = accepted.current!
        address.restart("/?" + query({ agencyId, clientId }))
      } else {
        const { page, ebay } = Object.fromEntries(address.query())
        address.restart(
          "/?" +
            query({
              agencyId: brand?.id,
              page: lasting.find((p) => p === page),
              ebay,
            }),
        )
      }
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  const enter = (key: Persona) => {
    setBusy(true)
    demoLogin(key)
      .then(() => address.restart("/"))
      .catch((e) => {
        setError(e.message)
        setBusy(false)
      })
  }

  const still = useReducedMotion()
  const x = useSpring(0, { stiffness: 90, damping: 22 })
  const y = useSpring(0, { stiffness: 90, damping: 22 })
  return (
    <main
      className="doorway"
      onPointerMove={(e) => {
        if (still || e.pointerType !== "mouse") return
        x.set((0.5 - e.clientX / window.innerWidth) * 90)
        y.set((0.5 - e.clientY / window.innerHeight) * 50)
      }}
    >
      <div className="absolute top-4 right-4 z-10">
        <ThemeButton />
      </div>
      <div className="doorway-stage">
        {/* The agency's name stands behind the glass and drifts with the pointer, so the pane bends the brand it belongs to. */}
        <motion.p
          aria-hidden
          className="doorway-name"
          style={
            { x, y, "--letters": Math.max(5, agency.length) } as ComponentProps<typeof motion.p>["style"]
          }
        >
          {agency}
        </motion.p>
        <Glass className="doorway-pane" bezel={34} depth={92} frost={15}>
          <div className="relative z-1 grid gap-6">
            <div className="flex items-center gap-2.5 text-lg font-semibold tracking-[-0.02em]">
              <Mark url={invite?.logo_url || brand?.logo_url} name={agency} size={30} />
              {agency}
            </div>
            {recover ? (
              <Recovery
                token={reset}
                back={() => (reset ? address.restart("/?signedout=1") : setRecover(false))}
              />
            ) : (
              <>
                <div>
                  <h1 className="text-2xl font-semibold tracking-[-0.024em]">
                    {invite
                      ? `Join ${invite.client || invite.agency}`
                      : token
                        ? error
                          ? "Your invitation didn’t open"
                          : "Checking your invitation"
                        : "Sign in"}
                  </h1>
                  {invite && <p className="mt-2 text-ink-2">{what[invite.role]}</p>}
                </div>
                {error && <Problem>{error}</Problem>}
                {token && !invite ? (
                  error ? (
                    <Button variant="outline" onClick={() => address.restart("/?signedout=1")}>
                      Go to sign in
                    </Button>
                  ) : (
                    <LoaderCircle className="animate-spin text-ink-3" aria-label="Checking" />
                  )
                ) : (
                  <form onSubmit={submit} className="grid gap-4">
                    {joining && (
                      <Field label="Your name">
                        <Input name="name" autoComplete="name" required maxLength={128} autoFocus />
                      </Field>
                    )}
                    <Field label="Email">
                      <Input
                        name="email"
                        type="email"
                        defaultValue={invite?.email}
                        readOnly={!!invite}
                        required
                        autoComplete="email"
                      />
                    </Field>
                    <Field
                      label={joining ? "Choose a password" : "Password"}
                      hint={joining ? "At least 10 characters" : undefined}
                    >
                      <Input
                        name="password"
                        type="password"
                        minLength={joining ? 10 : 1}
                        maxLength={128}
                        required
                        autoComplete={joining ? "new-password" : "current-password"}
                      />
                    </Field>
                    <Button size="lg" disabled={busy} className="mt-1">
                      {busy && <LoaderCircle className="animate-spin" />}
                      {joining ? "Create login" : invite ? "Accept invitation" : "Sign in"}
                    </Button>
                    {recovery && !token && (
                      <Button type="button" variant="link" disabled={busy} onClick={() => setRecover(true)}>
                        Forgot your password?
                      </Button>
                    )}
                  </form>
                )}
                {demo && !token && (
                  <div className="grid gap-2 border-t pt-5">
                    <p className="text-sm text-ink-2">Or open the demo as</p>
                    <div className="-mx-2 grid">
                      {(Object.keys(personas) as Persona[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          disabled={busy}
                          className="matter"
                          onClick={() => enter(key)}
                        >
                          <Avatar name={personas[key]} size={28} />
                          <span className="flex-1 text-sm font-medium">{personas[key]}</span>
                          <span className="text-xs text-ink-3">{roles[key]}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Glass>
      </div>
    </main>
  )
}
