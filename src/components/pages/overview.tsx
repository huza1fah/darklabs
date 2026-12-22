"use client"
import { Eye, Plus, Sprout } from "lucide-react"
import { headline, knownUntil, onboarding, onboardingSteps } from "@/lib/insight"
import { gbp, plural, relative } from "@/lib/format"
import type { Client } from "@/lib/models"
import { cn } from "@/lib/utils"
import { canAddClient, useApp } from "../app"
import { Delta, Empty, Figure, More, Panel, Status, TravellingLogo, storeState, tone } from "../bits"
import { Performance } from "../charts/performance"
import { SalesSplit } from "../charts/split"
import { Spark } from "../charts/spark"
import { useRoom } from "../glass/room"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { ExportButton, Freshness, NoteCard, Queue, StoreLine, TopProducts } from "./parts"

export function Overview() {
  const { client } = useApp()
  return client ? <OneClient client={client} /> : <Agency />
}

export function useFinding(owner = false) {
  const { data, days } = useApp()
  const names = new Map(data.clients.map((c) => [c.id, c.name]))
  return headline(data.dashboard!, { days, names, owner })
}

function Agency() {
  const { data, days, scope, matters, route, show } = useApp()
  const finding = useFinding()
  const d = data.dashboard!
  const started = d.perStore.length > 0
  if (!data.clients.length)
    return (
      <>
        <PageHead
          title={data.agency.name}
          detail="Your clients’ stores, sales and work will come together here."
        />
        <NoClients />
      </>
    )
  return (
    <>
      <PageHead title={finding.title} detail={finding.detail}>
        <ExportButton />
      </PageHead>
      {/* Before the first store there are no figures, so setting clients up comes first. */}
      {started ? (
        <div className="mb-9 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_336px]">
          <Performance d={d} clients={data.clients} days={days} end={scope.end} />
          <Queue />
        </div>
      ) : (
        matters.length > 0 && <Queue loose className="mb-9" />
      )}
      <section aria-labelledby="clients-heading">
        <header className="mb-3.5 flex items-baseline justify-between pr-5">
          <h2 id="clients-heading" className="text-xl font-semibold">
            Clients
          </h2>
          <More onClick={() => route("Clients", { clientId: "", storeId: "" })}>Compare all</More>
        </header>
        <div className="client-cards">
          {data.clients.slice(0, 6).map((c) => (
            <ClientCard key={c.id} client={c} />
          ))}
          {canAddClient(data) && data.clients.length < 3 && (
            <button type="button" className="client-slot" onClick={() => show({ kind: "client" })}>
              <span className="grid size-9 place-items-center rounded-[11px] bg-well-2 text-ink-2">
                <Plus size={18} />
              </span>
              <span>
                <span className="block font-medium">Add a client</span>
                <span className="block text-sm text-ink-2">
                  A private workspace, with a login and store of its own.
                </span>
              </span>
            </button>
          )}
        </div>
      </section>
      {started && (
        <div className="mt-9 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Panel
            title="Where the money went"
            note={`Share of ${gbp(d.totals.sales, 0)} in sales`}
            className="flex flex-col"
          >
            <SalesSplit totals={d.totals} stores={d.perStore} />
          </Panel>
          <TopProducts />
        </div>
      )}
    </>
  )
}

/** Where an agency starts, and what an operator sees until someone gives them a client. */
export function NoClients() {
  const { data, show } = useApp()
  const admin = data.role === "admin"
  return (
    <Panel>
      <Empty icon={Sprout} title={admin ? "Add your first client" : "No clients assigned yet"}>
        {admin
          ? "Each client gets a private workspace, their own login and their own eBay connection."
          : "An agency admin can give you access to a client from Team."}
        {canAddClient(data) && (
          <Button onClick={() => show({ kind: "client" })}>
            <Plus /> Add client
          </Button>
        )}
      </Empty>
    </Panel>
  )
}

