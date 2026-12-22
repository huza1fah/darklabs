function offer(blob: Blob, name: string) {
  const link = document.createElement("a")
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

/** Saves text the page already holds. */
export function download(text: string, name: string) {
  offer(new Blob([text], { type: "text/plain;charset=utf-8" }), name)
}

/** The browser streams an export straight to disk, however long the order history is. */
export function downloadFrom(path: string, name: string) {
  const link = document.createElement("a")
  link.href = path
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
}

/** Saves a PDF the server makes on request. If it can't, the reason is thrown so the page can show it. */
export async function savePdf(path: string, name: string) {
  const response = await fetch(path, { cache: "no-store" }).catch(() => null)
  if (!response?.ok || !response.headers.get("content-type")?.startsWith("application/pdf")) {
    const answer = await response?.json().catch(() => null)
    throw new Error(answer?.error || "The PDF couldn’t be made. Try again in a moment.")
  }
  const given = response.headers.get("content-disposition")?.match(/filename="([a-z0-9-]+\.pdf)"/)?.[1]
  offer(await response.blob(), given ?? name)
}
