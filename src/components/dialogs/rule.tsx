"use client"
import { useEffect, useId, useState, type ReactNode } from "react"
import { ChevronsUpDown, CircleCheck, CircleDashed, LoaderCircle, Zap } from "lucide-react"
import { toast } from "sonner"
import { api, RequestError } from "@/lib/client"
import { plural, spokenDates } from "@/lib/format"
import type { Workspace } from "@/lib/models"
import {
  defaultLimit,
  noLimit,
  rolling,
  type Effect,
  type Kind,
  type Outcome,
  type Rule,
} from "@/lib/rule-types"
import { ruleEffects, ruleKinds } from "@/lib/rule-words"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Field, Problem } from "../bits"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Actions, Box } from "./frame"

const kinds = Object.keys(ruleKinds) as Kind[]
const effects = Object.keys(ruleEffects) as Effect[]
const limits: Record<Kind, { label: string; min: number; max: number }> = {
  stock: { label: "Units", min: 1, max: 2147483647 },
  sales: { label: "Percent", min: 1, max: 100 },
  margin: { label: "Percent", min: 0, max: 100 },
  refunds: { label: "Percent", min: 1, max: 100 },
  target: { label: "Pounds", min: 0.01, max: 21474836.47 },
  feedback: { label: "", min: 0, max: 0 },
  dispatch: { label: "", min: 0, max: 0 },
}
/** A sales target is typed in pounds and kept in pence. */
const typed = (kind: Kind, limit: number) => String(kind === "target" ? limit / 100 : limit)

/** Administrators can take on work for any client, operators only for their own. */
const teamOf = (data: Workspace, clientId?: string) =>
  data.people
    .filter((p) => p.role === "admin" || (p.role === "operator" && p.client_id === clientId))
    .sort((a, b) => Number(b.user_id === data.user.id) - Number(a.user_id === data.user.id))

