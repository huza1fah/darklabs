"use client"
import { useCallback, useEffect, useState } from "react"
import { api } from "@/lib/client"

type State<T> = { result?: T; of?: string; error: string; waiting: boolean }

/**
 * Keeps one server answer on screen. While the next one loads the last stays put, so a filter never blanks the
 * page. `after` reads again whenever it changes, and `delay` waits for typing to pause.
 */
export function useRead<T>(path: string, { after, delay = 0 }: { after?: unknown; delay?: number } = {}) {
  const [state, setState] = useState<State<T>>({ error: "", waiting: true })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, waiting: true }))
    const timer = setTimeout(() => {
      api<T>(path)
        .then((result) => alive && setState({ result, of: path, error: "", waiting: false }))
        .catch((e) => alive && setState((s) => ({ ...s, error: e.message, waiting: false })))
    }, delay)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // Typing sets the delay for the request it causes, never for one of its own.
  }, [path, after, turn])
  const { of, ...rest } = state
  return {
    ...rest,
    /** The answer on screen was given to an earlier question, such as another page or date range. */
    old: of !== undefined && of !== path,
    again: useCallback(() => setTurn((n) => n + 1), []),
  }
}
