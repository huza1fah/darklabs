"use client"
import { useState } from "react"
import { ShieldCheck } from "lucide-react"
import { providers, type Provider } from "@/lib/mail-providers"
import { useApp } from "../app"
import { Field } from "../bits"
import { Input, NativeSelect } from "../ui/input"
import { Actions, Box, Save, useSubmit } from "./frame"

/** One sender for the installation. The server signs in to it before anything is saved, and no email goes out. */
export function MailSetup({ open }: { open: boolean }) {
  const { data } = useApp()
  const submit = useSubmit()
  const [provider, setProvider] = useState<Provider>("resend")
  const [name, host, fixed] = providers[provider]
  return (
    <Box
      open={open}
      title={data.mailEnabled ? "Replace the email sender" : "Set up email"}
      detail="One address sends invitations, password resets and report emails for everyone on this installation."
    >
      <form
        className="grid gap-4"
        autoComplete="off"
        onSubmit={submit("mail-setup", `${name} accepted the login. The sender is saved.`)}
      >
        <Field label="Email provider">
          <NativeSelect
            name="provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as Provider)}
          >
            {Object.entries(providers).map(([id, [name]]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Sender address" hint={`An address or domain you’ve verified with ${name}`}>
          <Input required type="email" name="from" autoComplete="off" placeholder="reports@yourdomain.com" />
        </Field>
        {/* A fixed username isn’t a choice, so it is only shown where the provider needs one. */}
        {fixed ? (
          <input type="hidden" name="username" value={fixed} />
        ) : (
          <Field label="SMTP username">
            <Input key={provider} name="username" required autoComplete="off" spellCheck={false} />
          </Field>
        )}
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
        <p className="flex items-start gap-2.5 rounded-[16px] bg-well p-3.5 text-sm text-ink-2">
          <ShieldCheck size={17} className="mt-0.5 shrink-0" />
          <span>
            The server signs in to {host} over an encrypted connection to check this, then stores it
            encrypted. No email is sent. Any other provider can be set up on the server.
          </span>
        </p>
        <Field label="Your DarkLabs password" hint="To confirm it’s you">
          <Input type="password" name="password" required maxLength={128} autoComplete="current-password" />
        </Field>
        <Actions>
          <Save>Check and save</Save>
        </Actions>
      </form>
    </Box>
  )
}
