import { labToLinear, lchToLab, toLch, type Lab } from "@/lib/color"

/**
 * The light behind the glass. Each beam belongs to a client, or to the agency itself. Beams move on springs
 * when the view changes and then come to rest, so an idle page costs nothing to draw.
 */
export type Beam = {
  id: string
  colour: string
  /** Position as a fraction of the viewport. */
  x: number
  y: number
  /** Radius as a fraction of the viewport height. */
  size: number
  power: number
}
export type Scene = { beams: Beam[]; base: string; dark: boolean }

const WIDTH = 144
const HEIGHT = 88
const KEYS = 7 // x, y, size, power, L, a, b
type Live = { value: Float64Array; speed: Float64Array; goal: Float64Array; lit: number }

// Linear light to an sRGB byte. A table keeps the per-pixel cost to a lookup.
const bytes = new Uint8ClampedArray(4097)
for (let i = 0; i <= 4096; i++) {
  const v = i / 4096
  bytes[i] = Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255)
}
const byte = (v: number) => bytes[v <= 0 ? 0 : v >= 1 ? 4096 : (v * 4096) | 0]

/** How close a hue is to orange and yellow, from 0 to 1. */
const warmth = (h: number) => Math.exp(-(((h - 1.05) / 0.6) ** 2))

function light(colour: string, dark: boolean): Lab {
  const { c, h } = toLch(colour)
  if (!dark) return lchToLab({ l: 0.85, c: Math.min(c * 0.66, 0.112), h })
  // Dim orange reads as brown rather than as light, so in the dark it burns hotter and leans towards ember.
  const warm = warmth(h)
  return lchToLab({ l: 0.385 + warm * 0.05, c: Math.min(c * 0.95, 0.128 + warm * 0.02), h: h - warm * 0.3 })
}

function ground(brand: string, dark: boolean): Lab {
  const { c, h } = toLch(brand)
  return lchToLab(
    dark ? { l: 0.155, c: Math.min(c * 0.2, 0.026), h } : { l: 0.965, c: Math.min(c * 0.05, 0.008), h },
  )
}

