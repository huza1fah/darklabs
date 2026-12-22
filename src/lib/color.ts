/**
 * Colour maths for white-labelling. An agency picks one colour. Everything the interface needs from it is
 * derived here: button fill, the label on that fill, link text and the light in the room. Any choice stays
 * readable in both themes, including near-white and near-black.
 */
export type Lab = [l: number, a: number, b: number]
export type Lch = { l: number; c: number; h: number }

/**
 * Client colours in assignment order. Neighbours stay distinct for colour-blind readers in both themes,
 * because each one is a chart series as well as an avatar.
 */
export const clientColours = [
  "#6455e9",
  "#0d9488",
  "#ed873a",
  "#2f8fdb",
  "#4d9a35",
  "#d9478f",
  "#cf9a10",
  "#c23a3a",
]

/** The least-used colour, so two clients only share one once every colour is taken. */
export function nextColour(used: readonly string[]) {
  const taken = used.map((c) => c.toLowerCase())
  const uses = (c: string) => taken.filter((u) => u === c).length
  return clientColours.reduce((best, c) => (uses(c) < uses(best) ? c : best))
}

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

export const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value)

function channels(hex: string) {
  const n = parseInt((isHex(hex) ? hex : clientColours[0]).slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255))
}

export function toLab(hex: string): Lab {
  const [r, g, b] = channels(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function labToLinear([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

export function toLch(hex: string): Lch {
  const [l, a, b] = toLab(hex)
  return { l, c: Math.hypot(a, b), h: Math.atan2(b, a) }
}

export const lchToLab = ({ l, c, h }: Lch): Lab => [l, c * Math.cos(h), c * Math.sin(h)]

/** Chroma gives way before lightness or hue when a colour falls outside sRGB. */
export function fromLch({ l, c, h }: Lch) {
  let rgb = labToLinear(lchToLab({ l, c, h }))
  for (let i = 0; i < 40 && rgb.some((v) => v < -0.0005 || v > 1.0005); i++) {
    c *= 0.94
    rgb = labToLinear(lchToLab({ l, c, h }))
  }
  return (
    "#" +
    rgb
      .map((v) =>
        Math.round(clamp(toGamma(clamp(v, 0, 1)), 0, 1) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  )
}

export function contrast(a: string, b: string) {
  const [x, y] = [a, b].map((hex) => {
    const [r, g, bl] = channels(hex)
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  })
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** White where it reads at 4.5:1, otherwise ink. One of the two always passes. */
export function onColour(fill: string) {
  return contrast(fill, "#ffffff") >= 4.5 ? "#ffffff" : "#110f1b"
}

/** Moves lightness only, so the hue still reads as the agency's own. */
export function readable(hex: string, surface: string, target = 4.5) {
  const { l, c, h } = toLch(hex)
  const step = toLch(surface).l > 0.5 ? -0.01 : 0.01
  let colour = hex
  for (let next = clamp(l, 0.02, 0.98); contrast(colour, surface) < target && next > 0 && next < 1;) {
    next += step
    colour = fromLch({ l: next, c, h })
  }
  return colour
}

/** Where brand-coloured text lands: a pane with a client's light behind it, not plain white or black. */
export const surfaces = { light: "#e4e5fa", dark: "#443d55" }

/** A client or brand colour as a chart mark, held inside the lightness band that suits each theme. */
export function mark(hex: string, dark: boolean) {
  const { l, c, h } = toLch(hex)
  const next = dark ? clamp(l, 0.62, 0.695) : clamp(l, 0.45, 0.74)
  return next === l ? hex : fromLch({ l: next, c, h })
}

export function brandTheme(brand: string, dark: boolean) {
  const { l, c, h } = toLch(brand)
  // Buttons keep the exact brand colour unless it would vanish into the background.
  const level = dark ? Math.max(l, 0.52) : Math.min(l, 0.86)
  const fill = level === l ? brand : fromLch({ l: level, c, h })
  return {
    fill,
    on: onColour(fill),
    text: readable(brand, dark ? surfaces.dark : surfaces.light),
    mark: mark(brand, dark),
  }
}

/** Both themes at once, so changing theme never waits for script. */
export function brandVariables(brand: string) {
  const light = brandTheme(brand, false)
  const dark = brandTheme(brand, true)
  return {
    "--brand": brand,
    "--brand-fill-light": light.fill,
    "--brand-on-light": light.on,
    "--brand-text-light": light.text,
    "--brand-mark-light": light.mark,
    "--brand-fill-dark": dark.fill,
    "--brand-on-dark": dark.on,
    "--brand-text-dark": dark.text,
    "--brand-mark-dark": dark.mark,
  }
}

/** For the brand editor: says when the interface had to adapt the chosen colour. */
export function brandAdvice(brand: string) {
  if (!isHex(brand)) return "Enter a six-digit hex colour, such as #6455e9."
  const light = brandTheme(brand, false)
  const dark = brandTheme(brand, true)
  if (light.fill !== brand)
    return "This colour is close to white, so light mode uses a slightly deeper version."
  if (dark.fill !== brand) return "This colour is very dark, so dark mode uses a lighter version."
  if (light.on !== "#ffffff") return "White is hard to read on this colour, so buttons use dark text."
  return "White text reads clearly on this colour."
}