/** The rule is written as the sentence it will read as, and says what it would do with today's figures. */
export function RuleEditor({ open, rule, start }: { open: boolean; rule?: Rule; start: Kind }) {
  const { data, scope, show, reload } = useApp()
  const [busy, setBusy] = useState(false)
  const stores = data.stores.filter(
    (s) =>
      s.id === rule?.store_id ||
      (!rule &&
        (!scope.clientId || s.client_id === scope.clientId) &&
        (!scope.storeId || s.id === scope.storeId)),
  )
  const [kind, setKind] = useState(rule?.trigger_kind ?? start)
  const [limit, setLimit] = useState(typed(kind, rule?.threshold ?? defaultLimit[kind]))
  const [days, setDays] = useState(rule?.period_days ?? 7)
  const [storeId, setStore] = useState(rule?.store_id ?? stores[0]?.id ?? "")
  const store = stores.find((s) => s.id === storeId)
  const team = teamOf(data, store?.client_id)
  const [effect, setEffect] = useState<Effect>(rule?.effect ?? ruleKinds[kind].effect)
  const [memberId, setMember] = useState(rule ? (rule.member_id ?? "") : (team[0]?.id ?? ""))
  const person = team.find((p) => p.id === memberId)
  const [name, setName] = useState(rule?.name ?? ruleKinds[kind].name)

  const { label, min, max } = limits[kind]
  const value = Number(limit)
  const wrong =
    !noLimit(kind) &&
    (!limit.trim() || !(value >= min && value <= max) || (kind !== "target" && !Number.isInteger(value)))
      ? kind === "target"
        ? "Enter an amount in pounds."
        : `Enter a whole number${max > 100 ? "" : ` from ${min} to ${max}`}.`
      : effect !== "report" && !person
        ? "Choose who it’s for."
        : ""
  const settings = {
    clientId: store?.client_id,
    storeId,
    trigger_kind: kind,
    threshold: noLimit(kind) ? 0 : kind === "target" ? Math.round(value * 100) : value,
    period_days: days,
    effect,
    member_id: effect === "report" ? null : memberId,
  }
  const now = useOutcome(settings, !store || !!wrong)
  // Nobody turns on a rule without having seen what it would do.
  const ready = !!now.outcome && !now.waiting && !!name.trim() && !busy
  async function save(enabled: boolean) {
    if (!ready) return
    setBusy(true)
    let done = true
    try {
      await api("/api/platform/rules", {
        agencyId: scope.agencyId,
        ...settings,
        op: "save",
        name: name.trim(),
        enabled,
        id: rule?.id,
        revision: rule?.revision,
      })
      toast.success(
        enabled === !!rule?.enabled && rule
          ? "Rule saved"
          : enabled
            ? "Rule turned on"
            : "Rule saved, paused",
      )
    } catch (e) {
      toast.error((e as Error).message)
      // Somebody else has changed it meanwhile. The list shows their version, which can be opened again.
      done = e instanceof RequestError && e.status === 409
    }
    setBusy(false)
    if (!done) return
    show(null)
    await reload()
  }

  function change(next: Kind) {
    setKind(next)
    setLimit(typed(next, defaultLimit[next]))
    // What nobody has changed keeps up with the condition.
    if (name === ruleKinds[kind].name) setName(ruleKinds[next].name)
    if (effect === ruleKinds[kind].effect) setEffect(ruleKinds[next].effect)
  }
  function move(id: string) {
    const next = teamOf(data, stores.find((s) => s.id === id)?.client_id)
    setStore(id)
    if (!next.some((p) => p.id === memberId)) setMember(next[0]?.id ?? "")
  }

  return (
    <Box open={open} title={rule ? "Edit rule" : "New rule"} className="dialog-rule">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          // Return saves a new rule without setting it to work.
          void save(!!rule?.enabled)
        }}
      >
        <div>
          {/* Every part that can change is a control, in the place where it is read. */}
          <p className="rule-line">
            When{" "}
            <Choice label="What to watch for" value={kind} shown={ruleKinds[kind].when} onChange={change}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {ruleKinds[k].when}
                </option>
              ))}
            </Choice>{" "}
            {!noLimit(kind) && (
              <>
                <Amount
                  label={label}
                  before={kind === "target" ? "£" : ""}
                  after={kind === "stock" ? (value === 1 ? "unit" : "units") : kind === "target" ? "" : "%"}
                  value={limit}
                  min={min}
                  max={max}
                  step={kind === "target" ? 0.01 : 1}
                  invalid={!!wrong && !wrong.startsWith("Choose")}
                  onChange={setLimit}
                />{" "}
              </>
            )}
            {ruleKinds[kind].of && ruleKinds[kind].of + " "}
            {rolling(kind) && (
              <>
                over{" "}
                <Choice
                  label="Days to add up"
                  value={String(days)}
                  shown={plural(days, "day")}
                  onChange={(v) => setDays(Number(v))}
                >
                  {[7, 14, 30].map((n) => (
                    <option key={n} value={n}>
                      {n} days
                    </option>
                  ))}
                </Choice>{" "}
              </>
            )}
            at{" "}
            {stores.length > 1 ? (
              <Choice label="Store" value={storeId} shown={store?.name} onChange={move}>
                {data.clients
                  .filter((c) => stores.some((s) => s.client_id === c.id))
                  .map((c) => (
                    <optgroup key={c.id} label={c.name}>
                      {stores
                        .filter((s) => s.client_id === c.id)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
              </Choice>
            ) : (
              <strong className="font-medium">{store?.name}</strong>
            )}
          </p>
          <p className="rule-line">
            then{" "}
            <Choice label="What to do" value={effect} shown={ruleEffects[effect].does} onChange={setEffect}>
              {effects.map((e) => (
                <option key={e} value={e}>
                  {ruleEffects[e].does}
                </option>
              ))}
            </Choice>{" "}
            {effect !== "report" && (
              <>
                {effect === "task" && "for "}
                <Choice
                  label="Who it’s for"
                  value={person ? memberId : ""}
                  shown={person?.name ?? "choose a teammate"}
                  onChange={setMember}
                >
                  {!person && <option value="">Choose a teammate</option>}
                  {team.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.user_id === data.user.id && " (you)"}
                    </option>
                  ))}
                </Choice>
              </>
            )}
          </p>
          <p className="mt-2.5 text-xs text-ink-3">
            {ruleKinds[kind].note} {ruleEffects[effect].note}
          </p>
        </div>
        {wrong ? (
          <Problem>{wrong}</Problem>
        ) : now.error ? (
          <Problem>{now.error}</Problem>
        ) : (
          <Now
            outcome={now.outcome}
            waiting={now.waiting}
            kind={kind}
            effect={effect}
            person={person?.name}
          />
        )}
        <Field
          label="Name"
          hint={
            effect === "notify"
              ? "The notification starts with it."
              : `The ${effect === "task" ? "task" : "report"} is called this, followed by the store.`
          }
        >
          <Input value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} />
        </Field>
        {data.portalOnly && !rule?.enabled && (
          <p className="text-sm text-ink-2">
            Automatic checks are off on this server, so the rule is saved paused.
          </p>
        )}
        <Actions>
          {rule?.enabled ? (
            <>
              <Button type="button" variant="outline" disabled={!ready} onClick={() => void save(false)}>
                Save and pause
              </Button>
              <Button disabled={!ready}>Save changes</Button>
            </>
          ) : data.portalOnly ? (
            <Button disabled={!ready}>Save paused</Button>
          ) : (
            <>
              <Button variant="outline" disabled={!ready}>
                Save paused
              </Button>
              <Button type="button" disabled={!ready} onClick={() => void save(true)}>
                {busy && <LoaderCircle className="animate-spin" />}
                Save and turn on
              </Button>
            </>
          )}
        </Actions>
      </form>
    </Box>
  )
}

