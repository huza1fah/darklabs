import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

/** Capsules are for pressing. Content and fields keep rounded rectangles. */
const buttonVariants = cva(
  "pressable relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap select-none disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-fill text-on-fill shadow-[inset_0_1px_0_rgb(255_255_255/.28),0_6px_16px_-8px_var(--brand)] hover:bg-[color-mix(in_oklab,var(--fill)_90%,var(--ink))]",
        destructive: "bg-[#c5362d] text-white shadow-[inset_0_1px_0_rgb(255_255_255/.25)] hover:bg-[#b02c24]",
        outline:
          "bg-(--control) text-ink shadow-[0_0_0_1px_var(--line),inset_0_1px_0_var(--sheet-top)] hover:bg-(--control-hover)",
        secondary: "bg-well-2 text-ink hover:bg-line-2",
        ghost: "text-ink-2 hover:bg-well-2 hover:text-ink",
        link: "h-auto! rounded-md px-0! text-brand underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 text-sm has-[>svg:first-child]:pl-3 has-[>svg:last-child]:pr-3",
        sm: "h-8 px-3.5 text-sm has-[>svg:first-child]:pl-2.5 has-[>svg:last-child]:pr-2.5",
        xs: "h-7 px-3 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 px-5 text-base has-[>svg:first-child]:pl-4 has-[>svg:last-child]:pr-4",
        icon: "size-9",
        "icon-sm": "size-8",
        "icon-xs": "size-7 [&_svg:not([class*='size-'])]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"
  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
