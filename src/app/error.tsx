"use client"
import { Button } from "@/components/ui/button"

export default function ErrorScreen({ reset }: { reset: () => void }) {
  return (
    <main className="doorway">
      <section className="glass glass-solid doorway-pane">
        <h1 className="text-2xl font-semibold tracking-[-0.024em]">This page stopped working</h1>
        <p className="mt-2 text-ink-2">
          Nothing was lost. Try again, and contact your agency if it keeps happening.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button size="lg" onClick={reset}>
            Try again
          </Button>
          <Button size="lg" variant="outline" asChild>
            <a href="/">Open the home page</a>
          </Button>
        </div>
      </section>
    </main>
  )
}
