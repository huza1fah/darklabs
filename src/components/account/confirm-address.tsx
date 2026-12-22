"use client"
import { useState, type FormEvent } from "react"
import { CircleCheck, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/client"
import { useApp } from "../app"
import { Field, Problem } from "../bits"
import { Button } from "../ui/button"
import { Input } from "../ui/input"

/** Reports only go to an address its owner has confirmed, with a code that lasts ten minutes. */
export function ConfirmAddress() {
  const { data, reload } = useApp()
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (data.emailVerified)
    return (
      <p className="flex items-center gap-2 text-sm text-ink-2">
        <CircleCheck size={16} className="text-good" /> Your email address is confirmed.
      </p>
    )
  async function send(body: { request: true } | { code: string }) {
    setBusy(true)
    setError("")
    try {
      await api("/api/platform/confirm-address", body)
      if ("code" in body) {
        toast.success("Email address confirmed")
        await reload()
      } else setSent(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="grid gap-3 rounded-[18px] bg-well p-4">
      <div>
        <h3 className="font-medium">Confirm your email address</h3>
        <p className="mt-0.5 text-sm text-ink-2" role="status">
          {sent
            ? `We sent an eight-digit code to ${data.user.email}. It works for ten minutes.`
            : "Report emails only go to confirmed addresses."}
        </p>
      </div>
      {error && <Problem>{error}</Problem>}
      {sent ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault()
            void send({ code: String(new FormData(e.currentTarget).get("code")) })
          }}
        >
          <Field label="Code" className="min-w-0 flex-1 basis-36">
            <Input
              name="code"
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{8}"
              maxLength={8}
              className="tabular"
            />
          </Field>
          <Button disabled={busy}>
            {busy && <LoaderCircle className="animate-spin" />}
            Confirm
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void send({ request: true })}>
            Send a new code
          </Button>
        </form>
      ) : (
        <Button
          variant="outline"
          className="justify-self-start"
          disabled={busy}
          onClick={() => void send({ request: true })}
        >
          {busy && <LoaderCircle className="animate-spin" />}
          Email me a code
        </Button>
      )}
    </section>
  )
}
