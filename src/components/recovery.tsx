"use client"
import { useState, type FormEvent } from "react"
import { ArrowLeft, ArrowRight, MailCheck, LoaderCircle, CheckCircle2 } from "lucide-react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Field, api, RequestError } from "./shared"

export function Recovery({ token, back }: { token?: string; back: () => void }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState("")
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get("password"))
    setError("")
    if (token && password !== form.get("confirm")) return setError("The passwords don’t match.")
    setBusy(true)
    try {
      if (token) await api("/api/auth/reset-password", { token, newPassword: password })
      else await api("/api/auth/request-password-reset", { email: String(form.get("email")).trim() })
      setDone(true)
    } catch (err) {
      setError(
        err instanceof RequestError && err.status === 429
          ? "Too many attempts. Please wait a few minutes."
          : token && err instanceof RequestError && err.status === 400
            ? "This link is invalid or has expired. Request a new link from the sign-in page."
            : "We couldn’t complete the request. Try again or contact your agency.",
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {done ? (
        <div role="status" className="flow">
          {token ? <CheckCircle2 className="text-primary" /> : <MailCheck className="text-primary" />}
          <h1>{token ? "Password updated" : "Check your inbox"}</h1>
          <p className="muted">
            {token
              ? "You’ve been signed out on all devices. Sign in with your new password."
              : "If that address belongs to a workspace account, a private reset link will arrive shortly. It expires in 15 minutes."}
          </p>
        </div>
      ) : (
        <>
          <h1>{token ? "Choose a new password" : "Reset password"}</h1>
          <p className="muted">
            {token
              ? "Use 10 to 128 characters. All existing sessions will end."
              : "Enter the email address you use for this workspace."}
          </p>
          <form className="flow" onSubmit={submit}>
            {token ? (
              <>
                <Field label="New password">
                  <Input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    minLength={10}
                    maxLength={128}
                    required
                  />
                </Field>
                <Field label="Confirm password">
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
              <Field label="Email address">
                <Input name="email" autoComplete="email" type="email" maxLength={254} required />
              </Field>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <Button disabled={busy} type="submit">
              {busy ? (
                <LoaderCircle className="animate-spin" />
              ) : token ? (
                "Update password"
              ) : (
                "Send reset link"
              )}
              <ArrowRight />
            </Button>
          </form>
        </>
      )}
      <button type="button" disabled={busy} className="link mx-auto" onClick={back}>
        <ArrowLeft size={15} />
        Back to sign in
      </button>
    </>
  )
}
