"use client"
import { query } from "@/lib/client"
import { useApp } from "../app"
import { Assistant } from "./assistant"
import { Clients } from "./clients"
import { Home } from "./home"
import { Orders } from "./orders"
import { Overview } from "./overview"
import { Products } from "./products"
import { Reports } from "./reports"
import { Settings } from "./settings"
import { Stores } from "./stores"
import { Tasks } from "./tasks"
import { Team } from "./team"
import { Updates } from "./updates"

export function PageView() {
  const { page, staff, scope } = useApp()
  switch (page) {
    case "Overview":
      return staff ? <Overview /> : <Home />
    case "Clients":
      return <Clients />
    case "Orders":
      return <Orders />
    case "Products":
      return <Products />
    case "Tasks":
      return <Tasks />
    case "Reports":
      return <Reports />
    case "Updates":
      return <Updates />
    case "Stores":
      return <Stores />
    case "Team":
      return <Team />
    case "Assistant":
      // Answers belong to the agency they were asked in.
      return <Assistant key={query({ agency: scope.agencyId })} />
    case "Settings":
      return <Settings />
  }
}
