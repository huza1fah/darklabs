"use client"
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react"
import { ArrowUpRight, Check, LoaderCircle, ShieldCheck, X } from "lucide-react"
import { gbp, plural } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Field, tone } from "../bits"
import { EbayProblem, extrasOf, OptionalAccess, useConnect } from "../dialogs/connect-ebay"
import { Glass } from "../glass/lens"
import { useLiquid } from "../glass/liquid"
import { Vessel } from "../glass/vessel"
import { Button } from "../ui/button"
import { Input } from "../ui/input"
import { Problem } from "../bits"

type Step = "business" | "ebay" | "history" | "ready"
const labels: Record<Step, string> = {
  business: "Your business",
  ebay: "Connect eBay",
  history: "Import orders",
  ready: "Dashboard",
}

/**
 * Setup is one question at a time. The server decides which step comes next, so someone who leaves and
 * returns carries on from the same place.
 */
export function Onboarding({ started, finish }: { started: () => void; finish: () => void }) {
  const { data, client } = useApp()
  const store = data.stores.find((s) => s.client_id === client?.id)
  const steps: Step[] = data.portalOnly ? ["business", "ready"] : ["business", "ebay", "history", "ready"]
  const step: Step = !client?.business_confirmed
    ? "business"
    : data.portalOnly || store?.last_synced_at
      ? "ready"
      : store
        ? "history"
        : "ebay"
  const at = steps.indexOf(step)
  const arriving = step === "history" || (step === "ready" && !data.portalOnly)
  const { track, bead } = useLiquid(step)
  // Opening setup keeps it on screen through its last step, even though the server already counts it as done.
  useEffect(started, [])
  return (
    <div className="setup tone" style={tone(client?.avatar_color)}>
      <ol className="setup-track" aria-label="Setup steps" ref={track}>
        {bead}
        {steps.map((s, i) => (
          <li
            key={s}
            value={i + 1}
            data-bead={s}
            aria-current={s === step ? "step" : undefined}
            data-done={i < at || undefined}
          >
            {i < at ? <Check size={15} strokeWidth={2.4} /> : null}
            <span className="setup-label">{labels[s]}</span>
            {i < at && <span className="sr-only">Complete</span>}
          </li>
        ))}
      </ol>
      <Glass className="setup-pane" bezel={26} depth={70} frost={20}>
        <Fitted>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={arriving ? "import" : step}
              className="relative z-1"
              initial={{ opacity: 0, x: 34 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -34 }}
              transition={{ duration: 0.28, ease: [0.22, 0.9, 0.24, 1] }}
            >
              {step === "business" ? (
                <Business />
              ) : step === "ebay" ? (
                <Ebay later={finish} />
              ) : arriving ? (
                <Import
                  progress={store?.progress ?? 0}
                  stuck={store?.status === "reconnect"}
                  done={step === "ready"}
                  finish={finish}
                />
              ) : (
                <Ready finish={finish} />
              )}
            </motion.div>
          </AnimatePresence>
        </Fitted>
      </Glass>
    </div>
  )
}

function Business() {
  const { data, client, mutate, busy } = useApp()
  return (
    <form
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        void mutate("confirm", { name: new FormData(e.currentTarget).get("name") })
      }}
    >
      <h1 className="text-3xl font-semibold tracking-[-0.028em]">Welcome, {data.user.name.split(" ")[0]}</h1>
      <p className="mt-2 mb-7 max-w-[48ch] text-lg text-ink-2">
        {data.agency.name} set up this workspace for you. Check that the business name is right.
      </p>
      <Field label="Business name">
        <Input
          name="name"
          required
          maxLength={160}
          defaultValue={client?.name}
          className="h-14! rounded-[17px]! px-4! text-xl!"
          autoFocus
        />
      </Field>
      <Button size="lg" className="mt-6" disabled={busy}>
        {busy && <LoaderCircle className="animate-spin" />}
        Confirm business
      </Button>
    </form>
  )
}

function Ebay({ later }: { later: () => void }) {
  const { data, client } = useApp()
  const { begin, pending, error, unavailable } = useConnect()
  const [extras, setExtras] = useState(extrasOf())
  // The lists answer to the choices below them, so they are true of what eBay is about to ask.
  const can = [
    "See your seller profile",
    "Read orders, refunds and fees",
    "Read listings and stock levels",
    extras.analytics && "Read your seller level",
    extras.publishing && "Publish listing edits you approve",
  ]
  const cannot = [
    "See your eBay password",
    extras.publishing ? "Change a listing without your approval" : "Create or change listings",
    "Buy, refund or message buyers",
  ]
  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-[-0.028em]">Connect your eBay store</h1>
      <p className="mt-2 max-w-[52ch] text-lg text-ink-2">
        You’ll sign in on eBay’s own page and approve access there. You can withdraw it from eBay at any time.
      </p>
      <div className="mt-7 mb-6 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
        {(
          [
            [`${data.agency.name} can`, can, Check, "text-good"],
            [`${data.agency.name} can’t`, cannot, X, "text-ink-3"],
          ] as const
        ).map(([title, items, Icon, look]) => (
          <div key={title}>
            <h2 className="mb-2 text-base font-semibold">{title}</h2>
            <ul className="grid gap-1.5">
              {items.map(
                (item) =>
                  item && (
                    <li key={item} className="flex animate-in gap-2.5 text-ink-2 duration-300 fade-in-0">
                      <Icon size={17} strokeWidth={2.1} className={cn("mt-0.5 shrink-0", look)} />
                      {item}
                    </li>
                  ),
              )}
            </ul>
          </div>
        ))}
      </div>
      {!unavailable && (
        <div className="mb-6 border-t pt-5">
          <OptionalAccess value={extras} onChange={setExtras} />
        </div>
      )}
      {unavailable ? (
        <p className="flex items-start gap-2.5 rounded-[16px] bg-well-2 p-4 text-ink-2">
          <ShieldCheck size={18} className="mt-0.5" />
          {unavailable}
        </p>
      ) : error ? (
        <Problem>{error}</Problem>
      ) : (
        <EbayProblem />
      )}
      <div className="mt-6 flex flex-wrap gap-2.5">
        {!unavailable && (
          <Button size="lg" disabled={pending} onClick={() => begin({ ...extras, clientId: client!.id })}>
            {pending ? <LoaderCircle className="animate-spin" /> : <ArrowUpRight />}
            Continue to eBay
          </Button>
        )}
        <Button size="lg" variant="outline" onClick={later}>
          Do this later
        </Button>
      </div>
      {data.demo && !unavailable && (
        <p className="mt-4 text-sm text-ink-3">
          This demo skips eBay’s sign-in page and imports sample orders instead.
        </p>
      )}
    </div>
  )
}

