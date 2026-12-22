// Shared, deterministic rules for the preview, bulk edits and server validation.
// This measures imported content, never marketplace rank or category compliance.
import { status } from "./format"

export type ListingSource = {
  title: string
  description: string | null
  condition: string | null
  aspects: Record<string, string[]> | null
}
export type ListingCopy = { title: string; description: string }

/** The most each part of a listing can add to its score. */
export const listingParts = { title: 30, description: 30, specifics: 30, condition: 10 } as const
export type ListingPoints = Record<keyof typeof listingParts, number>

const filled = (source: ListingSource) =>
  new Set(
    Object.entries(source.aspects || {})
      .filter(([, values]) => values.some((value) => value.trim()))
      .map(([name]) => name.trim().toLowerCase()),
  )
const written = (source: ListingSource) => source.description?.replace(/<[^<>]*>/g, " ").trim().length ?? 0

export function listingPoints(source: ListingSource): ListingPoints {
  const title = source.title.trim().length
  const description = written(source)
  return {
    title: title > 80 || !title ? 0 : title < 35 ? 15 : 30,
    description: description >= 80 ? 30 : description ? 15 : 0,
    specifics: 10 * Math.min(3, filled(source).size),
    condition: source.condition?.trim() ? 10 : 0,
  }
}

export function listingQuality(source: ListingSource) {
  const attributes = Object.entries(source.aspects || {})
  const names = filled(source)
  const missing =
    source.aspects === null
      ? []
      : [
          ...(!names.has("brand") ? ["Brand"] : []),
          ...(!names.has("type") ? ["Type"] : []),
          ...(!names.has("colour") && !names.has("color") ? ["Colour"] : []),
          ...attributes
            .filter(
              ([name]) =>
                !names.has(name.trim().toLowerCase()) && !/^(brand|type|colou?r)$/i.test(name.trim()),
            )
            .map(([key]) => key),
        ]
  const title = source.title.trim().length
  const description = written(source)
  const score = Object.values(listingPoints(source)).reduce((sum, points) => sum + points, 0)
  const tips = [
    ...(!title || title > 80
      ? ["Use a title of 1–80 characters"]
      : title < 35
        ? ["Consider a more descriptive title"]
        : []),
    ...(!description
      ? ["Add a description"]
      : description < 80
        ? ["Expand the description with verified facts"]
        : []),
    ...(!source.condition?.trim() ? ["Check condition"] : []),
    ...(source.aspects === null
      ? ["Specifics unavailable"]
      : missing.length
        ? ["Check applicable specifics"]
        : []),
  ]
  return { score, missing, tips }
}

// Only standard product fields. Reject markup, contact details, links, tracking
// numbers and other long digit sequences rather than pass them on to a model.
const standard = [
  "brand",
  "type",
  "model",
  "colour",
  "color",
  "size",
  "material",
  "style",
  "pattern",
  "finish",
  "shape",
  "department",
]
const singleLine = (s: string) => s.replace(/\s+/gu, " ").trim()
export const publicPhrase = (s: string) =>
  Boolean(s) &&
  !/(?:[<>\p{Cc}@]|https?:|www\.|\b[\w-]+\.(?:com|net|org|co\.uk)\b|(?:\d[\s()+.-]*){7,})/iu.test(s)

export function listingFacts(source: ListingSource) {
  const name = singleLine(source.title)
  const facts = Object.entries(source.aspects || {})
    .map(([key, values]) => ({
      key: key.trim(),
      value: singleLine(values.join(", ")),
      rank: standard.indexOf(key.trim().toLowerCase()),
    }))
    .filter(({ rank, value }) => rank >= 0 && value.length <= 80 && publicPhrase(value))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 10)
  return { name, facts }
}

export function localSuggestion(source: ListingSource): ListingCopy {
  const { name, facts } = listingFacts(source)
  let title = name
  const details: string[] = []
  for (const { key, value } of facts) {
    const next = `${title} ${value}`.trim()
    if (next.length <= 80 && !title.toLowerCase().includes(value.toLowerCase())) title = next
    details.push(key + ": " + value)
  }
  const condition = source.condition && status(source.condition.trim())
  if (condition && publicPhrase(condition)) details.push("Condition: " + condition)
  const existing = source.description?.trim()
  const opening = existing && !/[<>]/.test(existing) ? existing : name
  const additions = details.filter((line) => !opening.toLowerCase().includes(line.toLowerCase())).join("\n")
  const description =
    additions && opening.length + additions.length + 2 <= 4000 ? opening + "\n\n" + additions : opening
  return { title, description }
}
