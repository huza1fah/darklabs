"use client"
import { useState, type FormEvent } from "react"
import { ArrowUpRight, LoaderCircle, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { api } from "@/lib/client"
import { address } from "@/lib/location"
import type { Store, Workspace } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Field, Problem } from "../bits"
import { Button } from "../ui/button"
import { Input, NativeSelect } from "../ui/input"
import { EbaySetup } from "./ebay-setup"
import { Actions } from "./frame"

export function ownsBusiness(data: Workspace, id: string) {
  return data.role === "owner"
    ? data.clientId === id
    : data.role === "admin" &&
        data.people.some((m) => m.client_id === id && m.role === "owner" && m.user_id === data.user.id)
}

/** The businesses this person may connect a store for. An admin can also claim one nobody else has a login for. */
export const connectable = (data: Workspace) =>
  data.clients.filter(
    (c) =>
      ownsBusiness(data, c.id) ||
      (data.role === "admin" &&
        !c.business_confirmed &&
        (!c.contact_email || c.contact_email.toLowerCase() === data.user.email.toLowerCase()) &&
        !data.people.some((p) => p.client_id === c.id) &&
        !data.invitations.some((i) => i.client_id === c.id) &&
        !data.stores.some((s) => s.client_id === c.id)),
  )

/** What the owner may allow on top. eBay asks for each one by name, and both are off unless they are ticked. */
export type Extras = { analytics: boolean; publishing: boolean }
export const extrasOf = (store?: Store): Extras => ({
  analytics: !!store?.can_analyse,
  publishing: !!store?.can_publish,
})

