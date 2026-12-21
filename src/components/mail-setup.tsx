"use client"
import { useState } from "react"
import { Mail, LoaderCircle, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { providers, type Provider } from "@/lib/mail-providers"
import { Box, Field, useApp, api } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"

export function MailSettings() {
  const { data, show } = useApp()
  return (
    <section className="panel padded flex flex-wrap items-center gap-4">
      <div className="min-w-0 flex-1 basis-52">
        <h2>Email delivery</h2>
        <p className="muted mt-1 text-sm">
          {data.mailEnabled
            ? "A sender is configured. Invite people from Team and choose report recipients in Reports."
            : data.mailSetup
              ? "Connect a sender for invitations, password resets and scheduled reports."
              : "The platform administrator needs to configure an email sender."}
        </p>
      </div>
      {data.mailSetup && (
        <Button type="button" variant="outline" onClick={() => show({ kind: "mail-setup" })}>
          <Mail />
          {data.mailEnabled ? "Replace sender" : "Set up email"}
        </Button>
      )}
    </section>
  )
}

export function MailSetup() {
  const { data, show, mutate, busy } = useApp()
  const [provider, select] = useState<Provider>("resend")
  const [, host, fixed] = providers[provider]
  return (
    <Box
      title={data.mailEnabled ? "Replace email sender" : "Set up email"}
      close={() => {
        if (!busy) show(null)
      }}
      description="This sender handles invitations, password resets and reports for the whole installation. Use an address verified by your email provider."
    >
      <form
        className="flow"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          const body = Object.fromEntries(new FormData(e.currentTarget))
          void mutate("mail-setup", body, "SMTP login verified and sender saved")
        }}
      >
        <Field label="Email provider">
          <select name="provider" value={provider} onChange={(e) => select(e.target.value as Provider)}>
            {Object.entries(providers).map(([id, [name]]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Sender address">
          <Input required type="email" name="from" autoComplete="off" placeholder="reports@yourdomain.com" />
        </Field>
        <Field label="SMTP username">
          <Input
            key={provider}
            name="username"
            required
            autoComplete="off"
            readOnly={!!fixed}
            defaultValue={fixed}
          />
        </Field>
        <Field label={provider === "gmail" ? "App password" : "SMTP password or API key"}>
          <Input
            key={provider}
            type="password"
            required
            autoComplete="new-password"
            name="secret"
            maxLength={2048}
          />
        </Field>
        <p className="text-xs muted">
          The server checks the login at {host} over TLS, then encrypts the credentials. This check sends no
          email. Other SMTP providers can be configured on the server.
        </p>
        <hr />
        <Field label="Current DarkLabs password">
          <Input type="password" name="password" required maxLength={128} autoComplete="current-password" />
        </Field>
        <div className="form-footer">
          <Button type="button" variant="outline" disabled={busy} onClick={() => show(null)}>
            Cancel
          </Button>
          <Button disabled={busy} type="submit">
            {busy ? <LoaderCircle className="animate-spin" /> : <ShieldCheck />}Verify and save
          </Button>
        </div>
      </form>
    </Box>
  )
}

export function VerifyAddress() {
  const { data, reload } = useApp()
  const [sent, set] = useState(false)
  const [busy, wait] = useState(false)
  async function send(code?: string) {
    wait(true)
    try {
      await api("/api/platform/confirm-address", code ? { code } : { request: true })
      if (code) {
        toast.success("Email address verified")
        reload()
      } else {
        set(true)
        toast.success("Check your inbox for a verification code")
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      wait(false)
    }
  }
  if (data.emailVerified)
    return (
      <p className="flex gap-2 items-center text-sm">
        <ShieldCheck className="text-primary" size={16} />
        Email verified
      </p>
    )
  return (
    <div className="flow">
      <div className="item">
        <span>Verify your address to receive reports.</span>
        <Button variant="outline" type="button" size="sm" disabled={busy} onClick={() => send()}>
          {sent ? "Resend" : "Email me a code"}
        </Button>
      </div>
      {sent && (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void send(String(new FormData(e.currentTarget).get("code")))
          }}
        >
          <Field label="Code expires after 10 minutes">
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="8-digit code"
              name="code"
              pattern="[0-9]{8}"
              maxLength={8}
              required
            />
          </Field>
          <Button type="submit" disabled={busy}>
            Verify
          </Button>
        </form>
      )}
    </div>
  )
}
