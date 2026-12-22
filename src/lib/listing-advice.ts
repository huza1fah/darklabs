import { listingPoints, listingQuality, type ListingPoints, type ListingSource } from "./listing-copy"
import { status } from "./format"

/** Mid-sentence, "Item height" loses its capital and "MPN" keeps them all. */
const inside = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name)
const either = new Intl.ListFormat("en-GB", { type: "disjunction" })
const together = new Intl.ListFormat("en-GB")

/** What to say under each part of a listing's score. */
export function advice(source: ListingSource): Record<keyof ListingPoints, string> {
  const points = listingPoints(source)
  const { missing } = listingQuality(source)
  const length = source.title.trim().length
  return {
    title: !length
      ? "Needs a title"
      : length > 80
        ? "Over eBay’s 80 characters"
        : points.title < 30
          ? "Short, aim for 35 characters or more"
          : `${length} of 80 characters`,
    description: !points.description
      ? "None yet"
      : points.description < 30
        ? "Short, aim for 80 characters or more"
        : "Long enough",
    specifics:
      source.aspects === null
        ? "Not imported yet"
        : missing.length
          ? `No ${either.format(missing.slice(0, 3).map(inside))}`
          : "Filled in",
    condition: source.condition?.trim() ? status(source.condition.trim()) : "Not set",
  }
}

/** The most useful things to add, in a few words. Nothing when the listing has it all. */
export function needs(source: ListingSource) {
  const points = listingPoints(source)
  const long = source.title.trim().length > 80
  const both = points.title < 30 && !long && points.description === 15
  const list = [
    both && "a longer title and description",
    !both && points.title < 30 && (long ? "a shorter title" : "a longer title"),
    !both && points.description < 30 && (points.description ? "a longer description" : "a description"),
    points.specifics < 30 && source.aspects !== null && "more item specifics",
    points.condition < 10 && "a condition",
  ].filter((s) => typeof s === "string")
  return list.length ? "Needs " + (both ? list[0] : together.format(list.slice(0, 2))) : ""
}
