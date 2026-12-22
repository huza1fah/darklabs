"use client"
import {
  ArrowUpRight,
  ChartSpline,
  Gauge,
  KeyRound,
  Link2,
  MessageSquareShare,
  PencilLine,
  RefreshCw,
  ShieldCheck,
  Store as StoreIcon,
} from "lucide-react"
import { date, relative } from "@/lib/format"
import type { Store } from "@/lib/models"
import { useApp } from "../app"
import { Empty, Logo, More, Panel, Status } from "../bits"
import { connectable, EbayProblem, ownsBusiness } from "../dialogs/connect-ebay"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { Freshness } from "./parts"

export function Stores() {
  const { data, client, show, staff } = useApp()
  const list = data.stores.filter((s) => !client || s.client_id === client.id)
  // An admin adds a business of their own from the full list. A client's store is the client's to connect.
  const canStart =
    data.role === "owner" ||
    (data.role === "admin" && (!client || connectable(data).some((c) => c.id === client.id)))
  const expired = list.filter((s) => s.status === "reconnect").length
  const importing = list.filter((s) => s.status === "importing").length
  const detail = data.portalOnly
    ? "eBay imports are paused. Figures stay as they were at the last completed sync."
    : expired
      ? !staff
        ? list.length === 1
          ? "eBay access has expired. Reconnect to resume imports."
          : `eBay access has expired for ${expired === 1 ? "one" : expired} of your stores. Reconnect to resume imports.`
        : expired === 1
          ? "One store needs its owner to approve access again on eBay."
          : `${expired} stores need their owners to approve access again on eBay.`
      : importing
        ? staff
          ? `${importing === 1 ? "One store is" : importing + " stores are"} importing order history.`
          : "Your order history is importing. Figures fill in as orders arrive."
        : list.length
          ? staff
            ? "Every connection is working."
            : `Your ${list.length === 1 ? "store is" : "stores are"} connected and importing on schedule.`
          : canStart
            ? "Connect a store to start importing orders."
            : client
              ? `Waiting for ${client.name} to connect a store.`
              : "Stores appear here once a client connects one."
  return (
    <>
      <PageHead title={staff ? "Stores" : "eBay connection"} detail={detail}>
        {canStart && !data.portalOnly && (
          <Button variant={list.length ? "outline" : "default"} onClick={() => show({ kind: "connect" })}>
            <Link2 /> {list.length ? "Connect another store" : "Connect eBay"}
          </Button>
        )}
      </PageHead>
      <div className="grid gap-5">
        <EbayProblem />
        {data.ebaySetup && !data.ebay && (
          <Panel className="flex flex-wrap items-center gap-4">
            <span className="grid size-11 place-items-center rounded-[14px] bg-brand-soft text-brand-deep">
              <KeyRound size={20} />
            </span>
            <div className="min-w-0 flex-1 basis-60">
              <h2 className="text-lg font-semibold">Set up your eBay app first</h2>
              <p className="text-sm text-ink-2">
                One production app serves every seller. You only do this once.
              </p>
            </div>
            <Button onClick={() => show({ kind: "ebay-setup" })}>Set up eBay</Button>
          </Panel>
        )}
        {data.ebay && !data.financeConfigured && (staff || list.length > 0) && (
          <Panel className="flex flex-wrap items-center gap-4">
            <span className="grid size-11 place-items-center rounded-[14px] bg-warn-soft text-warn">
              <KeyRound size={20} />
            </span>
            <div className="min-w-0 flex-1 basis-60">
              <h2 className="text-lg font-semibold">Fees aren’t being imported</h2>
              <p className="max-w-[70ch] text-sm text-ink-2">
                {!staff
                  ? `${data.agency.name} hasn’t switched on fee imports yet.`
                  : data.ebaySetup
                    ? "Add eBay signing keys once for all stores, then each owner reconnects."
                    : "Ask your platform administrator to add eBay signing keys, then each owner reconnects."}{" "}
                Net profit stays incomplete until fees arrive.
              </p>
            </div>
            {data.ebaySetup && (
              <Button variant="outline" onClick={() => show({ kind: "ebay-setup" })}>
                Set up fee imports
              </Button>
            )}
          </Panel>
        )}
        {list.map((s) => (
          <Connection key={s.id} store={s} />
        ))}
        {!list.length && (
          <Panel>
            <Empty icon={StoreIcon} title="No stores connected">
              {canStart
                ? "You’ll approve access on eBay’s own page. The last 89 days of orders import first, then new ones every five minutes."
                : "The client approves access from their own login. Imports and connection health appear here afterwards."}
            </Empty>
          </Panel>
        )}
        {!staff && list.length > 0 && !data.portalOnly && (
          <p className="flex max-w-[74ch] items-start gap-2.5 px-2 text-sm text-ink-2">
            <ShieldCheck size={17} className="mt-0.5 text-ink-3" />
            {data.agency.name} can read orders, fees and listings.{" "}
            {list.some((s) => s.can_publish)
              ? "It can publish a listing edit once you’ve approved it, and change nothing else on eBay. It can’t see your password."
              : "It can’t see your password or change anything on eBay."}{" "}
            You can withdraw access from your eBay account settings.
          </p>
        )}
      </div>
    </>
  )
}