type Answer = { outcome?: Outcome; error?: string }
/**
 * Asks the server what these settings find right now, shortly after the last change. It never writes. The last
 * answer stays in view until the next one is there, so the dialog doesn't jump while somebody types.
 */
function useOutcome(settings: object, skip: boolean): Answer & { waiting: boolean } {
  const { scope } = useApp()
  const key = skip ? "" : JSON.stringify(settings)
  const [{ of, ...answer }, setAnswer] = useState<Answer & { of: string }>({ of: "" })
  useEffect(() => {
    if (!key) return
    let alive = true
    const look = () =>
      api<Outcome>("/api/platform/rules", {
        agencyId: scope.agencyId,
        ...JSON.parse(key),
        op: "preview",
        name: "Preview",
      })
        .then((outcome) => alive && setAnswer({ of: key, outcome }))
        .catch((e) => alive && setAnswer({ of: key, error: e.message }))
    // The first look is immediate. After that it waits for the typing to pause.
    const timer = setTimeout(look, of ? 350 : 0)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [key, scope.agencyId])
  return { ...answer, waiting: of !== key }
}

const acts: Record<Effect, (person?: string) => string> = {
  task: (person) => `The first check creates a task for ${person}.`,
  notify: (person) => `The first check notifies ${person}.`,
  report: () => "The first check drafts a report.",
}
function Now({
  outcome,
  waiting,
  kind,
  effect,
  person,
}: {
  outcome?: Outcome
  waiting: boolean
  kind: Kind
  effect: Effect
  person?: string
}) {
  const met = outcome?.met
  const target = kind === "target"
  const Icon = waiting ? LoaderCircle : met ? Zap : met === null ? CircleDashed : CircleCheck
  return (
    <div
      role="status"
      aria-busy={waiting}
      className="flex min-h-20 items-start gap-3 rounded-[16px] bg-well p-3.5 text-sm"
    >
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-[10px] transition-colors",
          waiting || met === null
            ? "bg-well-2 text-ink-2"
            : met || target
              ? "bg-brand-soft text-brand-deep"
              : "bg-good-soft text-good",
        )}
      >
        <Icon size={16} strokeWidth={1.9} className={waiting ? "animate-spin" : ""} />
      </span>
      <div className={cn("min-w-0 flex-1 transition-opacity", waiting && outcome && "opacity-45")}>
        <p className="font-medium">
          {!outcome
            ? "Checking the store"
            : met
              ? target
                ? "Already reached"
                : "True right now"
              : met === null
                ? "Can’t tell yet"
                : target
                  ? "Not reached yet"
                  : "All clear right now"}
        </p>
        {outcome && (
          <p className="mt-0.5 [overflow-wrap:anywhere] text-ink-2">
            {spokenDates(outcome.message)} {met && acts[effect](person)}
          </p>
        )}
      </div>
    </div>
  )
}

/** Looks like part of the sentence and opens the device's own list. */
function Choice<T extends string>({
  label,
  value,
  shown,
  onChange,
  children,
}: {
  label: string
  value: T
  shown: ReactNode
  onChange: (value: T) => void
  children: ReactNode
}) {
  return (
    <span className="rule-part">
      <span aria-hidden className="truncate">
        {shown}
      </span>
      <ChevronsUpDown aria-hidden size={14} strokeWidth={2} />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {children}
      </select>
    </span>
  )
}

function Amount({
  label,
  before,
  after,
  value,
  invalid,
  onChange,
  ...limits
}: {
  label: string
  before: string
  after: string
  value: string
  min: number
  max: number
  step: number
  invalid: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <label className="rule-part" htmlFor={id}>
      {before}
      <input
        id={id}
        type="number"
        inputMode={limits.step < 1 ? "decimal" : "numeric"}
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={value}
        style={{ width: `calc(${Math.max(value.length, 1) * 1.08}ch + 2px)` }}
        onChange={(e) => onChange(e.target.value)}
        {...limits}
      />
      {after && <span className={/^\w/.test(after) ? "ml-0.5" : undefined}>{after}</span>}
    </label>
  )
}