export class RoomEngine {
  private context: CanvasRenderingContext2D
  private image: ImageData
  private beams = new Map<string, Live>()
  private base = { value: new Float64Array(3), speed: new Float64Array(3), goal: new Float64Array(3) }
  private breath = { value: 0, goal: 0 }
  private focus: string | null = null
  private frame = 0
  private last = 0
  private phase = 0
  private aspect = 1.6
  private started = false
  private stopped = false
  still = false
  /** Called with the average colour of the right-hand edge, for the strip a scrollbar leaves uncovered. */
  onEdge?: (colour: string) => void
  private painted = 0

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = WIDTH
    canvas.height = HEIGHT
    this.context = canvas.getContext("2d", { alpha: false })!
    this.image = this.context.createImageData(WIDTH, HEIGHT)
    this.image.data.fill(255)
  }

  resize(width: number, height: number) {
    // On a tall screen a round light would wash the full width, so it narrows with the room.
    this.aspect = Math.max(1, width / Math.max(1, height))
    if (this.started) this.draw()
  }

  set({ beams, base, dark }: Scene) {
    this.base.goal.set(ground(base, dark))
    const seen = new Set<string>()
    for (const beam of beams) {
      seen.add(beam.id)
      const goal = [beam.x, beam.y, beam.size, beam.power, ...light(beam.colour, dark)]
      let live = this.beams.get(beam.id)
      if (!live) {
        // New light opens from the middle of the room rather than appearing in place.
        const from = this.started
          ? [
              0.5 + (beam.x - 0.5) * 0.35,
              0.45 + (beam.y - 0.45) * 0.35,
              beam.size * 0.35,
              0,
              ...goal.slice(4),
            ]
          : [...goal.slice(0, 3), 0, ...goal.slice(4)]
        live = {
          value: Float64Array.from(from),
          speed: new Float64Array(KEYS),
          goal: new Float64Array(KEYS),
          lit: 1,
        }
        this.beams.set(beam.id, live)
      }
      live.goal.set(goal)
    }
    for (const [id, live] of this.beams) if (!seen.has(id)) live.goal[3] = 0
    if (!this.started) {
      this.started = true
      this.base.value.set(this.base.goal)
      this.draw()
    }
    if (this.still) this.settle()
    else this.wake()
  }

  /** Brings one client's light forward, for example while its card is under the pointer. */
  emphasise(id: string | null) {
    if (this.focus === id) return
    this.focus = id
    if (!this.still) this.wake()
  }

  /** A slow breath while figures are loading. */
  busy(on: boolean) {
    this.breath.goal = on && !this.still ? 1 : 0
    if (on && !this.still) this.wake()
  }

  private settle() {
    for (const [id, live] of this.beams) {
      live.value.set(live.goal)
      live.speed.fill(0)
      if (!live.goal[3]) this.beams.delete(id)
    }
    this.base.value.set(this.base.goal)
    this.draw()
  }

  private wake() {
    if (this.frame || this.stopped) return
    this.last = 0
    this.frame = requestAnimationFrame(this.tick)
  }

  private tick = (now: number) => {
    const step = this.last ? Math.min(0.034, (now - this.last) / 1000) : 0.016
    this.last = now
    let energy = 0
    const spring = (value: Float64Array, speed: Float64Array, goal: Float64Array, i: number, k: number) => {
      const pull = (goal[i] - value[i]) * k - speed[i] * 2 * Math.sqrt(k)
      speed[i] += pull * step
      value[i] += speed[i] * step
      energy = Math.max(energy, Math.abs(goal[i] - value[i]), Math.abs(speed[i]) * 0.2)
    }
    for (const [id, live] of this.beams) {
      for (let i = 0; i < KEYS; i++) spring(live.value, live.speed, live.goal, i, i === 3 ? 34 : 22)
      const lit = !this.focus ? 1 : this.focus === id ? 1.4 : 0.62
      live.lit += (lit - live.lit) * Math.min(1, step * 6)
      energy = Math.max(energy, Math.abs(lit - live.lit))
      if (!live.goal[3] && live.value[3] < 0.003) this.beams.delete(id)
    }
    for (let i = 0; i < 3; i++) spring(this.base.value, this.base.speed, this.base.goal, i, 40)
    this.breath.value += (this.breath.goal - this.breath.value) * Math.min(1, step * 4)
    // The edge of each light ripples only while something is moving.
    this.phase += step * Math.min(1, energy * 5 + this.breath.value * 0.6)
    this.draw()
    if (energy > 0.0015 || this.breath.goal || this.breath.value > 0.01)
      this.frame = requestAnimationFrame(this.tick)
    else {
      this.frame = 0
      this.draw()
    }
  }

  private draw() {
    // Until the first scene arrives there is nothing to show but the page's own background.
    if (!this.started) return
    const { data } = this.image
    const [l0, a0, b0] = this.base.value
    const breath = 1 + Math.sin(this.phase * 2.6) * 0.16 * this.breath.value
    const beams = [...this.beams.values()].map(({ value, lit }) => ({
      x: value[0],
      y: value[1],
      reach: 1 / Math.max(0.05, value[2]) ** 2,
      power: Math.min(0.95, value[3] * lit * breath),
      l: value[4],
      a: value[5],
      b: value[6],
    }))
    for (let j = 0, k = 0; j < HEIGHT; j++) {
      const v = (j + 0.5) / HEIGHT
      const sway = Math.sin(v * 5.2 + this.phase) * 0.028
      for (let i = 0; i < WIDTH; i++, k += 4) {
        const u = (i + 0.5) / WIDTH
        const lift = Math.sin(u * 4.6 - this.phase * 0.8) * 0.04
        let l = l0,
          a = a0,
          b = b0
        for (const beam of beams) {
          const dx = (u + sway - beam.x) * this.aspect
          const dy = v + lift - beam.y
          const near = 1 - (dx * dx + dy * dy) * beam.reach
          if (near <= 0) continue
          const w = near * near * near * beam.power
          l += (beam.l - l) * w
          a += (beam.a - a) * w
          b += (beam.b - b) * w
        }
        const rgb = labToLinear([l, a, b])
        data[k] = byte(rgb[0])
        data[k + 1] = byte(rgb[1])
        data[k + 2] = byte(rgb[2])
      }
    }
    this.context.putImageData(this.image, 0, 0)
    if (!this.onEdge || (this.frame && this.painted++ % 6)) return
    const edge = [0, 0, 0]
    for (let j = 1; j <= HEIGHT; j++)
      for (let i = 0; i < 3; i++) edge[i] += data[(j * WIDTH - 1) * 4 + i] / HEIGHT
    this.onEdge(`rgb(${edge.map(Math.round).join(" ")})`)
  }

  /** For good. A later call from a component that still holds this engine must not start it again. */
  stop() {
    this.stopped = true
    cancelAnimationFrame(this.frame)
    this.frame = 0
  }
}
