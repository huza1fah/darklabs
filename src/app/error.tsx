"use client"
import { Button } from "@/components/ui/button"

export default function ErrorScreen({ reset }: { reset: () => void }) {
  return (
    <main className="centered">
      <section className="panel login">
        <h1>Unable to display the workspace</h1>
        <p className="muted">Try again. If the problem continues, contact your agency.</p>
        <Button onClick={reset}>Try again</Button>
        <a className="link" href="/">
          Open workspace home
        </a>
      </section>
    </main>
  )
}
