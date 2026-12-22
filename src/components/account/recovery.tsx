"use client"
import { useState, type FormEvent } from "react"
import { LoaderCircle, MailCheck, ShieldCheck } from "lucide-react"
import { api, RequestError } from "@/lib/client"
import { Field, Problem } from "../bits"
import { Button } from "../ui/button"
import { Input } from "../ui/input"

export function Recovery({ token, back }: { token?: string; back: () => void }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get("password"))
    setError("")
    if (token && password !== form.get("confirm")) return setError("The two passwords don’t match.")
    setBusy(true)
    try {
      if (token) await api("/api/auth/reset-password", { token, newPassword: password })
      else await api("/api/auth/request-password-reset", { email: String(form.get("email")).trim() })
      setDone(true)
    } catch (err) {
      setError(
        err instanceof RequestError && err.status === 429
          ? "Too many attempts. Wait a few minutes, then try again."
          : token && err instanceof RequestError && err.status === 400
            ? "This link has expired or was already used. Request a new one from the sign-in page."
            : "The request didn’t go through. Try again, or contact your agency.",
      )
    } finally {
      setBusy(false)
    }
  }
  if (done)
    return (
      <div role="status" className="grid gap-3">
        {token ? <ShieldCheck className="text-good" /> : <MailCheck className="text-brand" />}
        <h1 className="text-2xl font-semibold">{token ? "Password updated" : "Check your inbox"}</h1>
        <p className="text-ink-2">
          {token
            ? "You’ve been signed out everywhere. Sign in with your new password."
            : "If that address has a login here, a reset link is on its way. It works once and expires in 15 minutes."}
        </p>
        <Button size="lg" className="mt-2" onClick={back}>
          Go to sign in
        </Button>
      </div>
    )
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">{token ? "Choose a new password" : "Reset your password"}</h1>
        <p className="mt-2 text-ink-2">
          {token
            ? "Saving it signs you out on every device."
            : "Enter the email you sign in with and we’ll send you a link."}
        </p>
      </div>
      <form className="grid gap-4" onSubmit={submit}>
        {token ? (
          <>
            <Field label="New password" hint="At least 10 characters">
              <Input
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={10}
                maxLength={128}
                required
              />
            </Field>
            <Field label="Repeat the new password">
              <Input
                name="confirm"
                type="password"
                autoComplete="new-password"
                minLength={10}
                maxLength={128}
                required
              />
            </Field>
          </>
        ) : (
          <Field label="Email">
            <Input name="email" autoComplete="email" type="email" maxLength={254} required />
          </Field>
        )}
        {error && <Problem>{error}</Problem>}
        <Button size="lg" disabled={busy} type="submit">
          {busy && <LoaderCircle className="animate-spin" />}
          {token ? "Save password" : "Send reset link"}
        </Button>
        <Button type="button" variant="link" disabled={busy} onClick={back}>
          Go to sign in
        </Button>
      </form>
    </>
  )
}
