import * as React from "react"
import { cn } from "@/lib/utils"

/** Shared by inputs, text areas and native selects. 16px on touch screens stops iOS zooming in on focus. */
export const fieldStyle =
  "w-full min-w-0 rounded-[12px] bg-(--control) text-ink shadow-[0_0_0_1px_var(--line-2),inset_0_1px_2px_rgb(20_16_50/.04)] outline-none transition-[box-shadow,background-color] placeholder:text-ink-3 hover:shadow-[0_0_0_1px_var(--ink-3)] focus-visible:shadow-[0_0_0_2px_var(--brand-text),0_0_0_6px_color-mix(in_oklab,var(--brand)_18%,transparent)] disabled:cursor-default disabled:opacity-60 aria-invalid:shadow-[0_0_0_2px_var(--bad)] pointer-coarse:text-[16px]"

function Input({ className, type, onInput, ...props }: React.ComponentProps<"input">) {
  const [typed, setTyped] = React.useState<string>()
  // A date nobody has chosen shows an example, which in Safari is today. It mustn't look like a real one.
  const blank = type === "date" && !(props.value ?? typed ?? props.defaultValue)
  return (
    <input
      type={type}
      data-slot="input"
      data-blank={blank || undefined}
      className={cn(
        fieldStyle,
        "h-10 px-3 text-base read-only:text-ink-2 data-blank:[-webkit-text-fill-color:var(--ink-3)]",
        className,
      )}
      onInput={(event) => {
        if (type === "date") setTyped(event.currentTarget.value)
        onInput?.(event)
      }}
      {...props}
    />
  )
}

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        fieldStyle,
        "field-sizing-content min-h-20 px-3 py-2.5 text-base leading-relaxed",
        className,
      )}
      {...props}
    />
  )
}

/** The device's own picker is the quickest to use on a phone. */
function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <span className="relative block">
      <select className={cn(fieldStyle, "h-10 appearance-none pr-9 pl-3 text-base", className)} {...props}>
        {children}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-ink-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m4.5 6 3.5-3 3.5 3M4.5 10 8 13l3.5-3" />
      </svg>
    </span>
  )
}

export { Input, Textarea, NativeSelect }
