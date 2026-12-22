"use client"
import { useCallback, useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { ChevronLeft, ChevronRight, PackageCheck, SearchX, X } from "lucide-react"
import { api, query } from "@/lib/client"
import { date, gbp, num, time } from "@/lib/format"
import type { Order } from "@/lib/models"
import { cn } from "@/lib/utils"
import { useApp } from "../app"
import { Empty, Logo, Panel, Problem, Skeleton, useMedia } from "../bits"
import { Glass } from "../glass/lens"
import { Segments } from "../glass/liquid"
import { PageHead } from "../shell/page-head"
import { Button } from "../ui/button"
import { OrderDetail, OrderStatus, orderProfit } from "./order-detail"
import { ExportButton } from "./parts"
import { SearchField } from "./table"

type Result = { total: number; orders: Order[] }
const size = 20

export function Orders() {
  const { scope, show, attention, route, data, client, staff } = useApp()
  const [q, search] = useState("")
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Result>()
  const [waiting, setWaiting] = useState(true)
  const [error, setError] = useState("")
  const [selected, select] = useState<string | null>(null)
  const wide = useMedia("(min-width: 1180px)")
  const table = useRef<HTMLTableSectionElement>(null)
  const param = query({ ...scope, q: q.trim(), page, attention })
  const place = query({ ...scope, attention })

  useEffect(() => {
    setPage(1)
    select(null)
  }, [place])
  useEffect(() => {
    let alive = true
    setWaiting(true)
    const timer = setTimeout(
      () =>
        api<Result>("/api/platform/orders?" + param)
          .then((v) => {
            if (!alive) return
            setResult(v)
            setError("")
          })
          .catch((e) => alive && setError(e.message))
          .finally(() => alive && setWaiting(false)),
      q ? 220 : 0,
    )
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [param, data])

  const orders = result?.orders ?? []
  const open = wide ? orders.find((o) => o.id === selected) : undefined
  const choose = useCallback(
    (order: Order) =>
      wide ? select((s) => (s === order.id ? null : order.id)) : show({ kind: "order", order }),
    [wide, show],
  )
  // With an order open, the arrow keys walk through the list.
  useEffect(() => {
    if (!open) return
    const keys = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement).closest(
          'input, textarea, select, [role="dialog"], [role="menu"], [role="radiogroup"]',
        )
      )
        return
      if (e.key === "Escape") select(null)
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (!step) return
      e.preventDefault()
      const next = orders[orders.findIndex((o) => o.id === open.id) + step]
      if (!next) return
      select(next.id)
      table.current?.querySelector(`[data-id="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: "nearest" })
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [open, orders])

  // An open order takes 396px from the list. The list drops the same columns then as it would on a screen that
  // much narrower, all at once, so nothing jumps while the order slides in.
  const roomy = open ? "@max-[956px]/table:hidden" : "@max-[560px]/table:hidden"
  const folded = open ? "hidden @max-[956px]/table:flex" : "hidden @max-[560px]/table:flex"
  const level = open ? "@min-[956px]/table:flex-nowrap" : "@min-[600px]/table:flex-nowrap"

  const total = result?.total ?? 0
  const urgent = data.dashboard?.totals.attention ?? 0
  if (!data.dashboard?.perStore.length)
    return (
      <>
        <PageHead title="Orders" detail="Orders arrive here with the first import from eBay." />
        <Panel>
          <Empty icon={PackageCheck} title="No orders yet">
            {staff
              ? `They appear once ${client?.name ?? "a client"} has connected their eBay store.`
              : "Connect your eBay store to bring in the last 89 days."}
          </Empty>
        </Panel>
      </>
    )
  return (
    <>
      <PageHead
        title="Orders"
        detail={
          urgent ? (
            <>
              {num(urgent)} paid {urgent === 1 ? "order is" : "orders are"} waiting to be sent.
            </>
          ) : data.dashboard.totals.orders ? (
            "Every paid order in this period has been sent."
          ) : (
            "There are no orders in this period."
          )
        }
      >
        <ExportButton />
      </PageHead>
      <div className="orders @container/table" data-inspecting={!!open}>
        <section className="sheet min-w-0 overflow-hidden" aria-label="Orders">
          <div className={cn("flex flex-wrap items-center gap-3 p-4 pb-2 sm:px-5", level)}>
            <Segments
              label="Show"
              value={attention ? "attention" : "all"}
              onChange={(v) => route("Orders", {}, v === "attention")}
              options={[
                { value: "all", label: "All orders" },
                { value: "attention", label: "To dispatch", count: urgent },
              ]}
            />
            <SearchField
              value={q}
              onChange={(v) => {
                search(v)
                setPage(1)
              }}
              placeholder="Order number or product"
              className={cn("ml-auto w-full sm:w-68", open && "@max-[956px]/table:w-full")}
            />
          </div>
          {error && <Problem className="mx-5 my-3">{error}</Problem>}
          {!result ? (
            <div className="grid gap-3.5 p-5">
              {Array.from({ length: 9 }, (_, i) => (
                <Skeleton key={i} className="h-7" />
              ))}
            </div>
          ) : !total ? (
            <Empty icon={q ? SearchX : PackageCheck} title={q ? `Nothing matches “${q}”` : "No orders here"}>
              {q
                ? "Search looks at order numbers and product names within the selected dates."
                : attention
                  ? "Orders appear here when they’re paid but not yet marked as sent."
                  : "Choose a longer date range to see earlier orders."}
            </Empty>
          ) : (
            <div className={cn("table-pane transition-opacity duration-200", waiting && "opacity-45")}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    {!client && <th className={roomy}>Client</th>}
                    <th className={roomy}>Placed</th>
                    <th className="@max-[440px]/table:hidden">Status</th>
                    <th className="num">Total</th>
                    {!open && <th className="num extra">Net profit</th>}
                  </tr>
                </thead>
                <tbody ref={table}>
                  {orders.map((o) => {
                    const profit = orderProfit(o)
                    const owner = data.clients.find((c) => c.id === o.client_id)
                    const more = o.items.length - 1
                    return (
                      <tr
                        key={o.id}
                        data-id={o.id}
                        data-open
                        aria-selected={o.id === selected}
                        onClick={() => choose(o)}
                      >
                        <td>
                          <button
                            type="button"
                            className="block w-full max-w-86 rounded-md text-left"
                            onClick={(e) => {
                              e.stopPropagation()
                              choose(o)
                            }}
                          >
                            <span className="block truncate font-medium">
                              {o.items[0]?.title || "Order"}
                              {more > 0 && <span className="text-ink-3"> and {more} more</span>}
                            </span>
                            <span className={cn("block text-xs text-ink-3 tabular", roomy)}>
                              {o.order_ref}
                            </span>
                            <span className={cn("mt-0.5 items-center gap-1.5 text-xs text-ink-2", folded)}>
                              {!client && <Logo client={owner} size={15} />}
                              {date(o.ordered_at)}, {time(o.ordered_at)}
                              {o.needs_attention && (
                                <span className="font-medium text-warn @min-[440px]/table:hidden">
                                  to dispatch
                                </span>
                              )}
                            </span>
                          </button>
                        </td>
                        {!client && (
                          <td className={roomy}>
                            <span className="flex items-center gap-2 whitespace-nowrap text-ink-2">
                              <Logo client={owner} size={22} />
                              <span
                                className={
                                  open
                                    ? "sr-only"
                                    : "max-w-32 truncate @max-[760px]/table:sr-only @min-[960px]/table:max-w-44"
                                }
                              >
                                {owner?.name}
                              </span>
                            </span>
                          </td>
                        )}
                        <td className={cn("whitespace-nowrap text-ink-2", roomy)}>
                          {date(o.ordered_at)}, {time(o.ordered_at)}
                        </td>
                        <td className="@max-[440px]/table:hidden">
                          <OrderStatus order={o} />
                        </td>
                        <td className="num font-medium">
                          {gbp(o.total)}
                          {o.refund > 0 && (
                            <span className="block text-xs font-normal text-ink-3">
                              {gbp(o.refund)} refunded
                            </span>
                          )}
                        </td>
                        {!open && (
                          <td className="num extra">
                            {profit === null ? (
                              <span className="text-ink-3">Incomplete</span>
                            ) : (
                              <span className={profit < 0 ? "text-bad" : ""}>{gbp(profit)}</span>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {total > size && (
            <div className="flex items-center justify-between gap-3 border-t px-5 py-3 text-sm text-ink-2">
              <span className="tabular">
                {num((page - 1) * size + 1)} to {num(Math.min(page * size, total))} of {num(total)}
              </span>
              <span className="flex gap-1.5">
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label="Previous page"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft />
                </Button>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label="Next page"
                  disabled={page * size >= total}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight />
                </Button>
              </span>
            </div>
          )}
        </section>
        <AnimatePresence>
          {open && (
            <motion.aside
              key="inspector"
              className="inspector"
              aria-label={`Order ${open.order_ref}`}
              initial={{ x: 56, scale: 0.97 }}
              animate={{ x: 0, scale: 1 }}
              exit={{ x: 56, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 38 }}
            >
              <Glass className="flex max-h-[calc(100dvh-100px)] flex-col" bezel={20} depth={44} frost={18}>
                <header className="relative z-1 flex items-center gap-2 px-5 pt-4 pb-3">
                  <h2 className="min-w-0 flex-1 truncate text-lg font-semibold tabular">{open.order_ref}</h2>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Close order"
                    onClick={() => select(null)}
                  >
                    <X />
                  </Button>
                </header>
                <div className="scroll-quiet relative z-1 min-h-0 overflow-y-auto px-5 pb-5">
                  <motion.div
                    key={open.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.2 }}
                  >
                    <OrderDetail order={open} />
                  </motion.div>
                </div>
                <p className="relative z-1 border-t px-5 py-2.5 text-xs text-ink-3">
                  Use the up and down keys to move between orders
                </p>
              </Glass>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}
