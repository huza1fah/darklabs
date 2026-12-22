"use client"
import { useEffect, useMemo, useState, type CSSProperties } from "react"
import { AnimatePresence, motion } from "motion/react"
import { CircleAlert, CircleCheck, Globe, Link2, LoaderCircle, Mail } from "lucide-react"
import { brandAdvice, brandVariables, clientColours, isHex } from "@/lib/color"
import { stop } from "@/lib/format"
import { useApp } from "../app"
import { Field, Mark, Panel } from "../bits"
import { Glass } from "../glass/lens"
import { Segments } from "../glass/liquid"
import { soloScene, useScene } from "../glass/room"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { Input, Textarea } from "../ui/input"
import { Switch } from "../ui/switch"

type Draft = {
  name: string
  logo: string
  color: string
  favicon: string
  support: string
  legal: string
  inviteTemplate: string
  reportTemplate: string
  storeLimit: string
  assistant: boolean
  weeklyDrafts: boolean
}
type View = "portal" | "signin" | "email"

/**
 * The brand studio. The whole interface, including the light in the room, wears the draft while it is being
 * edited, so the preview is the product itself. Leaving without saving puts the old brand back.
 */
export function Settings() {
  const { data, mutate, busy, show } = useApp()
  const a = data.agency
  const b = a.branding
  const saved = useMemo<Draft>(
    () => ({
      name: a.name,
      logo: a.logo_url || "",
      color: a.brand_color,
      favicon: b.favicon || "",
      support: b.support || "",
      legal: b.legal || "",
      inviteTemplate: b.inviteTemplate || "",
      reportTemplate: b.reportTemplate || "",
      storeLimit: String(b.storeLimit || 0),
      assistant: b.assistant !== false,
      weeklyDrafts: !data.portalOnly && !!b.weeklyDrafts,
    }),
    [JSON.stringify(a), data.portalOnly],
  )
  const [draft, setDraft] = useState(saved)
  const [view, setView] = useState<View>("portal")
  useEffect(() => setDraft(saved), [saved])
  const changed = JSON.stringify(draft) !== JSON.stringify(saved)
  const colour = isHex(draft.color) ? draft.color : saved.color
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }))

  const wear = (hex: string) => {
    for (const [name, value] of Object.entries(brandVariables(hex)))
      document.documentElement.style.setProperty(name, value)
  }
  useEffect(() => wear(colour), [colour])
  useEffect(() => () => wear(a.brand_color), [a.brand_color])
  useScene(
    useMemo(() => soloScene("brand", colour), [colour]),
    colour,
    1,
  )

  const text = (
    key: "name" | "logo" | "favicon" | "support" | "legal",
    props: React.ComponentProps<"input">,
  ) => <Input name={key} value={draft[key]} onChange={(e) => set(key, e.target.value)} {...props} />
  const advice = brandAdvice(draft.color)
  const fine = isHex(draft.color)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void mutate(
          "brand",
          {
            name: draft.name,
            logo: draft.logo,
            color: draft.color,
            branding: {
              favicon: draft.favicon,
              support: draft.support,
              legal: draft.legal,
              inviteTemplate: draft.inviteTemplate,
              reportTemplate: draft.reportTemplate,
              assistant: draft.assistant,
              weeklyDrafts: data.portalOnly ? undefined : draft.weeklyDrafts,
              storeLimit: Number(draft.storeLimit),
            },
          },
          "Changes saved. Every client sees them now.",
        )
      }}
    >
      <PageHead
        title="Brand and settings"
        detail="Choose a colour and everything around you takes it on. Clients see nothing until you save."
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel title="Identity">
          <div className="grid gap-5">
            <Field label="Agency name">{text("name", { required: true, maxLength: 160 })}</Field>
            <fieldset className="grid gap-2.5">
              <legend className="mb-2 text-sm font-medium">Brand colour</legend>
              <div className="flex flex-wrap items-center gap-2.5">
                {clientColours.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Use ${c}`}
                    aria-pressed={draft.color.toLowerCase() === c}
                    className="swatch"
                    style={{ "--swatch": c } as CSSProperties}
                    onClick={() => set("color", c)}
                  />
                ))}
                <label className="swatch swatch-any" style={{ "--swatch": colour } as CSSProperties}>
                  <span className="sr-only">Choose any colour</span>
                  <input type="color" value={colour} onChange={(e) => set("color", e.target.value)} />
                </label>
                <Input
                  aria-label="Brand colour as hex"
                  value={draft.color}
                  onChange={(e) => set("color", e.target.value.trim())}
                  maxLength={7}
                  spellCheck={false}
                  aria-invalid={!fine}
                  pattern="#[0-9a-fA-F]{6}"
                  className="w-28! tabular"
                />
              </div>
              <p className="flex items-start gap-2 text-sm text-ink-2" role="status">
                {fine ? (
                  <CircleCheck size={16} className="mt-0.5 text-good" />
                ) : (
                  <CircleAlert size={16} className="mt-0.5 text-bad" />
                )}
                {advice}
              </p>
            </fieldset>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Logo address" hint="A square image works best">
                {text("logo", { type: "url", placeholder: "https://" })}
              </Field>
              <Field label="Favicon address">
                {text("favicon", { type: "url", placeholder: "https://" })}
              </Field>
              <Field label="Support email">
                {text("support", { type: "email", placeholder: "help@example.com" })}
              </Field>
              <Field label="Terms and privacy page">
                {text("legal", { type: "url", placeholder: "https://" })}
              </Field>
            </div>
            <p className="flex items-start gap-2.5 rounded-[16px] bg-well p-3.5 text-sm text-ink-2">
              <Globe size={17} className="mt-0.5" />
              {a.domain_verified
                ? `Clients sign in at ${a.domain}, which is verified.`
                : "Clients sign in at the shared portal address. A custom domain is verified on the server."}
            </p>
          </div>
        </Panel>
        <section className="sheet p-2.5 xl:sticky xl:top-20" aria-label="Preview">
          <div className="flex flex-wrap items-center justify-between gap-3 px-2.5 pt-2 pb-3">
            <h2 className="text-lg font-semibold">What clients see</h2>
            <Segments
              size="sm"
              label="Preview"
              value={view}
              onChange={setView}
              options={[
                { value: "portal", label: "Portal" },
                { value: "signin", label: "Sign in" },
                { value: "email", label: "Invitation" },
              ]}
            />
          </div>
          <Preview view={view} draft={draft} />
        </section>
      </div>

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-2">
        <Panel title="Words">
          <div className="grid gap-4">
            <Field
              label="Invitation email introduction"
              hint={data.canInvite ? undefined : "Used once email delivery is set up"}
            >
              <Textarea
                value={draft.inviteTemplate}
                onChange={(e) => set("inviteTemplate", e.target.value)}
                maxLength={1000}
                placeholder={stop(`You have been invited to ${draft.name}`)}
              />
            </Field>
            <Field label="Report introduction" hint="Placed at the top of every generated draft">
              <Textarea
                value={draft.reportTemplate}
                onChange={(e) => set("reportTemplate", e.target.value)}
                maxLength={1000}
              />
            </Field>
          </div>
        </Panel>
        <Panel title="Features and limits">
          <div className="grid divide-y">
            <Toggle
              title="Assistant"
              detail="Four read-only answers drawn from each person’s own workspace"
              checked={draft.assistant}
              onChange={(v) => set("assistant", v)}
            />
            <Toggle
              title="Monday report drafts"
              detail={
                data.portalOnly
                  ? "Needs the background worker, which is switched off here"
                  : data.demo
                    ? "Runs on the hosted portal, not in this demo"
                    : "Written for connected clients. Your team reviews each one before it’s published"
              }
              checked={draft.weeklyDrafts}
              disabled={data.portalOnly}
              onChange={(v) => set("weeklyDrafts", v)}
            />
            <label className="flex items-center gap-5 py-4">
              <span className="flex-1">
                <span className="block font-medium">Stores per client</span>
                <span className="text-sm text-ink-2">Use 0 for no limit</span>
              </span>
              <Input
                type="number"
                min={0}
                max={5000}
                value={draft.storeLimit}
                onChange={(e) => set("storeLimit", e.target.value)}
                className="w-24! text-right tabular"
              />
            </label>
            {data.ebaySetup && (
              <div className="flex flex-wrap items-center gap-4 py-4">
                <span className="min-w-0 flex-1 basis-52">
                  <span className="block font-medium">eBay app</span>
                  <span className="text-sm text-ink-2">
                    {data.ebay
                      ? data.financeConfigured
                        ? "Connected, with fee imports"
                        : "Connected. Add signing keys to import fees"
                      : "Not set up yet"}
                  </span>
                </span>
                <Button type="button" variant="outline" onClick={() => show({ kind: "ebay-setup" })}>
                  <Link2 /> {data.ebay ? "View setup" : "Set up eBay"}
                </Button>
              </div>
            )}
            {!data.demo && (
              <div className="flex flex-wrap items-center gap-4 pt-4">
                <span className="min-w-0 flex-1 basis-52">
                  <span className="block font-medium">Email sender</span>
                  <span className="text-sm text-ink-2">
                    {data.mailEnabled
                      ? "Connected. It sends invitations, password resets and report emails"
                      : data.mailSetup
                        ? "Not set up yet. Invitations, password resets and report emails need one"
                        : "Whoever runs the server can set one up"}
                  </span>
                </span>
                {data.mailSetup && (
                  <Button type="button" variant="outline" onClick={() => show({ kind: "mail-setup" })}>
                    <Mail /> {data.mailEnabled ? "Replace sender" : "Set up email"}
                  </Button>
                )}
              </div>
            )}
          </div>
          {!data.demo && <p className="mt-4 text-xs text-ink-3">Agency ID {a.id}</p>}
        </Panel>
      </div>

      <AnimatePresence>
        {changed && (
          <motion.div
            className="save-bar"
            initial={{ y: 90 }}
            animate={{ y: 0 }}
            exit={{ y: 110 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
          >
            <Glass className="flex items-center gap-2 p-2 pl-5" bezel={14} depth={34} frost={12}>
              <span className="mr-4 text-sm font-medium max-sm:sr-only">Unsaved changes</span>
              <Button type="button" variant="ghost" onClick={() => setDraft(saved)}>
                Undo
              </Button>
              <Button disabled={busy || !fine}>
                {busy && <LoaderCircle className="animate-spin" />}
                Save changes
              </Button>
            </Glass>
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  )
}

function Toggle({
  title,
  detail,
  checked,
  disabled,
  onChange,
}: {
  title: string
  detail: string
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className="flex items-center gap-5 py-4 first:pt-0">
      <span className="flex-1">
        <span className="block font-medium">{title}</span>
        <span className="text-sm text-ink-2">{detail}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={title} />
    </label>
  )
}

/** Small drawings of the three places a client meets the brand. They use the live colours around them. */
function Preview({ view, draft }: { view: View; draft: Draft }) {
  const name = draft.name.trim() || "Your agency"
  const logo = /^https:\/\/\S+$/.test(draft.logo) ? draft.logo : null
  return (
    <div className="stagelet" aria-hidden>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={view}
          className="h-full"
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          {view === "portal" ? (
            <div className="grid h-full content-start gap-4 p-5">
              <div
                className="flex h-11 items-center gap-2 rounded-full px-3 shadow-(--glass-shadow)"
                style={{ background: "var(--glass-solid)" }}
              >
                <Mark url={logo} name={name} size={22} />
                <b className="truncate text-sm font-semibold">{name}</b>
                <span className="ml-3 rounded-full bg-(--bead) px-3 py-1 text-xs font-medium shadow-(--bead-shadow)">
                  Home
                </span>
                <span className="px-2 text-xs text-ink-2">Orders</span>
                <span className="px-2 text-xs text-ink-2 max-sm:hidden">Reports</span>
              </div>
              <div className="px-1 pt-2">
                <p className="text-2xl font-semibold tracking-[-0.025em]">Your sales are up 12.4%</p>
                <p className="mt-1 text-sm text-ink-2">£13,410 from 512 orders, against £11,930 before.</p>
              </div>
              <div className="sheet p-4">
                <svg viewBox="0 0 320 96" className="block w-full">
                  <path
                    d="M0 78C30 70 44 50 74 54s46 22 76 8 40-40 72-36 44 20 98-16V96H0Z"
                    fill="var(--brand-mark)"
                    opacity=".16"
                  />
                  <path
                    d="M0 78C30 70 44 50 74 54s46 22 76 8 40-40 72-36 44 20 98-16"
                    fill="none"
                    stroke="var(--brand-mark)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-sm text-brand">See all orders</span>
                  <span className="rounded-full bg-fill px-3.5 py-1.5 text-xs font-medium text-on-fill">
                    Export
                  </span>
                </div>
              </div>
            </div>
          ) : view === "signin" ? (
            <div className="relative grid h-full place-items-center overflow-hidden p-6">
              <span
                className="absolute font-bold tracking-[-0.055em] whitespace-nowrap text-(--brand-mark) opacity-60"
                style={{ fontSize: `min(150px, ${64 / Math.max(5, name.length)}em)` }}
              >
                {name}
              </span>
              <div className="glass w-66 p-5" style={{ borderRadius: 26 }}>
                <p className="flex items-center gap-2 font-semibold">
                  <Mark url={logo} name={name} size={22} />
                  <span className="truncate">{name}</span>
                </p>
                <p className="mt-4 text-xl font-semibold">Sign in</p>
                <i className="mt-3 block h-8 rounded-[10px] bg-(--control) shadow-[0_0_0_1px_var(--line-2)]" />
                <i className="mt-2 block h-8 rounded-[10px] bg-(--control) shadow-[0_0_0_1px_var(--line-2)]" />
                <span className="mt-3.5 grid h-9 place-items-center rounded-full bg-fill text-sm font-medium text-on-fill">
                  Sign in
                </span>
              </div>
            </div>
          ) : (
            <div className="grid h-full content-center p-5 sm:p-8">
              <div className="rounded-[18px] bg-white p-6 text-[#1b1a22] shadow-[0_24px_50px_-30px_rgb(20_10_60/.5)]">
                <p className="border-b border-[#ecebf1] pb-3 text-sm">
                  <b className="font-semibold">Invitation to {name}</b>
                  <span className="mt-0.5 block text-xs text-[#6d6a78]">To owner@example.com</span>
                </p>
                <p className="mt-4 text-sm whitespace-pre-line">
                  {draft.inviteTemplate.trim() || stop(`You have been invited to ${name}`)}
                </p>
                <p className="mt-3 text-sm">Open your invitation within seven days.</p>
                <p className="mt-1 truncate text-sm text-[#2a56c6] underline">
                  https://portal.example.com/#invite=…
                </p>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
