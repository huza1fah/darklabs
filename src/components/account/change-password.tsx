"use client"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { api } from "@/lib/client"
import { Field, Problem } from "../bits"
import { Button } from "../ui/button"
import { Input } from "../ui/input"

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
    if (newPassword !== values.get("confirm")) return setError("The two new passwords don’t match.")
    if (newPassword === currentPassword) return setError("Choose a different password.")
    setBusy(true)
    setError("")
    try {
      await api("/api/auth/change-password", { currentPassword, newPassword })
      form.reset()
      form.closest("details")?.removeAttribute("open")
      toast.success("Password changed. Other devices have been signed out.")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Your password wasn’t changed. Try again.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <details>
      <summary className="font-medium">Change password</summary>
      <form className="mt-4 grid gap-4" onSubmit={submit}>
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
        <Field label="New password" hint="At least 10 characters">
          <Input
            type="password"
            autoComplete="new-password"
            name="newPassword"
            required
            minLength={10}
            maxLength={128}
          />
        </Field>
        <Field label="Repeat the new password">
          <Input
            type="password"
            autoComplete="new-password"
            name="confirm"
            required
            minLength={10}
            maxLength={128}
          />
        </Field>
        {error && <Problem>{error}</Problem>}
        <p className="text-sm text-ink-3">Saving signs you out on other devices.</p>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving" : "Save password"}
        </Button>
      </form>
    </details>
  )
}
