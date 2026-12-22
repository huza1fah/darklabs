"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Tooltip as Primitive } from "radix-ui"

const TooltipProvider = Primitive.Provider
const Tooltip = Primitive.Root
const TooltipTrigger = Primitive.Trigger

function TooltipContent({
  className,
  sideOffset = 8,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cn(
          "glass glass-solid popper pointer-events-none z-60 w-fit max-w-64 origin-(--radix-tooltip-content-transform-origin) px-2.5 py-1.5 text-xs text-ink [--glass-radius:11px]",
          className,
        )}
        {...props}
      >
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  )
}
export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider }
