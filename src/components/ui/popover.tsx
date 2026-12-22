"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Popover as Primitive } from "radix-ui"
import { useLens } from "@/components/glass/lens"

const Popover = Primitive.Root
const PopoverTrigger = Primitive.Trigger
const PopoverAnchor = Primitive.Anchor
const PopoverClose = Primitive.Close

/** A pane that scrolls must take keyboard focus itself, because its contents may have nothing to focus. */
function useScrollPane() {
  const [scrolls, setScrolls] = React.useState(false)
  const ref = React.useCallback((pane: HTMLDivElement | null) => {
    if (!pane) return
    const observer = new ResizeObserver(() => setScrolls(pane.scrollHeight > pane.clientHeight + 1))
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])
  return { ref, tabIndex: scrolls ? 0 : undefined }
}

function PopoverContent({
  className,
  children,
  align = "center",
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  const lens = useLens({ bezel: 9, depth: 28, frost: 22, soft: 3.5 })
  const pane = useScrollPane()
  return (
    <Primitive.Portal>
      <Primitive.Content
        ref={lens.ref}
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={10}
        style={lens.style}
        className={cn(
          "glass glass-solid popper z-50 w-80 max-w-[calc(100vw-20px)] origin-(--radix-popover-content-transform-origin) text-ink outline-hidden",
          className,
        )}
        {...props}
      >
        {lens.filter}
        <div
          {...pane}
          className="scroll-quiet relative z-1 max-h-[min(560px,var(--radix-popover-content-available-height))] overflow-y-auto p-4"
        >
          {children}
        </div>
      </Primitive.Content>
    </Primitive.Portal>
  )
}

export { Popover, PopoverAnchor, PopoverClose, PopoverContent, PopoverTrigger }
