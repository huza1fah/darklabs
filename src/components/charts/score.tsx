import { advice } from "@/lib/listing-advice"
import { listingParts, listingPoints, type ListingPoints, type ListingSource } from "@/lib/listing-copy"
import { cn } from "@/lib/utils"
import { Figure } from "../bits"
import { Meter } from "./meter"

type Part = keyof ListingPoints
const parts = Object.keys(listingParts) as Part[]
const names: Record<Part, string> = {
  title: "Title",
  description: "Description",
  specifics: "Item specifics",
  condition: "Condition",
}

/** A listing's score on one line. Each part is as wide as the points it can earn, so a gap is what's missing. */
export function ScoreBar({ source, className }: { source: ListingSource; className?: string }) {
  const points = listingPoints(source)
  return (
    <span aria-hidden className={cn("flex h-1.5 gap-0.5", className)}>
      {parts.map((part) => (
        <span
          key={part}
          className="block overflow-hidden rounded-[2px] bg-well-2 first:rounded-l-full last:rounded-r-full"
          style={{ flex: listingParts[part] }}
        >
          <span
            className="block h-full bg-(--brand-mark) transition-[width] duration-500 ease-glide"
            style={{ width: (100 * points[part]) / listingParts[part] + "%" }}
          />
        </span>
      ))}
    </span>
  )
}

/** The same parts with room to say what each one needs. It moves while somebody types. */
export function Score({
  now,
  next,
  note,
}: {
  now: ListingSource
  /** The listing as an edit would leave it. */
  next?: ListingSource
  note?: string
}) {
  const source = next ?? now
  const total = (s: ListingSource) => Object.values(listingPoints(s)).reduce((sum, n) => sum + n, 0)
  const before = total(now),
    after = total(source)
  const points = listingPoints(source)
  const words = advice(source)
  return (
    <section aria-label="Content score" className="@container rounded-[18px] bg-well p-4 sm:px-5">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="mr-auto text-sm font-semibold">Content score</h3>
        <span className="text-xl font-semibold">
          <Figure value={after} kind="count" />
        </span>
        <span className="text-sm text-ink-2">
          of 100{after !== before && `, ${after > before ? "up" : "down"} from ${before}`}
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3.5 @min-[560px]:grid-cols-4">
        {parts.map((part) => (
          <div key={part} className="min-w-0">
            <dt className="text-sm font-medium">{names[part]}</dt>
            <dd>
              <Meter
                className="my-1.5"
                value={points[part] / listingParts[part]}
                label={`${names[part]}, ${points[part]} of ${listingParts[part]} points`}
              />
              <span className="block text-xs text-ink-2">{words[part]}</span>
            </dd>
          </div>
        ))}
      </dl>
      {note && <p className="mt-3.5 text-xs text-ink-3">{note}</p>}
    </section>
  )
}