/** The import and the finished dashboard share one vessel. It fills, then the figure inside becomes a tick. */
function Import({
  progress,
  stuck,
  done,
  finish,
}: {
  progress: number
  stuck: boolean
  done: boolean
  finish: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-10 gap-y-7">
      <Vessel value={done ? 100 : progress} done={done} label="Order history imported" size={214} />
      <div className="min-w-0 flex-1 basis-64">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={done ? "done" : stuck ? "stuck" : "running"}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.22, 0.9, 0.24, 1] } }}
            exit={{ opacity: 0, transition: { duration: 0.18 } }}
          >
            {done ? <Ready finish={finish} /> : <Importing progress={progress} stuck={stuck} skip={finish} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

function Importing({ progress, stuck, skip }: { progress: number; stuck: boolean; skip: () => void }) {
  const { data, client } = useApp()
  const { begin, pending, error, unavailable } = useConnect()
  const store = data.stores.find((s) => s.client_id === client?.id)
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-[-0.028em]">
        {stuck ? "The import stopped" : "Importing your orders"}
      </h1>
      <p className="mt-2 max-w-[44ch] text-lg text-ink-2" aria-live="polite">
        {stuck
          ? "eBay ended access before the import finished. Approve it again and the import starts over. Orders that already arrived are kept."
          : progress < 8
            ? "eBay approved access. Fetching the last 89 days of orders."
            : progress < 70
              ? "Orders come first. Fees and stock levels follow."
              : "Nearly there. Your dashboard opens as soon as the last orders are in."}
      </p>
      {!stuck && (
        <p className="mt-3 max-w-[44ch] text-ink-3">
          You can close this page. The import carries on and {client?.name} will be ready when you return.
        </p>
      )}
      {stuck &&
        (error || unavailable ? (
          <Problem className="mt-4">{error || unavailable}</Problem>
        ) : (
          <EbayProblem className="mt-4" />
        ))}
      <div className="mt-6 flex flex-wrap gap-2.5">
        {stuck && !unavailable && (
          <Button
            size="lg"
            disabled={pending}
            onClick={() => begin({ ...extrasOf(store), clientId: client!.id, storeId: store?.id })}
          >
            {pending ? <LoaderCircle className="animate-spin" /> : <ArrowUpRight />}
            Reconnect eBay
          </Button>
        )}
        <Button variant="outline" size="lg" onClick={skip}>
          {stuck ? "Do this later" : "Look around meanwhile"}
        </Button>
      </div>
    </>
  )
}

function Ready({ finish }: { finish: () => void }) {
  const { data } = useApp()
  const { sales, orders, profit } = data.dashboard!.totals
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus({ preventScroll: true }), [])
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-[-0.028em]">
        {data.portalOnly ? "You’re set up" : "Your dashboard is ready"}
      </h1>
      <p className="mt-2 max-w-[50ch] text-lg text-ink-2">
        {data.portalOnly
          ? "Reports, tasks and updates are ready now. Sales appear once eBay connections open."
          : `The last 30 days hold ${plural(orders, "order")} worth ${gbp(sales, 0)}. New orders arrive every five minutes.`}
      </p>
      {!data.portalOnly && profit === null && (
        <p className="mt-3 max-w-[50ch] text-ink-3">
          eBay doesn’t know what your products cost you. Net profit appears once {data.agency.name} has added
          those costs.
        </p>
      )}
      <Button size="lg" className="mt-6" onClick={finish} ref={button}>
        Open dashboard
      </Button>
    </>
  )
}

/** Grows and shrinks with its content, so a new step reads as the same pane rather than another one. */
function Fitted({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null)
  const height = useMotionValue<number | "auto">("auto")
  const still = useReducedMotion()
  useLayoutEffect(() => {
    const node = inner.current!
    let first = true
    const observer = new ResizeObserver(() => {
      if (first || still) height.jump(node.offsetHeight)
      else animate(height, node.offsetHeight, { type: "spring", duration: 0.55, bounce: 0.14 })
      first = false
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [height, still])
  return (
    <motion.div style={{ height }}>
      <div ref={inner}>{children}</div>
    </motion.div>
  )
}
