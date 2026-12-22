import assert from "node:assert/strict"
import test from "node:test"
import {
  brandAdvice,
  brandTheme,
  clientColours,
  contrast,
  fromLch,
  mark,
  nextColour,
  readable,
  surfaces,
  toLch,
} from "./color"

const brands = [
  "#6455e9",
  "#136e85",
  "#ffffff",
  "#000000",
  "#ffe600",
  "#808080",
  "#0a0a0a",
  "#fafafa",
  "#ff0000",
  "#00ff88",
  "#1d1d4f",
]

test("OKLCH conversion round-trips sRGB colours", () => {
  for (const hex of [...brands, ...clientColours]) assert.equal(fromLch(toLch(hex)), hex)
})

test("every agency colour yields readable buttons and links in both themes", () => {
  for (const brand of brands)
    for (const dark of [false, true]) {
      const { fill, on, text } = brandTheme(brand, dark)
      assert.ok(contrast(fill, on) >= 4.5, `${brand} ${dark ? "dark" : "light"} button`)
      assert.ok(
        contrast(text, dark ? surfaces.dark : surfaces.light) >= 4.5,
        `${brand} ${dark ? "dark" : "light"} link`,
      )
    }
})

test("a readable colour is left exactly as chosen", () => {
  assert.equal(readable("#3a2fb0", "#ffffff"), "#3a2fb0")
  assert.equal(brandTheme("#6455e9", false).fill, "#6455e9")
})

test("chart marks stay inside the lightness band for each theme", () => {
  for (const hex of [...brands, ...clientColours]) {
    const light = toLch(mark(hex, false)).l
    const dark = toLch(mark(hex, true)).l
    assert.ok(light > 0.44 && light < 0.75, hex)
    assert.ok(dark > 0.61 && dark < 0.7, hex)
  }
})

test("new clients take the least-used colour", () => {
  assert.equal(nextColour([]), clientColours[0])
  assert.equal(nextColour(["#6455E9", "#0d9488", "#ed873a"]), clientColours[3])
  assert.equal(nextColour(clientColours), clientColours[0])
  assert.equal(nextColour([...clientColours, clientColours[0]]), clientColours[1])
  assert.equal(nextColour(["#123456"]), clientColours[0])
})

test("the brand editor explains every adaptation", () => {
  assert.match(brandAdvice("#ffffff"), /close to white/)
  assert.match(brandAdvice("#050505"), /very dark/)
  assert.match(brandAdvice("#ed873a"), /dark text/)
  assert.match(brandAdvice("#6455e9"), /reads clearly/)
  assert.match(brandAdvice("purple"), /six-digit/)
})
