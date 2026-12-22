import {
  CircleCheck,
  Clock,
  MessageSquareReply,
  PencilLine,
  Store,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react"
import type { ListingRow } from "@/lib/listing-review"
import { Chip } from "./bits"

type State = NonNullable<ListingRow["draft"]>["status"]
type Look = { staff: string; owner: string; tone: "good" | "warn" | "plain" | "brand"; icon: LucideIcon }

/** Where an edit has got to. The same step reads differently from each side of it. */
export const editStates: Record<State, Look> = {
  draft: { staff: "Draft", owner: "Draft", tone: "plain", icon: PencilLine },
  pending: { staff: "With the client", owner: "Waiting for you", tone: "brand", icon: Clock },
  rejected: { staff: "Changes wanted", owner: "Sent back", tone: "warn", icon: MessageSquareReply },
  approved: { staff: "Approved", owner: "Approved", tone: "good", icon: CircleCheck },
  published: { staff: "Published", owner: "Published", tone: "plain", icon: Store },
}

/** Nothing for a listing that nobody has edited. */
export function EditState({
  row: { draft, stale },
  staff,
  className,
}: {
  row: ListingRow
  staff: boolean
  className?: string
}) {
  if (!draft) return null
  if (stale)
    return (
      <Chip tone="warn" icon={TriangleAlert} className={className}>
        Out of date
      </Chip>
    )
  const look = editStates[draft.status]
  return (
    <Chip tone={look.tone} icon={look.icon} className={className}>
      {staff ? look.staff : look.owner}
    </Chip>
  )
}
