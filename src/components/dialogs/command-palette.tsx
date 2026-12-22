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
  ArrowUp,
  Calculator,
  CalendarDays,
  CornerDownLeft,
  Download,
  FileDown,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Flag,
  ListPlus,
  ListTodo,
  Plus,
  Search,
  SearchX,
  SunMoon,
  UserPlus,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react"
import type { AssistantTool } from "@/reporting/types"
import { date, dateRange, due } from "@/lib/format"
import { today } from "@/lib/models"
import { canAddClient, dated, navigation, useApp } from "../app"
import { Logo } from "../bits"
import { tools } from "../pages/assistant"
import { homeIcon, icons, pageName } from "../shell/icons"
import { useThemeSwitch } from "../shell/theme-button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import "./command-palette.css"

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
  const { data, page, client, route, show, read, ask, staff, scope } = useApp()
  const flip = useThemeSwitch()
  const clients = new Map(data.clients.map((c) => [c.id, c.name]))
  const pages = navigation(data)
  const admin = data.role === "admin"
  const hasStores = !!data.dashboard?.perStore.length
  const order = { in_progress: 0, todo: 1, done: 2 }
  const action = (allowed: boolean, label: string, Icon: LucideIcon, onSelect: () => void) =>
    allowed ? [{ id: "do-" + label, label, icon: <Icon size={18} />, onSelect }] : []
  return [
    [
      "Clients",
      staff || clients.size > 1
        ? data.clients.map((c) => ({
            id: "client-" + c.id,
            label: c.name,
            icon: <Logo client={c} size={26} />,
            meta: client?.id === c.id ? "Current" : undefined,
            onSelect: () =>
              route(data.role === "viewer" ? "Reports" : "Overview", { clientId: c.id, storeId: "" }),
          }))
        : [],
    ],
    [
      "Actions",
      [
        ...action(canAddClient(data), "Add client", Plus, () => show({ kind: "client" })),
        ...action(staff && !!clients.size, "New task", ListPlus, () => show({ kind: "task" })),
        ...action(staff && !!clients.size, "New report", FilePlus2, () => show({ kind: "report" })),
        ...action(hasStores, "Export figures", Download, () => show({ kind: "export" })),
        ...action(hasStores && dated(page, data), "Change dates", CalendarDays, () =>
          show({ kind: "dates" }),
        ),
        ...action(admin && data.canInvite, "Invite someone", UserPlus, () => show({ kind: "invite" })),
        ...action(staff && hasStores, "Import costs", FileSpreadsheet, () => show({ kind: "cost-import" })),
        ...action(hasStores, "Find a break-even price", Calculator, () => show({ kind: "break-even" })),
        ...action(admin && !!clients.size, "Report PDFs and delivery", FileDown, () =>
          show({ kind: "report-pdf" }),
        ),
        ...action(admin && hasStores, "New rule", Workflow, () => show({ kind: "rule", start: "stock" })),
        ...action(staff && hasStores, "Record a return, dispute or bad feedback", Flag, () =>
          show({ kind: "issue", type: "return", done: () => route("Account health") }),
        ),
        ...action(true, "Switch between light and dark", SunMoon, () => {
          show(null)
          flip()
        }),
      ],
    ],
    [
      "Pages",
      pages.map((p) => {
        const Icon = p === "Overview" && !staff ? homeIcon : icons[p]
        return {
          id: "page-" + p,
          label: pageName(p, staff),
          icon: <Icon size={18} />,
          meta: page === p ? "Current" : undefined,
          onSelect: () => route(p, p === "Clients" ? { clientId: "", storeId: "" } : {}),
        }
      }),
    ],
    [
      "Ask",
      pages.includes("Assistant") && clients.size
        ? (Object.keys(tools) as AssistantTool[])
            .filter((t) => hasStores || !tools[t].sales)
            .map((t) => {
              const Icon = tools[t].icon
              return {
                id: "ask-" + t,
                label: tools[t].ask,
                icon: <Icon size={18} />,
                description: `${client?.name || "All clients"}, ${dateRange(scope.start, scope.end)}`,
                onSelect: () => ask(t),
              }
            })
        : [],
    ],
    [
      "Tasks",
      [...data.tasks]
        .sort((a, b) => order[a.status] - order[b.status])
        .map((task) => ({
          id: "task-" + task.id,
          label: task.title,
          icon: <ListTodo size={18} />,
          description: clients.get(task.client_id),
          meta: task.status === "done" ? "Done" : task.due_date ? due(task.due_date, today()) : undefined,
          onSelect: () => show({ kind: "view-task", task }),
        })),
    ],
    [
      "Reports",
      data.reports.map((report) => ({
        id: "report-" + report.id,
        label: report.title,
        icon: <FileText size={18} />,
        description: [clients.get(report.client_id), dateRange(report.period_start, report.period_end, true)]
          .filter(Boolean)
          .join(", "),
        meta: report.published ? (staff ? "Published" : date(report.created_at)) : "Draft",
        onSelect: () => read(report.id),
      })),
    ],
  ]
}

