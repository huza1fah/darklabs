import { cn } from "@/lib/utils"

const fills = {
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  brand: "bg-(--brand-mark)",
  tone: "bg-(--tone)",
}

/** A filled share. The track shows what is missing. */
export function Meter({
  value,
  tone = "brand",
  label,
  className,
}: {
  value: number
  tone?: keyof typeof fills
  label: string
  className?: string
}) {
  const share = Math.max(0, Math.min(1, value))
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)}
      className={cn("h-1.5 overflow-hidden rounded-full bg-well-2", className)}
    >
      <span
        className={cn("block h-full rounded-full transition-[width] duration-700 ease-glide", fills[tone])}
        style={{ width: share * 100 + "%" }}
      />
    </div>
  )
}
