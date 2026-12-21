"use client"
import { useState, type FormEvent } from "react"
import { ArrowUpRight, LoaderCircle, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import type { Store, Workspace } from "@/lib/models"
import { api, Field, useApp } from "./shared"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { EbaySetup } from "./ebay-setup"

export function ownsBusiness(data: Workspace, id: string) {
  return data.role === "owner"
    ? data.clientId === id
    : data.role === "admin" &&
        data.people.some((m) => m.client_id === id && m.role === "owner" && m.user_id === data.user.id)
}
export function ConnectEbay({ store }: { store?: Store }) {
  const { data, client, scope, route, show } = useApp()
  const admin = data.role === "admin"
  const eligible = data.clients.filter(
    (c) =>
      ownsBusiness(data, c.id) ||
      (admin &&
        !c.business_confirmed &&
        (!c.contact_email || c.contact_email.toLowerCase() === data.user.email.toLowerCase()) &&
        !data.people.some((p) => p.client_id === c.id) &&
        !data.invitations.some((i) => i.client_id === c.id) &&
        !data.stores.some((s) => s.client_id === c.id)),
  )
  const [selected, select] = useState(
    store?.client_id ??
      eligible.find((c) => c.id === client?.id)?.id ??
      eligible.find((c) => ownsBusiness(data, c.id))?.id ??
      "",
  )
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const target = eligible.find((c) => c.id === selected)
  const enroll = admin && !store && (!target || !ownsBusiness(data, target.id))
  if (!data.ebay) {
    if (data.ebaySetup) return <EbaySetup />
    return (
      <p className="muted">
        {data.demo
          ? "Demo stores use sample data. Sign in to the hosted portal to connect a live seller account."
          : "Ask the platform administrator to set up the eBay application before connecting your store."}
      </p>
    )
  }
  if (store && (!target || !ownsBusiness(data, store.client_id)))
    return <p>Only this business’s owner can reconnect the store.</p>
  if (!admin && !target?.business_confirmed)
    return <p>Confirm your business details before connecting your store.</p>
  async function begin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (pending) return
    const form = new FormData(e.currentTarget)
    setPending(true)
    setError("")
    let clientId = selected
    let created = false
    try {
      if (enroll) {
        const result = await api<{ clientId: string }>("/api/platform/own-business", {
          agencyId: scope.agencyId,
          clientId,
          name: form.get("name"),
          confirmOwner: form.get("owner") === "on",
        })
        clientId = result.clientId
        created = true
      }
      const result = await api<{ url: string }>("/api/platform/connect", {
        agencyId: scope.agencyId,
        clientId,
        storeId: store?.id,
        analytics: form.has("analytics"),
        publishing: form.has("publishing"),
      })
      const url = new URL(result.url)
      if (
        !["https://auth.ebay.com", "https://auth.sandbox.ebay.com"].includes(url.origin) ||
        url.pathname !== "/oauth2/authorize"
      )
        throw new Error("Unable to start eBay approval.")
      location.assign(url.href)
    } catch (e) {
      const message = e instanceof Error ? e.message : "Please try again."
      if (created) {
        show(null)
        route("Stores", { clientId, storeId: "" })
        toast.error("Business saved. " + message)
      } else setError(message)
      setPending(false)
    }
  }
  return (
    <form className="flow" onSubmit={begin}>
      {admin && !store && eligible.length > 0 ? (
        <Field label="Your business">
          <select
            value={selected}
            onChange={(e) => {
              select(e.target.value)
              setError("")
            }}
            disabled={pending}
          >
            {eligible.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="">Add my business</option>
          </select>
        </Field>
      ) : target ? (
        <b>
          {target.name}
          {store ? " · " + store.name : ""}
        </b>
      ) : null}
      {enroll && (
        <>
          <Field label="Business name">
            <Input
              name="name"
              key={selected}
              defaultValue={target?.name}
              placeholder="Your business name"
              required
              maxLength={160}
            />
          </Field>
          <label className="checkline">
            <input key={selected} required type="checkbox" name="owner" />I own this business and want to
            manage its eBay connection.
          </label>
          <small className="muted">
            We’ll save this business in {data.agency.name} before opening eBay. For a client’s store, ask the
            client owner to sign in and approve access.
          </small>
        </>
      )}
      <fieldset className="space-y-3">
        <legend className="font-medium">Optional seller permissions</legend>
        <label className="checkline">
          <input type="checkbox" name="analytics" defaultChecked={store?.can_analyse} />
          Read eBay seller standards and projected levels
        </label>
        <label className="checkline">
          <input type="checkbox" name="publishing" defaultChecked={store?.can_publish} />
          Allow staff to publish inventory copy after your approval
        </label>
        <p className="muted text-xs">
          Choose only the permissions you need. Reconnecting replaces this store’s previous permissions.
        </p>
      </fieldset>
      <div className="flex items-start gap-2 rounded-lg bg-[var(--pale)] p-3 text-sm">
        <ShieldCheck className="size-5 shrink-0 text-primary" />
        <span>
          Sign in on eBay to approve access to your seller profile, orders and inventory. eBay lists all
          requested permissions before you approve.
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="form-footer">
        <Button type="button" variant="outline" disabled={pending} onClick={() => show(null)}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" /> : <ArrowUpRight />}Continue to eBay
        </Button>
      </div>
    </form>
  )
}
