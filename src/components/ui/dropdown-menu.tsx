"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { CheckIcon } from "lucide-react"
import { DropdownMenu as Primitive } from "radix-ui"
import { useLens } from "@/components/glass/lens"

const DropdownMenu = Primitive.Root
const DropdownMenuTrigger = Primitive.Trigger
const DropdownMenuGroup = Primitive.Group

function DropdownMenuContent({
  className,
  children,
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  const lens = useLens({ bezel: 7, depth: 24, frost: 20, soft: 3.5 })
  return (
    <Primitive.Portal>
      <Primitive.Content
        ref={lens.ref}
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        collisionPadding={10}
        style={lens.style}
        className={cn(
          "glass glass-solid popper z-50 min-w-48 origin-(--radix-dropdown-menu-content-transform-origin) text-ink",
          className,
        )}
        {...props}
      >
        {lens.filter}
        <div className="scroll-quiet relative z-1 max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto p-1.5">
          {children}
        </div>
      </Primitive.Content>
    </Primitive.Portal>
  )
}

function DropdownMenuItem({
  className,
  active,
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Item> & { active?: boolean }) {
  return (
    <Primitive.Item
      data-slot="dropdown-menu-item"
      aria-current={active || undefined}
      className={cn(
        "relative flex min-h-9 items-center gap-2.5 rounded-[11px] px-2.5 py-1.5 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-well-2 pointer-coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-ink-3",
        className,
      )}
      {...props}
    >
      {children}
      {active && <CheckIcon className="ml-auto text-brand" />}
    </Primitive.Item>
  )
}

function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof Primitive.Label>) {
  return (
    <Primitive.Label
      data-slot="dropdown-menu-label"
      className={cn("px-2.5 pt-2 pb-1.5 text-sm font-medium", className)}
      {...props}
    />
  )
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof Primitive.Separator>) {
  return (
    <Primitive.Separator
      data-slot="dropdown-menu-separator"
      className={cn("mx-2.5 my-1.5 h-px bg-line", className)}
      {...props}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
}
