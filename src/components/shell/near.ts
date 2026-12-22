import { useEffect, useRef } from "react"
import { sectionOf, useApp } from "../app"

/** True while the page on screen was reached from one that shares its heading. */
export function useNear(clientId?: string) {
  const { page } = useApp()
  const from = useRef({ page, clientId, near: false })
  const last = from.current
  const moved = last.page !== page || last.clientId !== clientId
  const near = moved ? sectionOf(last.page) === sectionOf(page) && last.clientId === clientId : last.near
  useEffect(() => {
    from.current = { page, clientId, near }
  }, [page, clientId, near])
  return near || undefined
}
