"use client"
import type { FormEvent, ReactNode } from "react"
import { LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { useApp } from "../app"
import { Problem } from "../bits"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"

export function Box({
  open,
  title,
  detail,
  children,
  className,
}: {
  open: boolean
  title: ReactNode
  detail?: ReactNode
  children: ReactNode
  className?: string
}) {
  const { show } = useApp()
  const close = () => show(null)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className={className} onDismiss={close} aria-describedby={detail ? undefined : ""}>
        <DialogTitle>{title}</DialogTitle>
        {detail && <DialogDescription>{detail}</DialogDescription>}
        <div className="mt-5">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

/** The message pushes the buttons down. In a tall dialog that is out of sight, so they follow it back in. */
const follow = (node: HTMLElement | null) => node?.nextElementSibling?.scrollIntoView({ block: "nearest" })

/** Says beside the button why a change didn't go through, and stays until the next try. */
export function Refusal() {
  const { refusal } = useApp()
  return refusal ? (
    <div ref={follow}>
      <Problem>{refusal}</Problem>
    </div>
  ) : null
}

/** The dialog's own submit button. It waits while a change is being saved. */
export function Save({
  children,
  destructive,
  disabled = false,
  onClick,
}: {
  children: ReactNode
  destructive?: boolean
  disabled?: boolean
  onClick?: () => void
}) {
  const { busy } = useApp()
  return (
    <Button
      type={onClick ? "button" : "submit"}
      variant={destructive ? "destructive" : "default"}
      disabled={busy || disabled}
      onClick={onClick}
    >
      {busy && <LoaderCircle className="animate-spin" />}
      {children}
    </Button>
  )
}

export function useSubmit() {
  const { mutate } = useApp()
  return (action: string, message?: string, extra: Record<string, unknown> = {}) =>
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault()
      void mutate(action, { ...Object.fromEntries(new FormData(e.currentTarget)), ...extra }, message)
    }
}

export function copy(text: string, done: string) {
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(done))
    .catch(() => toast.error("Your browser blocked copying. Select the text instead."))
}

/** The last row of a dialog: the way out on the left, the action on the right. */
export function Actions({
  children,
  cancel = "Cancel",
  onCancel,
}: {
  children: ReactNode
  cancel?: string
  onCancel?: () => void
}) {
  const { show } = useApp()
  return (
    <>
      <Refusal />
      <div className="mt-2 flex scroll-mb-6 flex-wrap items-center justify-end gap-2 max-sm:*:flex-1">
        <Button type="button" variant="outline" onClick={onCancel ?? (() => show(null))}>
          {cancel}
        </Button>
        {children}
      </div>
    </>
  )
}
