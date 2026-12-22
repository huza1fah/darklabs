"use client"
import { Button } from "../ui/button"

/** One question before work in progress disappears. Escape on it goes back to the work. */
export function Unsaved({
  what,
  stay = "Keep writing",
  leave,
  onStay,
  onLeave,
}: {
  /** "This draft isn't saved." */
  what: string
  stay?: string
  /** "Discard draft" */
  leave: string
  onStay: () => void
  onLeave: () => void
}) {
  return (
    // It is a new element each time, so the safe choice takes the focus and scrolls into view.
    <div
      role="alert"
      className="flex animate-in flex-wrap items-center justify-end gap-2 duration-200 fade-in-0"
    >
      <p className="mr-auto font-medium max-sm:w-full">{what}</p>
      <Button type="button" variant="outline" className="max-sm:flex-1" autoFocus onClick={onStay}>
        {stay}
      </Button>
      <Button type="button" variant="destructive" className="max-sm:flex-1" onClick={onLeave}>
        {leave}
      </Button>
    </div>
  )
}
