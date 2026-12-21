"use client"
import { useState, useEffect, type FormEvent } from "react"
import { ArrowRight, LoaderCircle } from "lucide-react"
import { api, Field, Mark, query } from "./shared"
import { Recovery } from "./recovery"
import { AnimatedGradient } from "./fancy/animated-gradient"
import { ThemeToggleButton } from "./ui/theme-toggle-button"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { type Portal, type Persona, roles, personas, type Role } from "@/lib/models"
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
export function Loading() {
  return (
    <main className="centered">
      <div className="flex flex-col items-center gap-3">
        <Mark />
        <span className="font-semibold tracking-tight text-base">Opening workspace</span>
        <LoaderCircle className="animate-spin text-primary" size={18} />
      </div>
    </main>
  )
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
  const [invite, setInvite] = useState<Invite>(),
    [error, setError] = useState(issue || ""),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    if (token)
      api("/api/platform/invitation", { token })
        .then(setInvite)
        .catch((e) => setError(e.message))
  }, [token])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const email = invite?.email || String(f.get("email")),
      password = String(f.get("password"))
    setError("")
    setBusy(true)
    try {
      if (!invite || invite.existing) await login(email, password)
      if (invite) {
        const res = await api("/api/platform/accept", {
          token,
          name: f.get("name"),
          password: invite.existing ? undefined : password,
        })
        if (!invite.existing) await login(email, password)
        window.location.replace("/?" + query({ agencyId: res.agencyId, clientId: res.clientId }))
      } else {
        const page = new URLSearchParams(location.search).get("page")
        const destination = new URL("/", location.origin)
        if (brand) destination.searchParams.set("agencyId", brand.id)
        if (
          page &&
          [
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
          ].includes(page)
        )
          destination.searchParams.set("page", page)
        window.location.replace(destination.href)
      }
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <main className="centered auth-screen">
      <AnimatedGradient />
      <ThemeToggleButton />
      <section
        className="panel login"
        style={
          {
            "--primary": invite?.brand_color || brand?.brand_color,
            "--button-fill": invite?.brand_color || brand?.brand_color,
          } as React.CSSProperties
        }
      >
        <div className="brand">
          <Mark url={invite?.logo_url || brand?.logo_url} />
          {invite?.agency || brand?.name || "DarkLabs"}
        </div>
        {recover ? (
          <Recovery
            token={reset}
            back={() => (reset ? location.replace("/?signedout=1") : setRecover(false))}
          />
        ) : (
          <>
            <h1>{token ? (invite?.existing ? "Accept invitation" : "Join workspace") : "Welcome back"}</h1>
            <p className="muted">
              {invite
                ? roles[invite.role] + " · " + (invite.client || invite.agency)
                : token
                  ? "Verify your invitation to continue."
                  : "Sign in to your workspace."}
            </p>
            {error && <p className="error">{error}</p>}
            {token && !invite ? (
              error ? (
                <a className="link" href="/?signedout=1">
                  Back to sign in
                </a>
              ) : (
                <LoaderCircle className="animate-spin" />
              )
            ) : (
              <form onSubmit={submit} className="flow">
                {invite && !invite.existing && (
                  <Field label="Your name">
                    <Input name="name" autoComplete="name" required maxLength={128} />
                  </Field>
                )}
                <Field label="Email address">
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
                  label={
                    invite && !invite.existing ? "Create a password · 10 characters minimum" : "Password"
                  }
                >
                  <Input
                    name="password"
                    type="password"
                    minLength={invite && !invite.existing ? 10 : 1}
                    maxLength={128}
                    required
                    autoComplete={invite && !invite.existing ? "new-password" : "current-password"}
                  />
                </Field>
                <Button disabled={busy}>
                  {busy ? <LoaderCircle className="animate-spin" /> : invite ? "Join workspace" : "Sign in"}
                  <ArrowRight />
                </Button>
              </form>
            )}
            {recovery && !token && (
              <button type="button" className="link mx-auto" disabled={busy} onClick={() => setRecover(true)}>
                Forgot password?
              </button>
            )}
            {demo && !token && (
              <div className="flow border-t pt-4">
                <span className="muted text-xs font-semibold">DEMO ACCOUNTS</span>
                {(Object.keys(personas) as Persona[]).map((key) => (
                  <button
                    key={key}
                    disabled={busy}
                    className="flex justify-between hover:text-primary"
                    onClick={() => {
                      setBusy(true)
                      demoLogin(key)
                        .then(() => location.replace("/"))
                        .catch((e) => {
                          setError(e.message)
                          setBusy(false)
                        })
                    }}
                  >
                    {personas[key]}
                    <span className="muted">{roles[key]}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </main>
  )
}
