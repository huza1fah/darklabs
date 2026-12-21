"use client"

import { useEffect, useState, type FormEvent } from "react"
import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Server,
  ShieldCheck,
} from "lucide-react"
import { toast } from "sonner"
import { api, Field, RequestError } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"

const endpoint = "/api/ebay/setup"
type Setup = {
  configured: boolean
  callback: string
  deletionUrl: string
  finance: boolean
  managed: boolean
}

function message(error: unknown, fallback: string) {
  return error instanceof RequestError && error.status < 500 ? error.message : fallback
}

function CopyValue({ label, value, clear }: { label: string; value: string; clear?: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      clear?.()
      toast.success(label + " copied")
    } catch {
      toast.error("Select the text and copy it manually.")
    }
  }
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-muted/50 p-2 pl-3">
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-xs font-medium text-muted-foreground">{label}</p>
        <code className="block select-all text-xs leading-5 [overflow-wrap:anywhere]">{value}</code>
      </div>
      <Button type="button" variant="outline" size="icon" aria-label={"Copy " + label} onClick={copy}>
        <Copy />
      </Button>
    </div>
  )
}

function Step({ n, title }: { n: number; title: string }) {
  return (
    <h3 className="flex items-center gap-2.5 text-sm font-semibold">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs text-primary">
        {n}
      </span>
      {title}
    </h3>
  )
}

function SigningKeys() {
  return (
    <>
      <p>
        Create an Ed25519 or RSA key pair for this production app in eBay Key Management. Paste the private
        key and matching public key JWE below.{" "}
        <a
          href="https://developer.ebay.com/develop/guides/sell/digital-signatures-for-apis"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-primary underline underline-offset-2"
        >
          eBay signing guide <ArrowUpRight className="inline size-3.5" />
        </a>
      </p>
      <Field label="Private signing key (PKCS#8)">
        <Textarea
          name="signingPrivateKey"
          rows={3}
          required
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          placeholder="PEM or base64"
          className="font-mono [-webkit-text-security:disc]"
        />
      </Field>
      <Field label="Public key JWE">
        <Input name="signingKeyJwe" type="password" autoComplete="off" required pattern=".*\S.*" />
      </Field>
    </>
  )
}