/** A client in its own light. Pointing at it brings that light forward in the room. */
export function ClientCard({ client: c }: { client: Client }) {
  const { data, route, prefetch } = useApp()
  const room = useRoom()
  const d = data.dashboard!
  const row = d.perClient.find((r) => r.id === c.id)
  const stores = data.stores.filter((s) => s.client_id === c.id)
  const step = onboarding(data, c)
  const live = !!row && (step.complete || stores.length > 0)
  const state = storeState(stores)
  // Before the first store, the setup steps say everything a status could.
  const status = live || state !== "pending" || data.portalOnly
  return (
    <button
      type="button"
      className="sheet client-card tone pressable"
      style={tone(c.avatar_color)}
      onPointerEnter={() => {
        room.emphasise(c.id)
        prefetch({ clientId: c.id, storeId: "" })
      }}
      onPointerLeave={() => room.emphasise(null)}
      onClick={() => {
        room.emphasise(null)
        route("Overview", { clientId: c.id, storeId: "" })
      }}
    >
      <span className="flex items-center gap-3">
        <TravellingLogo client={c} size={36} />
        <span className="line-clamp-2 min-w-0 flex-1 text-lg leading-[1.2] font-semibold tracking-[-0.015em] text-balance">
          {c.name}
        </span>
        {status &&
          (state !== "connected" || data.portalOnly ? (
            <Status status={state} progress={stores.find((s) => s.status === "importing")?.progress} />
          ) : (
            row?.lastSyncedAt && (
              <span className="text-xs text-ink-2">Synced {relative(row.lastSyncedAt)}</span>
            )
          ))}
      </span>
      {live ? (
        <>
          <span className="mt-5 flex items-baseline gap-2.5">
            <Figure value={row.sales} className="text-2xl" />
            <Delta value={row.change.sales} quiet />
          </span>
          <span className="mt-1 text-sm text-ink-2">
            {plural(row.orders, "order")},{" "}
            {row.profit === null ? "profit incomplete" : `${gbp(row.profit, 0)} net profit`}
          </span>
          <Spark values={d.daily.map((day) => day.byClient[c.id] ?? 0)} className="client-spark" />
        </>
      ) : (
        <Steps done={step.done} total={step.total} label={step.label} className="mt-6" />
      )}
    </button>
  )
}

/** Setup progress as a short track. The label says what happens next. */
export function Steps({
  done,
  total,
  label,
  className,
}: {
  done: number
  total: number
  label: string
  className?: string
}) {
  return (
    <span className={cn("block", className)}>
      <span className="flex gap-1" role="img" aria-label={`${done} of ${total} setup steps complete`}>
        {onboardingSteps.slice(0, total).map((s, i) => (
          <i
            key={s}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              i < done ? "bg-(--tone,var(--brand-mark))" : "bg-well-2",
            )}
          />
        ))}
      </span>
      <span className="mt-2.5 block text-sm text-ink-2">{label}</span>
    </span>
  )
}

function OneClient({ client }: { client: Client }) {
  const { data, days, scope, partial, route, show } = useApp()
  const finding = useFinding()
  const d = data.dashboard!
  const stores = data.stores.filter((s) => s.client_id === client.id)
  const step = onboarding(data, client)
  const notes = data.notes.filter((n) => n.client_id === client.id)
  return (
    <>
      <PageHead
        leading={<TravellingLogo client={client} size={54} />}
        title={client.name}
        detail={stores.length ? `${finding.title}. ${finding.detail}` : step.label + "."}
      >
        <Button variant="outline" onClick={() => show({ kind: "preview", clientId: client.id })}>
          <Eye /> Preview portal
        </Button>
        <ExportButton />
      </PageHead>
      {stores.length ? (
        <>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_336px]">
            <Performance
              d={d}
              clients={[client]}
              days={days}
              end={scope.end}
              until={knownUntil(stores)}
              partial={partial}
            />
            <Queue />
          </div>
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Panel
              title="Where the money went"
              note={`Share of ${gbp(d.totals.sales, 0)} in sales`}
              className="flex flex-col"
            >
              <SalesSplit totals={d.totals} stores={d.perStore} />
            </Panel>
            <TopProducts />
          </div>
        </>
      ) : (
        <Panel title="Setup" className="mb-5">
          <Steps done={step.done} total={step.total} label={step.label} />
          <p className="mt-4 max-w-[62ch] text-ink-2">
            {data.portalOnly
              ? "Reports, tasks and notes work now. Sales appear once eBay imports are switched on."
              : "The client approves access on eBay from their own login. Sales, orders and fees appear here once the first import finishes."}
          </p>
          {data.role === "admin" && !step.done && data.canInvite && (
            <Button className="mt-4" onClick={() => show({ kind: "invite" })}>
              Invite the owner
            </Button>
          )}
        </Panel>
      )}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel
          title="Notes"
          actions={
            <More onClick={() => route("Updates")}>{notes.length > 2 ? "All notes" : "Write a note"}</More>
          }
        >
          {notes.length ? (
            <div className="grid gap-5">
              {notes.slice(0, 2).map((n) => (
                <NoteCard key={n.id} note={n} clamp />
              ))}
            </div>
          ) : (
            <p className="py-3 text-ink-2">Nothing written about {client.name} yet.</p>
          )}
        </Panel>
        <Panel title="eBay connection" actions={<More onClick={() => route("Stores")}>Manage</More>}>
          {stores.length ? (
            <div className="grid gap-5">
              {stores.map((s) => (
                <div key={s.id} className="grid gap-3">
                  <StoreLine store={s} onOpen={() => route("Stores")} />
                  {!data.portalOnly && s.status !== "reconnect" && <Freshness store={s} />}
                </div>
              ))}
            </div>
          ) : (
            <p className="py-3 text-ink-2">No store connected yet.</p>
          )}
        </Panel>
      </div>
    </>
  )
}
