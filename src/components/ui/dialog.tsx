"use client"

import * as React from "react"
import { useDragControls, motion, useReducedMotion } from "motion/react"
import { cn } from "@/lib/utils"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { useLens } from "@/components/glass/lens"

const Dialog = DialogPrimitive.Root
const DialogTrigger = DialogPrimitive.Trigger
const DialogClose = DialogPrimitive.Close

/**
 * The last thing focused on the page itself. Dialogs here open from menus and search as well as from buttons,
 * so whatever opened one may be gone by the time it closes.
 */
let place: HTMLElement | null = null
if (typeof document !== "undefined")
  document.addEventListener("focusin", ({ target }) => {
    if (!(target instanceof HTMLElement)) return
    // A menu opened with the mouse takes the focus before its button has had it, so the menu names its button.
    const menu = target.closest('[role="menu"]')
    const from = menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : target
    if (from && !from.closest('[role="dialog"], [role="menu"]')) place = from
  })

/**
 * A pane of thick glass. On a phone it becomes a sheet that rises from the bottom edge and can be flicked away
 * with the handle.
 */
function DialogContent({
  className,
  children,
  showCloseButton = true,
  onDismiss,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  onDismiss?: () => void
}) {
  const lens = useLens({ bezel: 11, depth: 40, frost: 26, soft: 4 })
  const drag = useDragControls()
  const still = useReducedMotion()
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 bg-(--scrim) data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-300"
      />
      <DialogPrimitive.Content
        asChild
        data-slot="dialog-content"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          // Search can hand over to another dialog, which has already taken the focus.
          if (document.querySelector('[role="dialog"][data-state="open"]')) return
          const back = place?.isConnected ? place : document.getElementById("main")
          back?.focus({ preventScroll: true })
        }}
        {...props}
      >
        <motion.div
          ref={lens.ref}
          style={lens.style as React.ComponentProps<typeof motion.div>["style"]}
          drag={still ? false : "y"}
          dragListener={false}
          dragControls={drag}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.04, bottom: 0.9 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 110 || info.velocity.y > 520) onDismiss?.()
          }}
          className={cn("glass glass-solid dialog", className)}
        >
          {lens.filter}
          <div className="dialog-grip" onPointerDown={(e) => drag.start(e)} aria-hidden />
          <div className="dialog-scroll scroll-quiet">{children}</div>
          {showCloseButton && (
            <DialogPrimitive.Close className="pressable absolute top-4 right-4 z-3 grid size-8 place-items-center rounded-full bg-well-2 text-ink-2 hover:text-ink max-sm:top-5">
              <XIcon size={16} />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </motion.div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("pr-10 text-xl font-semibold tracking-[-0.02em]", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("mt-1.5 max-w-[58ch] text-base text-ink-2", className)}
      {...props}
    />
  )
}

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger }
