export type Piece = { text: string; changed: boolean }

/** Capitals and punctuation are not worth pointing at. A new word is. */
const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || word.trim()
const words = (text: string) => text.match(/\S+\s*|\s+/g) ?? []

/** Marks what an edit took out of one text and what it put into the other, word by word. */
export function compare(before: string, after: string) {
  const a = words(before),
    b = words(after)
  const x = a.map(bare),
    y = b.map(bare)
  // Longest common run of words, from the end, so the walk below reads forwards.
  const wide = y.length + 1
  const best = new Uint16Array((x.length + 1) * wide)
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--)
      best[i * wide + j] =
        x[i] === y[j]
          ? best[(i + 1) * wide + j + 1] + 1
          : Math.max(best[(i + 1) * wide + j], best[i * wide + j + 1])
  const kept = { a: new Set<number>(), b: new Set<number>() }
  for (let i = 0, j = 0; i < x.length && j < y.length;) {
    if (x[i] === y[j]) {
      kept.a.add(i++)
      kept.b.add(j++)
    } else if (best[(i + 1) * wide + j] >= best[i * wide + j + 1]) i++
    else j++
  }
  return {
    before: join(a, kept.a),
    after: join(b, kept.b),
    /** The share of the new text that wasn't there before. */
    fresh: b.length ? 1 - kept.b.size / b.length : 0,
  }
}

function join(parts: string[], same: Set<number>) {
  const pieces: Piece[] = []
  parts.forEach((text, i) => {
    const changed = !same.has(i) && !!text.trim()
    const last = pieces.at(-1)
    if (last?.changed === changed) last.text += text
    else pieces.push({ text, changed })
  })
  return pieces
}

export const hasMarkup = (text: string | null) => /<[a-z!/][^<>]*>/i.test(text ?? "")

/** What a buyer reads in a formatted description. Only for reading and as a start for a plain one. */
export function plainText(text: string | null) {
  if (!text) return ""
  if (!hasMarkup(text)) return text.trim()
  return text
    .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^<>]*>/gi, "\n")
    .replace(/<li\b[^<>]*>/gi, "- ")
    .replace(/<[^<>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&(?:#0*39|apos);/gi, "'")
    .replace(/&(?:pound|#0*163);/gi, "£")
    .replace(/&amp;/gi, "&")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
