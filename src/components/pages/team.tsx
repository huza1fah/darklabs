"use client"
import { Mail, MailOpen, Plus, UserRoundX, X } from "lucide-react"
import { date, plural } from "@/lib/format"
import { roles, type Member, type Role } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Avatar, Chip, ClientName, Empty, Logo, Panel, Tip } from "../bits"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"

const short: Record<Role, string> = { admin: "Admin", operator: "Operator", owner: "Owner", viewer: "Viewer" }
const looks: Record<Role, string> = {
  admin: "bg-fill text-on-fill",
  operator: "bg-brand-soft text-brand-deep",
  owner: "bg-well-2 text-ink",
  viewer: "text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)]",
}

/** The grid needs room for a column per client. Without it, people are listed with their clients under each name. */
const layouts: [most: number, grid: string, list: string][] = [
  [3, "@max-[680px]/team:hidden", "@min-[680px]/team:hidden"],
  [5, "@max-[900px]/team:hidden", "@min-[900px]/team:hidden"],
  [7, "@max-[1180px]/team:hidden", "@min-[1180px]/team:hidden"],
  [Infinity, "hidden", ""],
]

/** Who can see what, at a glance: people down the side, clients across the top. */
export function Team() {
  const { data, show, busy, mutate } = useApp()
  const people = [...new Map(data.people.map((m) => [m.user_id, m])).values()]
    .map((person) => ({ person, access: data.people.filter((m) => m.user_id === person.user_id) }))
    .sort((a, b) => rank(a.access) - rank(b.access) || a.person.name.localeCompare(b.person.name))
  const admins = people.filter((p) => p.access.some((m) => m.role === "admin")).length
  const [grid, list] = layouts.find(([most]) => data.clients.length <= most)!.slice(1)
  return (
    <>
      <PageHead
        title="Team and access"
        detail={
          admins === people.length
            ? `${plural(people.length, "person", "people")}, with access to every client.`
            : `${plural(people.length, "person", "people")}, ${plural(admins, "admin")}. Everyone else sees only the clients marked here.`
        }
      >
        {data.canInvite && (
          <Button onClick={() => show({ kind: "invite" })}>
            <Plus /> Invite someone
          </Button>
        )}
      </PageHead>
      <section className="sheet @container/team overflow-hidden" aria-label="Access by client">
        <div className={cn("table-pane", grid)}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Person</th>
                {data.clients.map((c) => (
                  <th key={c.id} className="text-center!">
                    <span className="flex flex-col items-center gap-1.5 text-ink">
                      <Logo client={c} size={26} />
                      <span className="max-w-28 truncate">{c.name}</span>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.map(({ person, access }) => {
                const admin = access.find((m) => m.role === "admin")
                return (
                  <tr key={person.user_id}>
                    {/* A long address is shortened here rather than pushing the clients off the edge. */}
                    <td className="max-w-64">
                      <Person person={person} />
                    </td>
                    {admin ? (
                      <td colSpan={Math.max(1, data.clients.length)}>
                        <Access member={admin} wide />
                      </td>
                    ) : (
                      data.clients.map((c) => {
                        const m = access.find((m) => m.client_id === c.id)
                        return (
                          <td key={c.id} className="text-center">
                            {m ? (
                              <Access member={m} />
                            ) : (
                              <span className="text-ink-3" aria-label="No access">
                                –
                              </span>
                            )}
                          </td>
                        )
                      })
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <ul className={cn("divide-y", list)}>
          {people.map(({ person, access }) => (
            <li key={person.user_id} className="p-4">
              <Person person={person} />
              <div className="mt-3 grid gap-2 pl-[46px]">
                {access.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 text-sm">
                    {m.client_id ? <ClientName id={m.client_id} size={20} /> : <span>Every client</span>}
                    <Access member={m} />
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <Panel
        title="Invitations"
        className="mt-5"
        note={
          data.canInvite
            ? "Links are private, work once and expire after seven days."
            : data.mailSetup
              ? "Set up an email sender to invite people."
              : "New invitations need an email sender, which whoever runs the server can set up."
        }
        actions={
          !data.canInvite &&
          data.mailSetup && (
            <Button variant="outline" size="sm" onClick={() => show({ kind: "mail-setup" })}>
              <Mail /> Set up email
            </Button>
          )
        }
      >
        {data.invitations.length ? (
          <ul className="divide-y">
            {data.invitations.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3 first:pt-0 last:pb-0"
              >
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block truncate font-medium">{i.email}</span>
                  <span className="text-sm text-ink-2">
                    {roles[i.role]}
                    {i.client_id ? ` for ${data.clients.find((c) => c.id === i.client_id)?.name}` : ""}
                  </span>
                </span>
                <span className="text-sm text-ink-3">Expires {date(i.expires_at)}</span>
                <span className="flex gap-1.5">
                  {data.mailEnabled && (
                    <Tip text="Sends a new link. The one they have stops working.">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void mutate("invite", { email: i.email, role: i.role, clientId: i.client_id })
                        }
                      >
                        Resend
                      </Button>
                    </Tip>
                  )}
                  <Button variant="outline" size="sm" onClick={() => show({ kind: "revoke", invite: i })}>
                    Revoke
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={MailOpen} title="No invitations waiting" className="py-8" />
        )}
      </Panel>
    </>
  )
}

const rank = (access: Member[]) =>
  Math.min(...access.map((m) => ({ admin: 0, operator: 1, owner: 2, viewer: 3 })[m.role]))

function Person({ person }: { person: Member }) {
  const { data } = useApp()
  return (
    <span className="flex items-center gap-3">
      <Avatar name={person.name} size={34} />
      <span className="min-w-0">
        <span className="flex items-center gap-2 font-medium">
          {person.name}
          {person.user_id === data.user.id && <Chip className="h-5! px-2!">You</Chip>}
        </span>
        <span className="block truncate text-xs text-ink-3" title={person.email}>
          {person.email}
        </span>
      </span>
    </span>
  )
}

/** The role doubles as the way to take it away, except for your own. */
function Access({ member: m, wide }: { member: Member; wide?: boolean }) {
  const { data, show } = useApp()
  const own = m.user_id === data.user.id
  const label = wide ? "Admin, every client" : short[m.role]
  const look = cn(
    "relative inline-flex h-7 items-center justify-center rounded-full px-3 text-xs font-medium",
    wide && "w-full",
    looks[m.role],
  )
  if (own) return <span className={look}>{label}</span>
  return (
    <Tip text={`Remove ${short[m.role].toLowerCase()} access`}>
      <button
        type="button"
        className={cn(look, "group pressable hover:bg-bad-soft! hover:text-bad!")}
        onClick={() => show({ kind: "remove", person: m })}
        aria-label={`${label}. Remove access for ${m.name}`}
      >
        <span className="transition-opacity group-hover:opacity-0">{label}</span>
        <span className="absolute inset-0 grid place-items-center opacity-0 transition-opacity group-hover:opacity-100">
          {wide ? <UserRoundX size={15} /> : <X size={15} />}
        </span>
      </button>
    </Tip>
  )
}
