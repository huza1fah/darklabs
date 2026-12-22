"use client"
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type PointerEvent,
} from "react"
import { cn } from "@/lib/utils"

/**
 * Liquid glass. The rim of a floating control bends what passes behind it, using a displacement map built for
 * the element's exact size and corner radius. Only Chromium applies SVG filters to a backdrop. Other browsers
 * keep the blurred material defined in glass.css, which is the default for everyone.
 */
type Shape = { width: number; height: number; radius: number }
type Lens = {
  /** Width of the curved rim in pixels. */
  bezel?: number
  /** How far the rim bends light, in pixels. */
  depth?: number
  /** Blur behind the flat centre. */
  frost?: number
  /** Blur within the rim. Higher values keep shapes and lose text. */
  soft?: number
}

const SCALE = 1
function displacement({ width, height, radius }: Shape, bezel: number) {
  const w = Math.round(width * SCALE),
    h = Math.round(height * SCALE)
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext("2d")!
  const image = context.createImageData(w, h)
  const { data } = image
  const r = Math.min(radius, width / 2, height / 2)
  for (let j = 0, k = 0; j < h; j++)
    for (let i = 0; i < w; i++, k += 4) {
      const px = (i + 0.5) / SCALE,
        py = (j + 0.5) / SCALE
      const qx = Math.abs(px - width / 2) - (width / 2 - r)
      const qy = Math.abs(py - height / 2) - (height / 2 - r)
      let nx = 0,
        ny = 0,
        inside: number
      if (qx > 0 && qy > 0) {
        const length = Math.hypot(qx, qy) || 1
        inside = r - length
        nx = qx / length
        ny = qy / length
      } else if (qx > qy) {
        inside = r - qx
        nx = 1
      } else {
        inside = r - qy
        ny = 1
      }
      if (px > width / 2) nx = -nx
      if (py > height / 2) ny = -ny
      const t = Math.min(1, Math.max(0, inside / bezel))
      // Slope of a convex squircle: steep at the edge and flat before the centre.
      const u = 1 - t
      const slope = t >= 1 ? 0 : Math.min(1, u ** 3 / Math.max(1e-4, 1 - u ** 4) ** 0.75)
      data[k] = 128 + nx * slope * 127
      data[k + 1] = 128 + ny * slope * 127
      data[k + 2] = 255 * Math.min(1, u * 1.7)
      data[k + 3] = 255
    }
  context.putImageData(image, 0, 0)
  return canvas.toDataURL()
}

const channel = {
  r: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
  g: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
  b: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
}

function LensFilter({ id, shape, bezel, depth, frost, soft }: { id: string; shape: Shape } & Required<Lens>) {
  const { width, height } = shape
  const map = useMemo(() => displacement(shape, bezel), [shape, bezel])
  return (
    <svg aria-hidden width="0" height="0" className="lens-filter">
      <filter
        id={id}
        x="0"
        y="0"
        width={width}
        height={height}
        filterUnits="userSpaceOnUse"
        primitiveUnits="userSpaceOnUse"
        colorInterpolationFilters="sRGB"
      >
        <feImage
          href={map}
          x="0"
          y="0"
          width={width}
          height={height}
          preserveAspectRatio="none"
          result="map"
        />
        <feGaussianBlur in="SourceGraphic" stdDeviation={soft} result="soft" />
        {(["r", "g", "b"] as const).map((c, i) => (
          <feDisplacementMap
            key={c}
            in="soft"
            in2="map"
            scale={depth * (1.04 - i * 0.04)}
            xChannelSelector="R"
            yChannelSelector="G"
            result={c + "-bent"}
          />
        ))}
        <feColorMatrix in="r-bent" values={channel.r} result="red" />
        <feColorMatrix in="g-bent" values={channel.g} result="green" />
        <feColorMatrix in="b-bent" values={channel.b} result="blue" />
        <feBlend in="red" in2="green" mode="screen" result="yellow" />
        <feBlend in="yellow" in2="blue" mode="screen" result="bent" />
        <feGaussianBlur in="SourceGraphic" stdDeviation={frost} result="frost" />
        <feColorMatrix in="map" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0" result="edge" />
        <feComposite in="bent" in2="edge" operator="in" result="rim" />
        <feMerge result="glass">
          <feMergeNode in="frost" />
          <feMergeNode in="rim" />
        </feMerge>
        <feColorMatrix in="glass" type="saturate" values="1.35" />
      </filter>
    </svg>
  )
}

