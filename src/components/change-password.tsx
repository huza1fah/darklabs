"use client"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { api, Field } from "./shared"
import { Input } from "./ui/input"
import { Button } from "./ui/button"

export function ChangePassword({ email }: { email: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const values = new FormData(form)
    const currentPassword = values.get("currentPassword")
    const newPassword = values.get("newPassword")
    if (newPassword !== values.get("confirm")) return setError("The new passwords don't match.")
    if (newPassword === currentPassword) return setError("Choose a different password.")
    setBusy(true)
    setError("")
    try {
      await api("/api/auth/change-password", { currentPassword, newPassword })
      form.reset()
      form.closest("details")?.removeAttribute("open")
      toast.success("Password changed. All other sessions have been signed out.")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t change your password.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium">Change password</summary>
      <form className="flow mt-4" onSubmit={submit}>
        <input type="text" hidden autoComplete="username" value={email} readOnly />
        <Field label="Current password">
          <Input
            type="password"
            autoComplete="current-password"
            name="currentPassword"
            required
            maxLength={128}
          />
        </Field>
        <Field label="New password (10–128 characters)">
          <Input
            type="password"
            autoComplete="new-password"
            name="newPassword"
            required
            minLength={10}
            maxLength={128}
          />
        </Field>
        <Field label="Confirm new password">
          <Input
            type="password"
            autoComplete="new-password"
            name="confirm"
            required
            minLength={10}
            maxLength={128}
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <small className="muted">Changing your password signs you out on other devices.</small>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </Button>
      </form>
    </details>
  )
}
