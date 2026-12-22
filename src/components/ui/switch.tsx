"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Switch as Primitive } from "radix-ui"

function Switch({ className, ...props }: React.ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      data-slot="switch"
      className={cn(
        "peer group inline-flex h-6 w-10.5 shrink-0 items-center rounded-full bg-line-2 p-0.5 transition-colors duration-200 data-[state=checked]:bg-fill disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <Primitive.Thumb className="block h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgb(10_8_30/.3),inset_0_-1px_1px_rgb(10_8_30/.06)] transition-[translate,width] duration-300 ease-glide group-active:w-6 data-[state=checked]:translate-x-4.5 group-active:data-[state=checked]:translate-x-3.5" />
    </Primitive.Root>
  )
}
export { Switch }