export function EbaySetup() {
  const [setup, setSetup] = useState<Setup>()
  const [attempt, retry] = useState(0)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState<"save" | "reveal">()
  const [token, setToken] = useState("")
  const [finance, setFinance] = useState(false)
  const [revealError, setRevealError] = useState("")
  const addFinance = setup?.managed && setup.configured && !setup.finance

  useEffect(() => {
    let active = true
    api<Setup>(endpoint)
      .then((result) => {
        if (active) setSetup(result)
      })
      .catch((e) => {
        if (active) setError(message(e, "Couldn’t load the eBay settings."))
      })
    return () => {
      active = false
    }
  }, [attempt])

  useEffect(() => {
    if (!token) return
    const hide = () => setToken("")
    const timer = window.setTimeout(hide, 60000)
    document.addEventListener("visibilitychange", hide)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", hide)
    }
  }, [token])

  async function reveal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const password = new FormData(form).get("password")
    form.reset()
    setBusy("reveal")
    setRevealError("")
    try {
      const { deletionToken } = await api<{ deletionToken: string }>(endpoint, { action: "reveal", password })
      if (!document.hidden) setToken(deletionToken)
    } catch (e) {
      setRevealError(message(e, "Couldn’t reveal the verification token. Try again."))
    } finally {
      setBusy(undefined)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const value = (name: string) => String(fields.get(name) || "").trim()
    const password = form.elements.namedItem("password") as HTMLInputElement
    password.value = ""
    setToken("")
    setBusy("save")
    setError("")
    try {
      const { ok } = await api<{ ok: boolean }>(endpoint, {
        password: fields.get("password"),
        ...(addFinance
          ? { action: "finance" }
          : {
              action: "save",
              clientId: value("clientId"),
              clientSecret: value("clientSecret"),
              ruName: value("ruName"),
            }),
        ...((finance || addFinance) && {
          signingPrivateKey: value("signingPrivateKey"),
          signingKeyJwe: value("signingKeyJwe"),
        }),
      })
      if (!ok) throw new Error()
      form.reset()
      location.reload()
    } catch (e) {
      setError(
        message(
          e,
          addFinance
            ? "Couldn’t save the signing keys. Try again in a moment."
            : "Couldn’t verify and save the application. Try again in a moment.",
        ),
      )
      setBusy(undefined)
    }
  }

  if (!setup)
    return error ? (
      <div className="grid gap-3">
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setError("")
            retry(attempt + 1)
          }}
        >
          Try again
        </Button>
      </div>
    ) : (
      <p role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
        <LoaderCircle className="animate-spin" /> Checking eBay settings…
      </p>
    )

  const confirm = (
    <>
      <Field
        label={addFinance ? "Confirm with your DarkLabs password" : "Re-enter your DarkLabs password to save"}
      >
        <Input
          name="password"
          type="password"
          autoComplete="off"
          required
          maxLength={128}
          disabled={!!busy}
        />
      </Field>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        {addFinance
          ? "You can add these keys once. Replacing them requires server access."
          : "Double-check the RuName. You can save the app once. Replacing its credentials requires server access."}
      </p>
      <Button type="submit" disabled={!!busy}>
        {busy === "save" ? <LoaderCircle className="animate-spin" /> : <ShieldCheck />}
        {busy === "save" ? "Saving…" : addFinance ? "Add signing keys" : "Save eBay application"}
      </Button>
    </>
  )

  if (addFinance)
    return (
      <form
        method="post"
        aria-label="Add eBay signing keys"
        autoComplete="off"
        onSubmit={save}
        className="grid min-w-0 gap-3.5 text-[13px] leading-5 [overflow-wrap:anywhere]"
      >
        <div className="flex items-start gap-3 rounded-xl bg-primary/5 p-3.5">
          <CheckCircle2 className="size-5 text-primary" />
          <div className="space-y-1">
            <strong>eBay application configured</strong>
            <p>Adding keys keeps your current app and store connections in place.</p>
          </div>
        </div>
        <h3 className="text-sm font-semibold">Enable fee imports for this installation</h3>
        <SigningKeys />
        <p className="rounded-lg border bg-muted/50 p-3">
          After saving, each store owner must choose <strong>Reconnect eBay</strong> in Stores and sign in
          with the original seller account to grant finance access.
        </p>
        {confirm}
      </form>
    )

  if (setup.configured || !setup.managed)
    return (
      <div className="flex items-start gap-3 rounded-xl border bg-muted/50 p-4 text-sm">
        {setup.configured ? <CheckCircle2 className="size-5 text-primary" /> : <Server className="size-5" />}
        <div className="space-y-1">
          <strong>{setup.configured ? "eBay application configured" : "Managed on the server"}</strong>
          <p className="text-muted-foreground">
            {setup.configured
              ? "This installation already has an eBay application. Each seller authorises their store separately."
              : "Your server administrator can set up the eBay application for this installation."}
          </p>
          {setup.configured && (
            <p className="text-xs leading-5">
              {setup.finance
                ? "Signing keys saved. For stores connected before setup, the owner must reconnect in Stores to grant finance access."
                : "Ask your server administrator to add signing keys for fee imports."}
            </p>
          )}
        </div>
      </div>
    )

  return (
    <div className="grid min-w-0 gap-5 text-[13px] leading-5 [overflow-wrap:anywhere]">
      <div className="flex gap-3 rounded-xl bg-primary/5 p-3.5">
        <ShieldCheck className="size-5 text-primary" />
        <p>
          Save one production app for all agencies on this server. Each seller connects separately on eBay.
          Never enter an eBay seller password here.
        </p>
      </div>

      <section className="grid min-w-0 gap-3">
        <Step n={1} title="Register the production app" />
        <p>
          Create or open a production keyset and add an OAuth redirect. Paste this URL into both the accepted
          and declined URL fields. Keep the generated redirect name (RuName) for step 3.
        </p>
        <Button asChild variant="outline" className="justify-self-start">
          <a href="https://developer.ebay.com/my/keys" target="_blank" rel="noopener noreferrer">
            Open eBay application keys <ArrowUpRight />
          </a>
        </Button>
        <CopyValue label="OAuth callback URL" value={setup.callback} />
      </section>

      <section className="grid min-w-0 gap-3 border-t pt-5">
        <Step n={2} title="Verify account deletion notifications" />
        <p>
          In eBay’s Marketplace Account Deletion settings, register the endpoint and verification token below.
          Run the verification in eBay before saving your app.
        </p>
        <CopyValue label="Deletion endpoint URL" value={setup.deletionUrl} />
        {token ? (
          <>
            <CopyValue label="Verification token" value={token} clear={() => setToken("")} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Hidden after copying or one minute.</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setToken("")}>
                <EyeOff /> Hide token
              </Button>
            </div>
          </>
        ) : (
          <form
            method="post"
            aria-label="Reveal verification token"
            autoComplete="off"
            className="grid gap-2.5"
            onSubmit={reveal}
          >
            <Field label="DarkLabs password to reveal the token">
              <Input
                type="password"
                name="password"
                autoComplete="off"
                required
                maxLength={128}
                disabled={!!busy}
              />
            </Field>
            {revealError && (
              <p role="alert" className="text-destructive">
                {revealError}
              </p>
            )}
            <Button type="submit" variant="outline" disabled={!!busy}>
              {busy === "reveal" ? <LoaderCircle className="animate-spin" /> : <LockKeyhole />}
              Reveal verification token
            </Button>
          </form>
        )}
      </section>

      <form
        method="post"
        aria-label="Save eBay application"
        autoComplete="off"
        onSubmit={save}
        className="grid min-w-0 gap-3.5 border-t pt-5"
      >
        <Step n={3} title="Save production credentials" />
        <Field label="App ID (Client ID)">
          <Input name="clientId" required pattern=".*\S.*" autoCapitalize="none" spellCheck={false} />
        </Field>
        <Field label="Cert ID (Client Secret)">
          <Input type="password" name="clientSecret" required pattern=".*\S.*" autoComplete="off" />
        </Field>
        <Field label="Redirect URL name (RuName)">
          <Input
            name="ruName"
            required
            pattern=".*\S.*"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Generated name from step 1"
          />
        </Field>
        <div className="grid gap-3 rounded-xl border p-3">
          <label className="flex cursor-pointer items-center gap-2 font-medium">
            <input type="checkbox" checked={finance} onChange={(e) => setFinance(e.target.checked)} />
            Import eBay fees (optional)
          </label>
          <p className="text-xs leading-5 text-muted-foreground">
            Only fee imports need finance signing keys. Without fees, net profit stays incomplete.
          </p>
          {finance && <SigningKeys />}
        </div>
        {confirm}
      </form>
    </div>
  )
}
