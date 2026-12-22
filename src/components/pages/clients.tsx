"use client"
import { useState } from "react"
import { Ellipsis, Eye, Pencil, Plus, SearchX, UserPlus } from "lucide-react"
import { onboarding } from "@/lib/insight"
import { gbp, num, plural, relative } from "@/lib/format"
import type { Client } from "@/lib/models"
import { canAddClient, useApp } from "../app"
import { Delta, Empty, Status, TravellingLogo, storeState } from "../bits"
import { useRoom } from "../glass/room"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu"
import { ExportButton } from "./parts"
import { NoClients, Steps } from "./overview"
import { SearchField, useSort } from "./table"

export function Clients() {
  const { data, route, prefetch, show } = useApp()
  const room = useRoom()
  const [q, search] = useState("")
  const admin = data.role === "admin"
  const rows = data.clients
    .filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .map((client) => ({
      client,
      stores: data.stores.filter((s) => s.client_id === client.id),
      step: onboarding(data, client),
      figures: data.dashboard!.perClient.find((r) => r.id === client.id),
    }))
    // A client without a store has no figures, which is different from having sold nothing.
    .map((row) => ({ ...row, figures: row.stores.length ? row.figures : undefined }))
  const { sorted, head } = useSort(
    rows,
    {
      name: (r) => r.client.name,
      sales: (r) => r.figures?.sales ?? null,
      orders: (r) => r.figures?.orders ?? null,
      profit: (r) => r.figures?.profit ?? null,
      synced: (r) => (r.figures?.lastSyncedAt ? Date.parse(r.figures.lastSyncedAt) : null),
    },
    { key: "sales", down: true },
  )
  // Contact details can be corrected here only until someone has been given access.
  const editable = (c: Client) =>
    admin &&
    data.internalClients &&
    !data.canInvite &&
    !c.business_confirmed &&
    !data.people.some((m) => m.client_id === c.id) &&
    !data.invitations.some((i) => i.client_id === c.id)
  const waiting = data.clients.filter((c) => !onboarding(data, c).complete).length
  const expired = data.stores.filter((s) => s.status === "reconnect").length
  if (!data.clients.length)
    return (
      <>
        <PageHead title="Clients" detail="Every business you look after appears here." />
        <NoClients />
      </>
    )
  return (
    <>
      <PageHead
        title="Clients"
        detail={[
          `${plural(data.clients.length, "workspace")}.`,
          waiting && `${waiting === 1 ? "One is" : `${waiting} are`} still setting up.`,
          expired && `${expired === 1 ? "One needs" : `${expired} need`} eBay access renewed.`,
          !waiting && !expired && "Every store is importing.",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <ExportButton />
        {canAddClient(data) && (
          <Button onClick={() => show({ kind: "client" })}>
            <Plus /> Add client
          </Button>
        )}
      </PageHead>
      <section className="sheet overflow-hidden" aria-label="Client workspaces">
        <div className="p-4 pb-2 sm:px-5">
          <SearchField value={q} onChange={search} placeholder="Find a client" className="sm:max-w-72" />
        </div>
        {sorted.length ? (
          <div className="table-pane @container/table">
            <table className="data-table">
              <thead>
                <tr>
                  {head("name", "Client")}
                  <th className="extra">Setup</th>
                  {head("sales", "Sales", { num: true })}
                  {head("orders", "Orders", { num: true, className: "spare" })}
                  {head("profit", "Net profit", { num: true, className: "extra" })}
                  {head("synced", "Last sync", { num: true, className: "spare" })}
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map(({ client: c, stores, step, figures }) => {
                  const open = () => route("Overview", { clientId: c.id, storeId: "" })
                  const state = storeState(stores)
                  const settled = step.complete && state === "connected"
                  const setup =
                    step.complete || stores.length ? (
                      <Status
                        status={state}
                        progress={stores.find((s) => s.status === "importing")?.progress}
                      />
                    ) : (
                      <Steps
                        {...step}
                        className="w-44 max-w-full [&>span:last-child]:mt-1.5 [&>span:last-child]:text-xs"
                      />
                    )
                  return (
                    <tr
                      key={c.id}
                      data-open
                      onClick={open}
                      onPointerEnter={() => {
                        room.emphasise(c.id)
                        prefetch({ clientId: c.id, storeId: "" })
                      }}
                      onPointerLeave={() => room.emphasise(null)}
                    >
                      <td>
                        <button
                          type="button"
                          className="flex max-w-full items-center gap-3 rounded-[10px] text-left"
                          onClick={(e) => {
                            e.stopPropagation()
                            open()
                          }}
                        >
                          <span className="shrink-0 @max-[340px]/table:hidden">
                            <TravellingLogo client={c} size={36} />
                          </span>
                          <span className="max-w-64 min-w-0">
                            <span className="block font-medium wrap-break-word">{c.name}</span>
                            <span className="block truncate text-xs text-ink-3">
                              {c.contact_email || "No contact email"}
                            </span>
                            {!settled && <span className="narrow-only mt-2">{setup}</span>}
                          </span>
                        </button>
                      </td>
                      <td className="extra">{setup}</td>
                      <td className="num">
                        {figures ? (
                          <>
                            <span className="block font-medium">{gbp(figures.sales)}</span>
                            <Delta value={figures.change.sales} quiet />
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                      <td className="num spare">{figures ? num(figures.orders) : "–"}</td>
                      <td className="num extra">
                        {!figures?.orders ? (
                          "–"
                        ) : figures.profit === null ? (
                          <span className="text-ink-3">Incomplete</span>
                        ) : (
                          gbp(figures.profit)
                        )}
                      </td>
                      <td className="num spare text-ink-2">
                        {relative(figures?.lastSyncedAt || stores[0]?.last_synced_at)}
                      </td>
                      <td className="w-12" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`More for ${c.name}`}>
                              <Ellipsis />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => show({ kind: "preview", clientId: c.id })}>
                              <Eye /> Preview portal
                            </DropdownMenuItem>
                            {editable(c) && (
                              <DropdownMenuItem onSelect={() => show({ kind: "edit-client", client: c })}>
                                <Pencil /> Edit details
                              </DropdownMenuItem>
                            )}
                            {admin && data.canInvite && (
                              <DropdownMenuItem onSelect={() => show({ kind: "invite", clientId: c.id })}>
                                <UserPlus /> Invite someone
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={SearchX} title={`No client matches “${q}”`}>
            <Button variant="outline" onClick={() => search("")}>
              Clear search
            </Button>
          </Empty>
        )}
      </section>
    </>
  )
}
