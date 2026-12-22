"use client"
import { useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { LoaderCircle, Lock, MessagesSquare, Users } from "lucide-react"
import { stop } from "@/lib/format"
import type { Note } from "@/lib/models"
import { useApp } from "../app"
import { Empty, Panel } from "../bits"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { NativeSelect, Textarea } from "../ui/input"
import { NoteCard } from "./parts"

/**
 * Staff write in one of two lanes, so there is never a checkbox between a private note and the client.
 * Clients see a single feed that only ever contains the shared lane.
 */
export function Updates() {
  const { data, staff, client } = useApp()
  if (!staff)
    return (
      <>
        <PageHead
          title="Updates"
          detail={stop(`What ${data.agency.name} has been doing for ${client?.name ?? "you"}`)}
        />
        {data.notes.length ? (
          <Panel bare>
            <Feed notes={data.notes} />
          </Panel>
        ) : (
          <Panel>
            <Empty icon={MessagesSquare} title="No updates yet">
              Your account manager’s updates appear here as soon as they’re shared.
            </Empty>
          </Panel>
        )}
      </>
    )
  return (
    <>
      <PageHead
        title="Notes"
        detail={
          client
            ? `Kept with ${client.name}’s workspace.`
            : "What your team knows, and what clients have been told."
        }
      />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <Lane internal />
        <Lane internal={false} />
      </div>
    </>
  )
}

function Feed({ notes, lane }: { notes: Note[]; lane?: boolean }) {
  return (
    <ul>
      <AnimatePresence initial={false}>
        {notes.map((n) => (
          <motion.li
            key={n.id}
            layout="position"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            transition={{ type: "spring", stiffness: 420, damping: 42 }}
            className="overflow-hidden border-t first:border-0"
          >
            <div className="px-5 py-4 sm:px-6">
              <NoteCard note={n} lane={lane} />
            </div>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  )
}

function Lane({ internal }: { internal: boolean }) {
  const { data, client, mutate, busy } = useApp()
  const [text, setText] = useState("")
  const [target, setTarget] = useState(data.clients[0]?.id ?? "")
  const form = useRef<HTMLFormElement>(null)
  const notes = data.notes.filter((n) => n.internal === internal)
  const about = client ?? data.clients.find((c) => c.id === target)
  const Icon = internal ? Lock : Users
  return (
    <section className="sheet overflow-hidden" aria-label={internal ? "Team only" : "Shared with the client"}>
      <header className="flex items-center gap-3 px-5 pt-5 sm:px-6">
        <span
          className={
            "grid size-9 place-items-center rounded-[12px] " +
            (internal ? "bg-well-2 text-ink-2" : "bg-brand-soft text-brand-deep")
          }
        >
          <Icon size={17} />
        </span>
        <div>
          <h2 className="text-lg font-semibold">{internal ? "Team only" : "Shared with the client"}</h2>
          <p className="text-sm text-ink-3">
            {internal ? "Clients never see these" : "Appears in the client’s portal straight away"}
          </p>
        </div>
      </header>
      {data.clients.length > 0 && (
        <form
          ref={form}
          className="grid gap-2.5 border-b px-5 pt-4 pb-5 sm:px-6"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!about || !text.trim()) return
            const saved = await mutate(
              "note",
              { clientId: about.id, body: text.trim(), internal },
              internal ? "Note saved for your team" : `Shared with ${about.name}`,
            )
            if (saved) setText("")
          }}
        >
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) form.current?.requestSubmit()
            }}
            maxLength={12000}
            aria-label={internal ? "New team note" : "New client update"}
            placeholder={
              internal
                ? "Something the team should know"
                : `Tell ${client?.name ?? "a client"} what has changed`
            }
          />
          <div className="flex items-center gap-2">
            {!client && (
              <NativeSelect
                aria-label="Client"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="h-8! rounded-full! text-sm!"
              >
                {data.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            )}
            <Button
              size="sm"
              className="ml-auto"
              variant={internal ? "secondary" : "default"}
              disabled={busy || !text.trim()}
            >
              {busy && <LoaderCircle className="animate-spin" />}
              {internal ? "Save note" : "Share update"}
            </Button>
          </div>
        </form>
      )}
      {notes.length ? (
        <Feed notes={notes} lane />
      ) : (
        <p className="px-6 py-10 text-center text-sm text-ink-3">
          {internal ? "No team notes yet" : "Nothing shared with clients yet"}
        </p>
      )}
    </section>
  )
}
