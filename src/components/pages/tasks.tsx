"use client"
import { useEffect, useState, type ComponentProps, type ReactNode } from "react"
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core"
import { ChevronsUp, Lock, Plus } from "lucide-react"
import { due, plural } from "@/lib/format"
import { today, type Task } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Avatar, Chip, Empty, Logo, Panel, Tip, useMedia } from "../bits"
import { Segments } from "../glass/liquid"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"

export const taskStates = { todo: "To do", in_progress: "In progress", done: "Done" } as const
type State = Task["status"]
const states = Object.keys(taskStates) as State[]
const empty: Record<State, string> = {
  todo: "Nothing to start",
  in_progress: "Nothing under way",
  done: "Nothing finished yet",
}

/** Left and right move a picked-up task one whole column at a time. */
const byColumn: KeyboardCoordinateGetter = (event, { context }) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.code]
  if (!step) return
  event.preventDefault()
  const at = states.indexOf(context.over?.id as State)
  const next = context.droppableRects.get(states[Math.min(states.length - 1, Math.max(0, at + step))])
  return next && { x: next.left + 8, y: next.top + 46 }
}

export function Tasks() {
  const { data, staff, show, mutate } = useApp()
  const [mine, setMine] = useState<"all" | "mine">("all")
  const [moved, setMoved] = useState<Record<string, State>>({})
  const [column, setColumn] = useState<State>("todo")
  const [lifted, setLifted] = useState<string | null>(null)
  const narrow = useMedia("(max-width: 860px)")
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    // Enter keeps its usual meaning and opens the task.
    useSensor(KeyboardSensor, {
      coordinateGetter: byColumn,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  )
  // The server's answer replaces the optimistic position.
  useEffect(() => setMoved({}), [data.tasks])
  const tasks = data.tasks
    .map((t) => (moved[t.id] ? { ...t, status: moved[t.id] } : t))
    .filter((t) => mine === "all" || t.assignee_id === data.user.id)
  const open = tasks.filter((t) => t.status !== "done")
  const late = open.filter((t) => t.due_date && t.due_date < today()).length
  async function move(task: Task, status: State) {
    if (task.status === status) return
    setMoved((m) => ({ ...m, [task.id]: status }))
    const saved = await mutate(
      "task-status",
      { clientId: task.client_id, id: task.id, status },
      `Moved to ${taskStates[status].toLowerCase()}`,
    )
    if (!saved) setMoved(({ [task.id]: _, ...rest }) => rest)
  }
  const detail = open.length
    ? `${plural(open.length, "open task")}${late ? `, ${late} overdue` : ", none overdue"}.`
    : tasks.length
      ? "Everything is done."
      : mine === "mine"
        ? "Nothing is assigned to you."
        : "Nothing here yet."
  const active = tasks.find((t) => t.id === lifted)
  const titleOf = (id: string | number) => tasks.find((t) => t.id === id)?.title ?? "The task"
  if (!staff)
    return (
      <>
        <PageHead
          title="Tasks"
          detail={
            open.length ? `${data.agency.name} is working on ${plural(open.length, "task")} for you.` : detail
          }
        />
        <div className="grid gap-5">
          {states.map((s) => {
            const list = tasks.filter((t) => t.status === s)
            return (
              list.length > 0 && (
                <Panel key={s} title={taskStates[s]} bare className="pb-3">
                  <div className="px-3">
                    {list.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="matter"
                        onClick={() => show({ kind: "view-task", task: t })}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{t.title}</span>
                          {t.description && (
                            <span className="line-clamp-1 text-sm text-ink-2">{t.description}</span>
                          )}
                        </span>
                        <Due task={t} />
                      </button>
                    ))}
                  </div>
                </Panel>
              )
            )
          })}
          {!tasks.length && (
            <Panel>
              <Empty title="No shared tasks">
                Work your agency shares with you appears here, with its progress.
              </Empty>
            </Panel>
          )}
        </div>
      </>
    )
  return (
    <>
      <PageHead title="Tasks" detail={detail}>
        <Segments
          label="Assigned to"
          value={mine}
          onChange={setMine}
          options={[
            { value: "all", label: "Everyone" },
            { value: "mine", label: "Mine" },
          ]}
        />
        {data.clients.length > 0 && (
          <Button onClick={() => show({ kind: "task" })}>
            <Plus /> New task
          </Button>
        )}
      </PageHead>
      {narrow ? (
        <>
          <Segments
            label="Status"
            value={column}
            onChange={setColumn}
            className="mb-4 flex! *:flex-1"
            options={states.map((s) => ({
              value: s,
              label: taskStates[s],
              count: tasks.filter((t) => t.status === s).length,
            }))}
          />
          <div className="grid gap-2.5">
            {tasks
              .filter((t) => t.status === column)
              .map((t) => (
                <Card key={t.id} task={t} onClick={() => show({ kind: "view-task", task: t })} />
              ))}
            {!tasks.some((t) => t.status === column) && <Empty title={empty[column]} />}
          </div>
        </>
      ) : (
        <DndContext
          id="tasks"
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={(e) => setLifted(String(e.active.id))}
          onDragCancel={() => setLifted(null)}
          onDragEnd={({ active, over }) => {
            setLifted(null)
            const task = tasks.find((t) => t.id === active.id)
            if (task && over) void move(task, over.id as State)
          }}
          accessibility={{
            screenReaderInstructions: {
              draggable:
                "Press space to pick up a task, the arrow keys to move it between columns, and space to drop it.",
            },
            announcements: {
              onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
              onDragOver: ({ over }) => (over ? `Over ${taskStates[over.id as State]}.` : undefined),
              onDragEnd: ({ active, over }) =>
                over
                  ? `Dropped ${titleOf(active.id)} in ${taskStates[over.id as State]}.`
                  : `${titleOf(active.id)} is back where it was.`,
              onDragCancel: ({ active }) => `${titleOf(active.id)} is back where it was.`,
            },
          }}
        >
          <div className="grid grid-cols-3 items-start gap-4">
            {states.map((s) => {
              const list = tasks.filter((t) => t.status === s)
              return (
                <Column
                  key={s}
                  state={s}
                  count={list.length}
                  add={
                    s !== "done" && !!data.clients.length
                      ? () => show({ kind: "task", status: s })
                      : undefined
                  }
                >
                  {list.map((t) => (
                    <Draggable key={t.id} task={t} onClick={() => show({ kind: "view-task", task: t })} />
                  ))}
                  {!list.length && <p className="px-3 py-9 text-center text-sm text-ink-3">{empty[s]}</p>}
                </Column>
              )
            })}
          </div>
          <DragOverlay dropAnimation={{ duration: 260, easing: "cubic-bezier(0.22, 0.9, 0.24, 1)" }}>
            {active && <Card task={active} lifted />}
          </DragOverlay>
        </DndContext>
      )}
    </>
  )
}