/** What the owner allowed on top of reading orders, fees and listings. */
function Extras({ store: s, owner }: { store: Store; owner: boolean }) {
  const { route } = useApp()
  return (
    <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-2.5 border-t pt-4 text-sm">
      <dl className="contents">
        {(
          [
            [Gauge, "Seller level", s.can_analyse, "Linked", "Not linked"],
            [PencilLine, "Publishing listing edits", s.can_publish, "Allowed after approval", "Not allowed"],
          ] as const
        ).map(([Icon, label, on, yes, no]) => (
          <div key={label} className="flex items-center gap-2">
            <Icon size={16} strokeWidth={1.9} className="text-ink-3" />
            <dt className="text-ink-2">{label}</dt>
            <dd className={on ? "font-medium" : "text-ink-3"}>{on ? yes : no}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-ink-3">
        {owner ? "Reconnect to change either one." : "The owner can change either one by reconnecting."}
      </p>
      <More
        className="mr-5 ml-auto"
        onClick={() => route("Account health", { clientId: s.client_id, storeId: "" })}
      >
        Account health
      </More>
    </div>
  )
}

function Connection({ store: s }: { store: Store }) {
  const { data, staff, client, show, route } = useApp()
  const owner = ownsBusiness(data, s.client_id)
  const party = data.clients.find((c) => c.id === s.client_id)
  const finance = staff ? data.feeds.find((f) => f.store_id === s.id && f.kind === "finance") : undefined
  const needsAccess =
    finance?.status === "consent_required" ||
    (finance?.status === "failed" &&
      (finance.error === "Configure eBay signing keys and reconnect for finance access." ||
        finance.error === "Reconnect eBay to grant finance access."))
  // Owners don't receive the feed history. A store connected before fee imports shows as orders without fees.
  const covered = data.dashboard?.perStore.find((row) => row.id === s.id)
  const suggestReconnect =
    !finance &&
    owner &&
    s.status !== "importing" &&
    !!covered?.orders &&
    covered.withFees * 2 < covered.orders
  // Expired access explains every failure on its own.
  const failures =
    s.status === "reconnect"
      ? []
      : data.feeds.filter(
          (f) => f.store_id === s.id && f.status === "failed" && !(f === finance && needsAccess),
        )
  const health = data.portalOnly
    ? "Imports are paused."
    : s.status === "reconnect"
      ? (s.last_synced_at
          ? `Access expired. Orders are up to date to ${date(s.last_synced_at)}. `
          : "Access expired before the first import finished. ") +
        (!owner
          ? `Only ${party?.name ?? "the client"} can approve it again.`
          : s.last_synced_at
            ? "Approve it again and imports carry on from there."
            : "Approve it again to start the import over.")
      : s.status === "importing"
        ? "Fetching the last 89 days of orders. New orders are included as they arrive."
        : s.status === "pending"
          ? "Waiting for approval on eBay."
          : `Last synced ${relative(s.last_synced_at)}.`
  return (
    <section className="sheet p-5 sm:p-6" aria-label={s.name}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Logo client={party} size={44} />
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="truncate text-xl font-semibold tracking-[-0.02em]">{s.name}</h2>
          {!client && <p className="text-sm text-ink-2">{party?.name}</p>}
        </div>
        <Status status={s.status} progress={s.progress} />
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:flex-1">
          {!data.portalOnly && owner && s.status !== "importing" && (
            <Button
              variant={s.status === "reconnect" ? "default" : "outline"}
              onClick={() => show({ kind: "connect", store: s })}
            >
              {s.status === "reconnect" ? <ArrowUpRight /> : <RefreshCw />} Reconnect eBay
            </Button>
          )}
          {!data.portalOnly && staff && !owner && s.status === "reconnect" && (
            <Button onClick={() => show({ kind: "nudge", store: s })}>
              <MessageSquareShare /> Ask them to reconnect
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => route("Overview", { clientId: s.client_id, storeId: s.id })}
          >
            <ChartSpline /> See performance
          </Button>
        </div>
      </header>
      {(s.status !== "connected" || data.portalOnly || !staff) && (
        <p className="mt-4 max-w-[70ch] text-ink-2">{health}</p>
      )}
      {!data.portalOnly && s.status === "importing" && (
        <div
          className="mt-4 h-2 overflow-hidden rounded-full bg-well-2"
          role="progressbar"
          aria-label="Import progress"
          aria-valuenow={s.progress}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span
            className="block h-full rounded-full bg-(--brand-mark) transition-[width] duration-1000 ease-glide"
            style={{ width: s.progress + "%" }}
          />
        </div>
      )}
      {!data.portalOnly && s.status !== "reconnect" && staff && (
        <div className="mt-5 border-t pt-5">
          <Freshness store={s} />
        </div>
      )}
      {(data.ebay || data.demo) && s.status !== "pending" && <Extras store={s} owner={owner} />}
      {failures.map((f) => (
        <p key={f.kind} className="mt-4 rounded-[14px] bg-warn-soft px-3.5 py-2.5 text-sm text-warn">
          The last {f.kind === "reconcile" ? "reconciliation" : f.kind} import failed. {f.error}
          {f.retry_at &&
            (f !== finance || data.financeConfigured) &&
            ` It runs again at ${new Date(f.retry_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}.`}
        </p>
      ))}
      {data.ebay && data.financeConfigured && (suggestReconnect || needsAccess) && s.status !== "pending" && (
        <p className="mt-4 flex items-start gap-2.5 rounded-[14px] bg-well p-3.5 text-sm text-ink-2">
          <RefreshCw size={16} className="mt-0.5" />
          {suggestReconnect
            ? "If this store was connected before fee imports were switched on, reconnect it with the original seller account to include fees."
            : owner
              ? "Reconnect with the original seller account to include eBay fees."
              : "Ask the store’s owner to reconnect with the original seller account to include eBay fees."}
        </p>
      )}
    </section>
  )
}