type Brand = { brand: string }
const listeners = new Set<() => void>()
let capable: boolean | undefined
/** Refraction is an enhancement. It switches off for good on a device that cannot scroll smoothly with it. */
function supported() {
  if (capable !== undefined) return capable
  const brands = (navigator as Navigator & { userAgentData?: { brands: Brand[] } }).userAgentData?.brands
  return (capable =
    !!brands?.some((b) => b.brand === "Chromium") &&
    !matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more)").matches)
}
function subscribe(update: () => void) {
  listeners.add(update)
  return () => listeners.delete(update)
}

/** Watches the first long scroll. If most frames take twice as long as they should, drop the refraction. */
export function useLensBudget() {
  useEffect(() => {
    if (!supported()) return
    let last = 0,
      frame = 0,
      idle = 0
    const times: number[] = []
    const measure = (now: number) => {
      if (last) times.push(now - last)
      last = now
      if (times.length >= 45) {
        const sorted = [...times].sort((a, b) => a - b)
        if (sorted[22] > 30) {
          capable = false
          listeners.forEach((l) => l())
        }
        return stop()
      }
      frame = performance.now() < idle ? requestAnimationFrame(measure) : 0
      if (!frame) last = 0
    }
    const scroll = () => {
      idle = performance.now() + 140
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const stop = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", scroll)
    }
    window.addEventListener("scroll", scroll, { passive: true })
    return stop
  }, [])
}

export function useLens({ bezel = 14, depth = 34, frost = 10, soft = 2.4 }: Lens = {}, enabled = true) {
  const id = "lens-" + useId().replace(/[^a-zA-Z0-9]/g, "")
  const active = useSyncExternalStore(subscribe, supported, () => false) && enabled
  const [node, ref] = useState<HTMLElement | null>(null)
  const [shape, setShape] = useState<Shape>()
  useEffect(() => {
    if (!node || !active) return
    let timer = 0
    const measure = () => {
      const width = node.offsetWidth,
        height = node.offsetHeight
      const radius = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0
      if (width < 8 || height < 8) return
      setShape((s) =>
        s && s.width === width && s.height === height && s.radius === radius ? s : { width, height, radius },
      )
    }
    measure()
    // The map is rebuilt once a resize settles. Until then the filter keeps its previous shape.
    const observer = new ResizeObserver(() => {
      clearTimeout(timer)
      timer = window.setTimeout(measure, 90)
    })
    observer.observe(node)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [node, active])
  const on = active && !!shape
  return {
    ref,
    filter: on ? (
      <LensFilter id={id} shape={shape} bezel={bezel} depth={depth} frost={frost} soft={soft} />
    ) : null,
    style: on ? { backdropFilter: `url(#${id})`, WebkitBackdropFilter: `url(#${id})` } : undefined,
  }
}

/** Moves the highlight on the rim towards the pointer. */
export function sheen(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse") return
  const box = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty("--sheen-x", event.clientX - box.left + "px")
  event.currentTarget.style.setProperty("--sheen-y", event.clientY - box.top + "px")
}

export function Glass({
  className,
  children,
  bezel,
  depth,
  frost,
  soft,
  lens = true,
  ref,
  style,
  onPointerMove,
  ...props
}: ComponentProps<"div"> & Lens & { lens?: boolean }) {
  const glass = useLens({ bezel, depth, frost, soft }, lens)
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      glass.ref(node)
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [glass.ref, ref],
  )
  return (
    <div
      ref={attach}
      className={cn("glass", className)}
      style={{ ...style, ...glass.style }}
      onPointerMove={(e) => {
        sheen(e)
        onPointerMove?.(e)
      }}
      {...props}
    >
      {glass.filter}
      {children}
    </div>
  )
}
