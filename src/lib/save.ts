/** Saves text the page already holds. */
export function download(text: string, name: string) {
  const link = document.createElement("a")
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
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
