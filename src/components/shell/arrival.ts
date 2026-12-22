"use client"
import { useEffect, useRef } from "react"

/**
 * A button that leads to another page can disappear with the page it was on. The focus then goes to the new page,
 * so somebody using a keyboard or a screen reader carries on from there instead of from the top.
 */
export function useArrival(page: string) {
  const ref = useRef<HTMLElement>(null)
  const last = useRef(page)
  useEffect(() => {
    if (last.current === page) return
    last.current = page
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true })
  }, [page])
  return ref
}
