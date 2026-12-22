"use client"
import { PanelLeft, Search } from "lucide-react"
import { useApp } from "../app"
import { Mark } from "../bits"
import { Glass } from "../glass/lens"
import { Button } from "../ui/button"
import { AccountMenu } from "./account-menu"
import { Notices } from "./notices"
import { ClientPicker, DateScope, StorePicker, useChoosesClient } from "./scope"
import { ThemeButton } from "./theme-button"

export function Toolbar({ toggle, loading, rail }: { toggle: () => void; loading: boolean; rail: boolean }) {
  const { data, show, route } = useApp()
  const chooses = useChoosesClient()
  return (
    <Glass className="toolbar" role="banner" bezel={13} depth={30} frost={12}>
      <span className="glint" data-on={loading} />
      <Button
        variant="ghost"
        size="icon"
        className="max-lg:hidden"
        aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
        aria-pressed={rail}
        onClick={toggle}
      >
        <PanelLeft className="size-4.5!" />
      </Button>
      {!chooses && (
        // On wide screens the sidebar already carries the agency's name.
        <button type="button" className="portal-brand lg:hidden" onClick={() => route("Overview")}>
          <Mark url={data.agency.logo_url} name={data.agency.name} size={24} />
          <span className="truncate">{data.agency.name}</span>
        </button>
      )}
      <ClientPicker />
      <StorePicker />
      <span className="date-wide">
        <DateScope />
      </span>
      <span className="flex-1" />
      <SearchButton onClick={() => show({ kind: "search" })} />
      <ThemeButton />
      <Notices />
      <AccountMenu />
    </Glass>
  )
}

/** The toolbar only ever renders in the browser, so it can name the key this keyboard has. */
function SearchButton({ onClick }: { onClick: () => void }) {
  const apple = /mac|iphone|ipad/i.test(navigator.platform)
  return (
    <Button
      variant="ghost"
      className="search-button"
      aria-label="Search"
      aria-keyshortcuts="Control+k Meta+k"
      onClick={onClick}
    >
      <Search className="size-4.5!" />
      <span>Search</span>
      <kbd aria-hidden>{apple ? "⌘K" : "Ctrl K"}</kbd>
    </Button>
  )
}
