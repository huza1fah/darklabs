"use client"
import type { ReactNode } from "react"
import { useApp } from "../app"
import { Button } from "../ui/button"

/** The last row of a dialog: the way out on the left, the action on the right. */
export function Actions({ children, cancel = "Cancel" }: { children: ReactNode; cancel?: string }) {
  const { show } = useApp()
  return (
    <div className="mt-2 flex flex-wrap items-center justify-end gap-2 max-sm:*:flex-1">
      <Button type="button" variant="outline" onClick={() => show(null)}>
        {cancel}
      </Button>
      {children}
    </div>
  )
}
