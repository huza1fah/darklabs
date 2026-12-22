import { test } from "node:test"
import assert from "node:assert/strict"
import { compare, hasMarkup, plainText } from "./compare"

const marked = (pieces: { text: string; changed: boolean }[]) =>
  pieces.map((p) => (p.changed ? `[${p.text}]` : p.text)).join("")

test("an edit points at the words that are new and the words that went", () => {
  const { before, after } = compare(
    "Sandstone fluted vase",
    "Sandstone Fluted Vase, Tall Ribbed Vase for Dried Flowers",
  )
  assert.equal(marked(before), "Sandstone fluted vase")
  assert.equal(marked(after), "Sandstone Fluted Vase, [Tall Ribbed Vase for Dried Flowers]")
  const swapped = compare("Washed linen cushion pair", "Stonewashed linen cushion pair")
  assert.equal(marked(swapped.before), "[Washed ]linen cushion pair")
  assert.equal(marked(swapped.after), "[Stonewashed ]linen cushion pair")
  assert.equal(swapped.fresh, 1 / 4)
  assert.equal(compare("One two", "Three four").fresh, 1)
  assert.equal(compare("One two", "").fresh, 0)
})

test("both sides always read exactly as they were written", () => {
  const texts = ["", "One", "Lead time:  two days.\n\nBoxed & ready — 40 cm", "ready boxed\nOne  two", "  "]
  for (const a of texts)
    for (const b of texts) {
      const { before, after } = compare(a, b)
      assert.equal(before.map((p) => p.text).join(""), a)
      assert.equal(after.map((p) => p.text).join(""), b)
      if (a === b) assert.ok(![...before, ...after].some((p) => p.changed))
    }
})

test("the longest descriptions compare in good time", () => {
  const long = Array.from({ length: 2000 }, (_, i) => (i % 7).toString()).join(" ")
  const started = performance.now()
  const { after } = compare(long, long.slice(0, 2000) + " new" + long.slice(2000))
  assert.equal(marked(after).match(/\[/g)?.length, 1)
  assert.ok(performance.now() - started < 1500)
})

test("a formatted description reads as plain text", () => {
  const html =
    "<style>p{color:red}</style><p>Solid&nbsp;oak &amp; brass.</p><ul><li>40&nbsp;cm</li><li>Boxed</li></ul><!-- note --><script>x()</script>"
  assert.ok(hasMarkup(html))
  assert.equal(plainText(html), "Solid oak & brass.\n- 40 cm\n- Boxed")
  assert.ok(!hasMarkup("Fits shelves < 30 cm"))
  assert.equal(plainText("Fits shelves < 30 cm "), "Fits shelves < 30 cm")
  assert.equal(plainText(null), "")
})