export function OptionalAccess({
  value,
  onChange,
  title = "You can also allow",
}: {
  value: Extras
  onChange: (value: Extras) => void
  title?: string
}) {
  const { data } = useApp()
  const choices = [
    {
      key: "analytics",
      label: "Reading your seller level",
      hint: "Shows eBay’s rating of your store and what it expects next.",
    },
    {
      key: "publishing",
      label: "Publishing listing edits you approve",
      hint: data.demo
        ? "Not part of the demo, which has no eBay account to publish to."
        : `${data.agency.name} can change a title or description on eBay, each one only after you say yes.`,
    },
  ] as const
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-2.5 text-base font-semibold">{title}</legend>
      {choices.map(({ key, label, hint }) => {
        const off = key === "publishing" && data.demo
        return (
          <label
            key={key}
            className={cn("flex items-start gap-3 text-sm", off ? "text-ink-3" : "cursor-pointer")}
          >
            <input
              type="checkbox"
              className="mt-0.5 size-4.5 shrink-0"
              disabled={off}
              checked={!off && value[key]}
              onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
            />
            <span>
              {label}
              <span className={cn("block text-xs", !off && "text-ink-2")}>{hint}</span>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}

type Request = Extras & {
  clientId: string
  storeId?: string
  enroll?: { name: string; confirmOwner: boolean }
}

/** Hands over to eBay's own approval page. The destination is checked before the browser leaves. */
export function useConnect() {
  const { data, scope, route, show, reload, preview } = useApp()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const unavailable = preview
    ? "Only the client can connect a store, from their own login."
    : data.ebay || data.demo
      ? ""
      : "Your agency still needs to switch on eBay connections. You’ll be able to continue from here once it has."
  async function begin({ clientId, storeId, enroll, analytics, publishing }: Request) {
    if (pending) return
    setPending(true)
    setError("")
    let created = false
    try {
      if (enroll) {
        const result = await api<{ clientId: string }>("/api/platform/own-business", {
          agencyId: scope.agencyId,
          clientId,
          ...enroll,
        })
        clientId = result.clientId
        created = true
      }
      if (data.demo) {
        await api("/api/platform/demo-connect", {
          agencyId: scope.agencyId,
          clientId,
          storeId,
          analytics,
        })
        show(null)
        toast.success(
          storeId
            ? "Access renewed. New orders are importing."
            : "Access approved. Sample orders are importing.",
        )
        if (created) route("Stores", { clientId, storeId: "" })
        else await reload()
        setPending(false)
        return
      }
      const result = await api<{ url: string }>("/api/platform/connect", {
        agencyId: scope.agencyId,
        clientId,
        storeId,
        analytics,
        publishing,
      })
      const url = new URL(result.url)
      if (
        !["https://auth.ebay.com", "https://auth.sandbox.ebay.com"].includes(url.origin) ||
        url.pathname !== "/oauth2/authorize"
      )
        throw new Error("eBay’s approval page could not be opened. Try again.")
      address.leave(url.href)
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
  return { begin, pending, error, setError, unavailable }
}

/**
 * What the return from eBay can report, and what to do about it. The report arrives in the address bar, where
 * a link could put any words, so nothing outside this list is ever shown.
 */
const outcomes: Record<string, string> = {
  "eBay access was not approved.":
    "eBay access wasn’t approved, so nothing was connected. You can try again whenever you’re ready.",
  "Connection attempt is invalid or expired. Please start again.":
    "That approval had expired. Start again from here.",
  "Reconnect using the original seller account.":
    "That was a different eBay account. Sign in on eBay with the account this store already uses.",
  "This seller already has a connection. Use Reconnect.":
    "That eBay account is already connected. If its access has expired, use Reconnect on that store.",
  "This workspace has reached its store limit.":
    "This workspace has reached its store limit. An agency admin can raise it in settings.",
}
export function EbayProblem({ className }: { className?: string }) {
  const { ebayProblem } = useApp()
  if (!ebayProblem) return null
  return (
    <Problem className={className}>
      {Object.hasOwn(outcomes, ebayProblem)
        ? outcomes[ebayProblem]
        : "eBay didn’t finish connecting. Nothing was changed. Try again in a moment."}
    </Problem>
  )
}

export function ConnectEbay({ store }: { store?: Store }) {
  const { data, client } = useApp()
  const { begin, pending, error, setError, unavailable } = useConnect()
  const [extras, setExtras] = useState(extrasOf(store))
  const admin = data.role === "admin"
  const eligible = connectable(data)
  const [selected, select] = useState(
    store?.client_id ??
      eligible.find((c) => c.id === client?.id)?.id ??
      eligible.find((c) => ownsBusiness(data, c.id))?.id ??
      "",
  )
  const target = eligible.find((c) => c.id === selected)
  const enroll = admin && !store && (!target || !ownsBusiness(data, target.id))
  if (unavailable) return data.ebaySetup ? <EbaySetup /> : <p className="text-ink-2">{unavailable}</p>
  if (store && (!target || !ownsBusiness(data, store.client_id)))
    return <p className="text-ink-2">Only this business’s owner can reconnect the store.</p>
  if (!admin && !target?.business_confirmed)
    return <p className="text-ink-2">Confirm your business details before connecting your store.</p>
  return (
    <form
      className="grid gap-4"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        void begin({
          ...extras,
          clientId: selected,
          storeId: store?.id,
          enroll: enroll
            ? { name: String(form.get("name")), confirmOwner: form.get("owner") === "on" }
            : undefined,
        })
      }}
    >
      {admin && !store && eligible.length > 0 ? (
        <Field label="Your business">
          <NativeSelect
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
          </NativeSelect>
        </Field>
      ) : target ? (
        <p className="text-lg font-semibold">
          {target.name}
          {store && <span className="block text-sm font-normal text-ink-2">{store.name}</span>}
        </p>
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
          <label className="flex items-start gap-2.5 text-sm">
            <input key={selected} required type="checkbox" name="owner" className="mt-0.5 size-4" />I own this
            business and want to manage its eBay connection.
          </label>
          <p className="text-sm text-ink-3">
            {data.agency.name} saves this business before opening eBay. For a client’s store, ask the client
            to sign in and approve access themselves.
          </p>
        </>
      )}
      <OptionalAccess value={extras} onChange={setExtras} />
      {store && (
        <p className="text-xs text-ink-2">
          What you choose here replaces what {data.agency.name} was allowed to do before.
        </p>
      )}
      <p className="flex items-start gap-2.5 rounded-[16px] bg-well p-3.5 text-sm text-ink-2">
        <ShieldCheck size={18} className="text-brand" />
        {data.demo
          ? "This demo skips eBay’s sign-in page and imports sample orders instead."
          : "You’ll sign in on eBay, which lists every permission before you approve. Your password stays with eBay."}
      </p>
      {error && <Problem>{error}</Problem>}
      <Actions>
        <Button type="submit" disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" /> : <ArrowUpRight />}
          Continue to eBay
        </Button>
      </Actions>
    </form>
  )
}
