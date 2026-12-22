"use client"
import { Context, type AppState, type Modal } from "./app"
import { Dialogs } from "./dialogs"
import { PageView } from "./pages"
import { Onboarding } from "./pages/onboarding"
import { OperatorShell } from "./shell/operator"
import { PortalShell } from "./shell/portal"

export function SignedIn({
  state,
  loading,
  setup,
  leave,
  modal,
}: {
  state: AppState
  loading: boolean
  /** The guided setup, while a client still has steps to finish. */
  setup?: { started: () => void; finish: () => void }
  /** Ends a preview of the client's portal. */
  leave?: () => void
  modal?: { value: Modal; open: boolean; key: number }
}) {
  const content = setup ? <Onboarding {...setup} /> : <PageView />
  return (
    <Context.Provider value={state}>
      <div className="scroll-edge" aria-hidden />
      {state.staff ? (
        <OperatorShell loading={loading}>{content}</OperatorShell>
      ) : (
        <PortalShell loading={loading} bare={!!setup} leave={leave}>
          {content}
        </PortalShell>
      )}
      {modal && <Dialogs key={modal.key} modal={modal.value} open={modal.open} />}
    </Context.Provider>
  )
}
