import { test } from "node:test"
import assert from "node:assert/strict"
import { advice, needs } from "./listing-advice"
import { listingParts, listingPoints, listingQuality, type ListingSource } from "./listing-copy"

const bare: ListingSource = { title: "Travel mug", description: null, condition: null, aspects: null }
const full: ListingSource = {
  title: "Acme travel mug with a printed blue pattern",
  description: "d".repeat(80),
  condition: "NEW_OTHER",
  aspects: { Brand: ["Acme"], Type: ["Mug"], Colour: ["Blue"] },
}

test("the parts of a score always add up to it", () => {
  const titles = ["", "Mug", "m".repeat(35), "m".repeat(80), "m".repeat(81)]
  const descriptions = [null, "", "<p> </p>", "Short", "d".repeat(80)]
  const aspects = [null, {}, { Brand: [" "] }, { Brand: ["A"], Type: ["B"] }, full.aspects!]
  for (const title of titles)
    for (const description of descriptions)
      for (const a of aspects)
        for (const condition of [null, "", "NEW"]) {
          const source = { title, description, aspects: a, condition }
          const points = listingPoints(source)
          const sum = Object.values(points).reduce((n, p) => n + p, 0)
          assert.equal(sum, listingQuality(source).score)
          for (const part of Object.keys(points) as (keyof typeof points)[])
            assert.ok(points[part] >= 0 && points[part] <= listingParts[part])
        }
  assert.equal(
    Object.values(listingParts).reduce((n, p) => n + p, 0),
    100,
  )
})

test("advice names what is missing and never calls missing imports empty", () => {
  assert.deepEqual(advice(bare), {
    title: "Short, aim for 35 characters or more",
    description: "None yet",
    specifics: "Not imported yet",
    condition: "Not set",
  })
  assert.equal(needs(bare), "Needs a longer title and a description")
  assert.equal(needs({ ...bare, title: full.title, description: full.description }), "Needs a condition")
  assert.equal(advice({ ...full, aspects: { Brand: ["Acme"], MPN: [] } }).specifics, "No type, colour or MPN")
  assert.equal(needs({ ...full, aspects: { Brand: ["Acme"] } }), "Needs more item specifics")
  assert.equal(needs({ ...full, title: "m".repeat(81) }), "Needs a shorter title")
  assert.equal(needs({ ...bare, description: "Blue mug" }), "Needs a longer title and description")
  assert.equal(needs(full), "")
  assert.equal(advice(full).condition, "New other")
})