function Column({
  state,
  count,
  add,
  children,
}: {
  state: State
  count: number
  add?: () => void
  children: ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: state })
  return (
    <section ref={setNodeRef} className="task-column" data-over={isOver} aria-label={taskStates[state]}>
      <header className="flex h-9 items-center gap-2 px-2 pb-1">
        <h2 className="text-base font-semibold">{taskStates[state]}</h2>
        <span className="text-sm text-ink-3 tabular">{count}</span>
        {add && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label={`New task in ${taskStates[state].toLowerCase()}`}
            onClick={add}
          >
            <Plus />
          </Button>
        )}
      </header>
      <div className="grid gap-2">{children}</div>
    </section>
  )
}

function Draggable({ task, onClick }: { task: Task; onClick: () => void }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id })
  return (
    <Card
      ref={setNodeRef}
      task={task}
      onClick={onClick}
      {...attributes}
      {...listeners}
      aria-roledescription="draggable task"
      style={isDragging ? { opacity: 0.25 } : undefined}
    />
  )
}

function Due({ task: t }: { task: Task }) {
  if (!t.due_date) return null
  const now = today()
  const open = t.status !== "done"
  return (
    <span
      className={cn(
        "shrink-0 text-xs whitespace-nowrap",
        open && t.due_date < now
          ? "font-medium text-bad"
          : open && t.due_date === now
            ? "font-medium text-warn"
            : "text-ink-3",
      )}
    >
      {open
        ? due(t.due_date, now)
        : due(t.due_date, t.due_date > now ? now : t.due_date).replace("Due today", "Finished")}
    </span>
  )
}

function Card({ task: t, lifted, ...props }: { task: Task; lifted?: boolean } & ComponentProps<"button">) {
  const { data, client } = useApp()
  const owner = data.clients.find((c) => c.id === t.client_id)
  const person = data.people.find((p) => p.user_id === t.assignee_id)
  return (
    <button
      type="button"
      className="task-card"
      data-lifted={lifted}
      data-done={t.status === "done"}
      {...props}
    >
      {!client && owner && (
        <span className="mb-1.5 flex items-center gap-1.5 text-xs text-ink-2">
          <Logo client={owner} size={16} />
          <span className="truncate">{owner.name}</span>
        </span>
      )}
      <span className="block font-medium [text-wrap:pretty]">{t.title}</span>
      <span className="mt-3 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1.5">
        {t.priority === "high" && t.status !== "done" && (
          <Chip tone="warn" icon={ChevronsUp}>
            High
          </Chip>
        )}
        <Due task={t} />
        <span className="ml-auto flex items-center gap-2">
          {t.internal ? (
            <Tip text="Only your team can see this">
              <Lock size={14} className="text-ink-3" />
            </Tip>
          ) : null}
          {person && (
            <Tip text={person.name}>
              <span>
                <Avatar name={person.name} size={24} />
              </span>
            </Tip>
          )}
        </span>
      </span>
    </button>
  )
}
