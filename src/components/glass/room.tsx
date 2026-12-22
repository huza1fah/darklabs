"use client"
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useTheme } from "next-themes"
import { useReducedMotion } from "motion/react"
import { RoomEngine, type Beam } from "./room-engine"

type View = { beams: Beam[]; base: string }
type Room = {
  /** Level 1 belongs to a page that wants its own light. Without it the shell's light at level 0 shows. */
  show: (level: 0 | 1, view: View | null) => void
  emphasise: (id: string | null) => void
  busy: (on: boolean) => void
}
const RoomContext = createContext<Room | null>(null)
export const useRoom = () => useContext(RoomContext)!

/** Fine grain hides the 8-bit steps that wide, dark gradients would otherwise show. */
function grain() {
  const size = 160
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = size
  const context = canvas.getContext("2d")!
  const image = context.createImageData(size, size)
  for (let i = 0; i < image.data.length; i += 4) {
    const v = Math.random() * 255
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v
    image.data[i + 3] = 255
  }
  context.putImageData(image, 0, 0)
  return `url(${canvas.toDataURL()})`
}

export function RoomProvider({ children }: { children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<RoomEngine>(null)
  const texture = useRef<HTMLDivElement>(null)
  const loading = useRef(false)
  const [views, setViews] = useState<(View | null)[]>([null, null])
  const scene = views[1] ?? views[0]
  const { resolvedTheme } = useTheme()
  const still = !!useReducedMotion()

  useEffect(() => {
    const node = canvas.current!
    const room = (engine.current = new RoomEngine(node))
    texture.current!.style.backgroundImage = grain()
    room.busy(loading.current)
    const root = document.documentElement
    room.onEdge = (colour) => {
      root.style.setProperty("--edge", colour)
    }
    const resize = () => room.resize(window.innerWidth, window.innerHeight)
    resize()
    window.addEventListener("resize", resize)
    return () => {
      room.stop()
      engine.current = null
      root.style.removeProperty("--edge")
      window.removeEventListener("resize", resize)
    }
  }, [])
  useEffect(() => {
    if (!engine.current || !scene) return
    engine.current.still = still
    engine.current.set({ ...scene, dark: resolvedTheme === "dark" })
  }, [scene, resolvedTheme, still])

  const room = useMemo<Room>(
    () => ({
      show: (level, view) =>
        setViews((current) =>
          JSON.stringify(current[level]) === JSON.stringify(view) ? current : current.with(level, view),
        ),
      emphasise: (id) => engine.current?.emphasise(id),
      busy: (on) => {
        loading.current = on
        engine.current?.busy(on)
      },
    }),
    [],
  )
  return (
    <RoomContext.Provider value={room}>
      <div className="room" aria-hidden>
        <canvas ref={canvas} />
        <div className="room-grain" ref={texture} />
      </div>
      {children}
    </RoomContext.Provider>
  )
}

/** Declares the light for a screen. */
export function useScene(beams: Beam[], base: string, level: 0 | 1 = 0) {
  const { show } = useRoom()
  // Beams are plain values, so their contents decide when the light moves.
  const contents = JSON.stringify(beams)
  useEffect(() => show(level, { beams: JSON.parse(contents), base }), [contents, base, level, show])
  useEffect(() => {
    if (level) return () => show(level, null)
  }, [level, show])
}

/** One client, or the agency on its own: a single light fills the room. */
export function soloScene(id: string, colour: string): Beam[] {
  return [
    { id, colour, x: 0.8, y: 0.02, size: 1.25, power: 0.72 },
    { id: id + "-low", colour, x: 0.12, y: 1.02, size: 0.95, power: 0.46 },
  ]
}

const places = [
  [0.86, 0.02],
  [0.34, -0.04],
  [0.06, 0.86],
  [0.98, 0.78],
  [0.58, 1.04],
  [0.62, 0.3],
  [0.02, 0.34],
  [0.36, 0.7],
] as const

/** One light per client, sized by its share of sales. */
export function sharedScene(clients: { id: string; colour: string; share: number }[]): Beam[] {
  return clients.slice(0, places.length).map(({ id, colour, share }, i) => ({
    id,
    colour,
    x: places[i][0],
    y: places[i][1],
    size: 0.62 + Math.sqrt(share) * 0.72,
    power: 0.38 + Math.sqrt(share) * 0.42,
  }))
}