export function SearchDialog({ open }: { open: boolean }) {
  const { show } = useApp()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && show(null)}>
      <DialogContent className="palette" showCloseButton={false} onDismiss={() => show(null)}>
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">
          Use the arrow keys to move and Enter to open a result.
        </DialogDescription>
        <PaletteContent />
      </DialogContent>
    </Dialog>
  )
}

function PaletteContent() {
  const { staff } = useApp()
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
    // Before anything is typed, long lists show their first few and make room for the rest.
    return results.length ? [{ name, results: text || currentScope ? results : results.slice(0, 5) }] : []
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
      <div className="palette-query">
        <Search size={20} aria-hidden />
        <input
          ref={input}
          role="combobox"
          aria-label="Search"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={!!active}
          aria-activedescendant={active ? ids.get(active.id) : undefined}
          placeholder={staff ? "Find a client, page, task or report" : "Find a page, task or report"}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => search(event.target.value)}
          onKeyDown={onKey}
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => search("")}>
            <X size={16} />
          </button>
        )}
        <DialogClose aria-label="Close search">
          <kbd aria-hidden>Esc</kbd>
          <X size={18} />
        </DialogClose>
      </div>
      {groups.length > 1 && (
        <div role="group" aria-label="Filter results" className="palette-groups">
          {["", ...groups.map(([name]) => name)].map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={currentScope === name}
              onClick={() => search(query, name)}
            >
              {name || "All"}
            </button>
          ))}
        </div>
      )}
      <div
        id={listId}
        role="listbox"
        aria-label="Results"
        className="palette-scroll scroll-quiet"
        hidden={!active}
      >
        <div role="presentation" className="relative" ref={list}>
          {active && <span key={currentScope + text} className="palette-glide" aria-hidden ref={highlight} />}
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
                    <span className="palette-icon" aria-hidden>
                      {item.icon}
                    </span>
                    <div className="palette-label">
                      {mark(item.label)}
                      {item.description && <small>{mark(item.description)}</small>}
                    </div>
                    {item.meta && <small>{item.meta}</small>}
                    <CornerDownLeft className="palette-enter" size={15} aria-hidden />
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
      {!active && (
        <div className="palette-none">
          <SearchX size={24} strokeWidth={1.4} aria-hidden />
          <p>Nothing matches “{query.trim()}”</p>
          <button type="button" onClick={() => search("", "")}>
            Clear search
          </button>
        </div>
      )}
      <div className="palette-help">
        <span role="status" aria-atomic="true">
          {matches.length} {matches.length === 1 ? "result" : "results"}
        </span>
        <span aria-hidden>
          <kbd>
            <ArrowUp size={12} />
          </kbd>
          <kbd>
            <ArrowDown size={12} />
          </kbd>
          Move
        </span>
        <span aria-hidden>
          <kbd>
            <CornerDownLeft size={12} />
          </kbd>
          Open
        </span>
      </div>
    </>
  )
}
