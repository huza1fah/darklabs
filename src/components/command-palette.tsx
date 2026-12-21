"use client"

/*!
 * Adapted from Caliper UI's Command Palette by Ashish Sharma (@sarmaasis).
 * https://21st.dev/@sarmaasis/components/command-palette
 * https://caliperui.site/r/command-palette.json — ui/command-palette.tsx and .css
 * https://github.com/sarmaasis/caliperui
 *
 * MIT License
 * Copyright (c) 2026 Caliper UI
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import {
  ArrowDown,
  ChartNoAxesCombined,
  ListChecks,
  HeartPulse,
  Megaphone,
  Tags,
  Workflow,
  ArrowUp,
  CornerDownLeft,
  FileChartColumn,
  FileText,
  LayoutGrid,
  MessagesSquare,
  Package,
  Plus,
  Search,
  SearchX,
  Settings2,
  ShoppingBag,
  Sparkles,
  SquareCheckBig,
  Store,
  Users,
  UsersRound,
  X,
} from "lucide-react"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog"
import { Logo, date, useApp } from "./shared"
import { navigation } from "./workspace"

const pageIcons = {
  Overview: LayoutGrid,
  Clients: Users,
  Orders: ShoppingBag,
  Products: Package,
  Profit: ChartNoAxesCombined,
  "Action centre": ListChecks,
  Advertising: Megaphone,
  "Account health": HeartPulse,
  Listings: Tags,
  Automations: Workflow,
  Tasks: SquareCheckBig,
  Reports: FileChartColumn,
  Updates: MessagesSquare,
  Stores: Store,
  Team: UsersRound,
  Assistant: Sparkles,
  Settings: Settings2,
}

type CommandItem = {
  id: string
  label: string
  icon: ReactNode
  description?: string
  meta?: string
  onSelect: () => void
}

// Only index the records already authorised in this workspace response.
function useCommands(): [string, CommandItem[]][] {
  const { data, page, client, route, show } = useApp()
  const clients = new Map(data.clients.map((c) => [c.id, c.name]))
  const firstClient = data.role === "admin" && !clients.size && (data.canInvite || data.internalClients)
  return [
    [
      "Clients",
      firstClient
        ? [
            {
              id: "add-client",
              label: "Add client",
              icon: <Plus size={17} />,
              onSelect: () => show({ kind: "client" }),
            },
          ]
        : data.clients.map((c) => ({
            id: "client-" + c.id,
            label: c.name,
            icon: <Logo client={c} size={24} />,
            meta: client?.id === c.id ? "Current" : undefined,
            onSelect: () =>
              route(data.role === "viewer" ? "Reports" : "Overview", { clientId: c.id, storeId: "" }),
          })),
    ],
    [
      "Pages",
      navigation(data).map((p) => {
        const Icon = pageIcons[p]
        return {
          id: "page-" + p,
          label: p,
          icon: <Icon size={17} />,
          meta: page === p ? "Current" : undefined,
          onSelect: () => route(p, p === "Clients" ? { clientId: "", storeId: "" } : {}),
        }
      }),
    ],
    [
      "Tasks",
      data.tasks.map((task) => ({
        id: "task-" + task.id,
        label: task.title,
        icon: <SquareCheckBig size={17} />,
        description: clients.get(task.client_id),
        meta: task.status === "done" ? "Done" : task.due_date ? "Due " + date(task.due_date) : undefined,
        onSelect: () => show({ kind: "view-task", task }),
      })),
    ],
    [
      "Reports",
      data.reports.map((report) => ({
        id: "report-" + report.id,
        label: report.title,
        icon: <FileText size={17} />,
        description: [
          clients.get(report.client_id),
          date(report.period_start) + " – " + date(report.period_end, true),
        ]
          .filter(Boolean)
          .join(" · "),
        meta: report.published ? "Published" : "Draft",
        onSelect: () => show({ kind: "view-report", report }),
      })),
    ],
  ]
}

export function SearchDialog() {
  const { show } = useApp()
  const trigger = useRef<HTMLElement | null>(null)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) show(null)
      }}
    >
      <DialogContent
        className="dl-palette"
        showCloseButton={false}
        onOpenAutoFocus={() => {
          trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(event) => {
          if (trigger.current?.isConnected && !document.querySelector('[role="dialog"][data-state="open"]')) {
            event.preventDefault()
            trigger.current.focus({ preventScroll: true })
          }
        }}
      >
        <DialogTitle className="sr-only">Search workspace</DialogTitle>
        <DialogDescription className="sr-only">
          Use the arrow keys to navigate and Enter to open a result.
        </DialogDescription>
        <PaletteContent />
      </DialogContent>
    </Dialog>
  )
}

function PaletteContent() {
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const highlight = useRef<HTMLSpanElement>(null)
  const option = useRef<HTMLDivElement>(null)
  const keyboard = useRef(true)
  const [query, setQuery] = useState("")
  const [activeId, setActiveId] = useState("")
  const [scope, setScope] = useState("")
  const text = query.trim().toLowerCase()
  const groups = useCommands().filter(([, items]) => items.length)
  const currentScope = groups.some(([name]) => name === scope) ? scope : ""
  const visible = groups.flatMap(([name, items]) => {
    if (currentScope && name !== currentScope) return []
    const results = items.filter((item) =>
      [item.label, item.description, item.meta].join(" ").toLowerCase().includes(text),
    )
    return results.length ? [{ name, results }] : []
  })
  const matches = visible.flatMap((group) => group.results)
  const current = Math.max(
    0,
    matches.findIndex((item) => item.id === activeId),
  )
  const active = matches[current]
  const ids = new Map(matches.map((item, i) => [item.id, listId + "-" + i]))

  useLayoutEffect(() => {
    const row = option.current,
      marker = highlight.current,
      parent = list.current
    if (!row || !marker || !parent) return
    const position = () => {
      marker.style.height = row.offsetHeight + "px"
      marker.style.transform = `translateY(${row.offsetTop}px)`
    }
    position()
    if (keyboard.current) row.scrollIntoView({ block: "nearest", behavior: "instant" })
    const observer = new ResizeObserver(position)
    observer.observe(parent)
    observer.observe(row)
    return () => observer.disconnect()
  }, [active?.id, current, currentScope, text])

  function search(value: string, category = currentScope) {
    keyboard.current = true
    setActiveId("")
    setQuery(value)
    setScope(category)
    input.current?.focus({ preventScroll: true })
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !active || event.shiftKey || event.metaKey || event.ctrlKey) return
    const n = matches.length
    const next = { ArrowUp: (current + n - 1) % n, ArrowDown: (current + 1) % n, Home: 0, End: n - 1 }
    if (event.key === "Enter") {
      event.preventDefault()
      active.onSelect()
    } else if (Object.hasOwn(next, event.key)) {
      event.preventDefault()
      keyboard.current = true
      setActiveId(matches[next[event.key as keyof typeof next]].id)
    }
  }

  function mark(label: string) {
    const index = text ? label.toLowerCase().indexOf(text) : -1
    if (index < 0) return label
    return (
      <>
        {label.slice(0, index)}
        <mark>{label.slice(index, index + text.length)}</mark>
        {label.slice(index + text.length)}
      </>
    )
  }

  return (
    <>
      <div className="dl-query">
        <Search size={20} aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-label="Search workspace"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded="true"
          aria-activedescendant={active ? ids.get(active.id) : undefined}
          placeholder="Find clients, pages, tasks or reports"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => search(event.target.value)}
          onKeyDown={onKey}
        />
        {query && (
          <button aria-label="Clear search" onClick={() => search("")}>
            <X size={16} />
          </button>
        )}
        <DialogClose aria-label="Close search">
          <kbd>Esc</kbd>
          <X size={18} />
        </DialogClose>
      </div>
      <div role="group" aria-label="Filter results" className="dl-categories">
        {["", ...groups.map(([name]) => name)].map((name) => (
          <button key={name} aria-pressed={currentScope === name} onClick={() => search(query, name)}>
            {name || "All"}
          </button>
        ))}
      </div>
      <div className="dl-scroll">
        <div id={listId} role="listbox" aria-label="Workspace results" ref={list}>
          {active && <span key={currentScope + text} className="dl-glide" aria-hidden ref={highlight} />}
          {visible.map(({ name, results }) => (
            <div key={name} role="group" aria-label={name}>
              {!currentScope && <h3 aria-hidden>{name}</h3>}
              {results.map((item) => {
                const selected = item.id === active.id
                return (
                  <div
                    id={ids.get(item.id)}
                    key={item.id}
                    role="option"
                    aria-selected={selected}
                    ref={selected ? option : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onPointerMove={(event) => {
                      if (event.pointerType !== "mouse" || selected) return
                      keyboard.current = false
                      setActiveId(item.id)
                    }}
                    onClick={item.onSelect}
                  >
                    <span className="dl-result-icon" aria-hidden>
                      {item.icon}
                    </span>
                    <div className="dl-result-label">
                      {mark(item.label)}
                      {item.description && <small>{mark(item.description)}</small>}
                    </div>
                    {item.meta && <small>{item.meta}</small>}
                    <CornerDownLeft className="dl-enter" size={15} aria-hidden />
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        {!active && (
          <div className="dl-no-match">
            <SearchX size={24} aria-hidden />
            <strong>No results found</strong>
            <button onClick={() => search("", "")}>Clear search and filters</button>
          </div>
        )}
      </div>
      <div className="dl-help">
        <span role="status" aria-atomic="true">
          {matches.length} {matches.length === 1 ? "result" : "results"}
        </span>
        <span aria-hidden>
          <kbd>
            <ArrowUp size={12} />
          </kbd>
          <kbd>
            <ArrowDown size={12} />
          </kbd>{" "}
          Navigate
        </span>
        <span aria-hidden>
          <kbd>
            <CornerDownLeft size={12} />
          </kbd>{" "}
          Open
        </span>
      </div>
    </>
  )
}
