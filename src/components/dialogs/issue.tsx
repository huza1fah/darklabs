"use client"
import { useState } from "react"
import type { HealthKind } from "@/ebay/health"
import { today } from "@/lib/models"
import { useApp } from "../app"
import { Field } from "../bits"
import { Segments } from "../glass/liquid"
import { Input, NativeSelect } from "../ui/input"
import { Actions, Box, Save } from "./frame"

const kinds: Record<HealthKind, { label: string; id: string }> = {
  return: { label: "Return", id: "Return ID" },
  dispute: { label: "Dispute", id: "Dispute ID" },
  feedback: { label: "Negative feedback", id: "Feedback ID" },
}

/** eBay doesn't send returns and disputes with the import, so the team notes them down here. */
export function RecordIssue({
  open,
  kind: first,
  done,
}: {
  open: boolean
  kind: HealthKind
  done: (kind: HealthKind) => void
}) {
  const { data, scope, mutate } = useApp()
  const stores = data.stores.filter(
    (s) => (!scope.clientId || s.client_id === scope.clientId) && (!scope.storeId || s.id === scope.storeId),
  )
  const [storeId, setStore] = useState(stores.length === 1 ? stores[0].id : "")
  const [kind, setKind] = useState(first)
  const [received, setReceived] = useState(today())
  return (
    <Box
      open={open}
      title="Record an issue"
      detail="So it isn’t forgotten. Nothing is sent to eBay or to the buyer."
    >
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const due = String(form.get("due") ?? "")
          const saved = await mutate(
            "account-health",
            {
              operation: "record",
              storeId,
              clientId: stores.find((s) => s.id === storeId)?.client_id,
              kind,
              reference: String(form.get("reference")).trim(),
              occurred: received,
              ...(due && { due }),
            },
            `${kinds[kind].label} recorded`,
          )
          if (saved) done(kind)
        }}
      >
        <Segments
          label="Type of issue"
          value={kind}
          onChange={setKind}
          className="flex! *:flex-1"
          options={(Object.keys(kinds) as HealthKind[]).map((k) => ({ value: k, label: kinds[k].label }))}
        />
        {stores.length > 1 && (
          <Field label="Store">
            <NativeSelect required value={storeId} onChange={(e) => setStore(e.target.value)}>
              <option value="">Choose a store</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field label={kinds[kind].id} hint="The number eBay gives it. Leave out names and contact details.">
          <Input name="reference" required maxLength={96} autoComplete="off" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Received">
            <Input
              type="date"
              required
              max={today()}
              value={received}
              onChange={(e) => setReceived(e.target.value)}
            />
          </Field>
          {kind !== "feedback" && (
            <Field label="Reply by" optional>
              <Input type="date" name="due" min={received} />
            </Field>
          )}
        </div>
        <Actions>
          <Save disabled={!storeId}>Record issue</Save>
        </Actions>
      </form>
    </Box>
  )
}
