/** The address bar, in one place. A static build of the interface can replace this module. */
export const address = {
  query: () => new URLSearchParams(window.location.search),
  hash: () => new URLSearchParams(window.location.hash.slice(1)),
  push: (search: string) => window.history.pushState(null, "", "/?" + search),
  replace: (path: string) => window.history.replaceState(null, "", path),
  /** Leaves the portal, for example to eBay's own sign-in page. */
  leave: (href: string) => window.location.assign(href),
  /** Starts again with a fresh session. No previous tenant's data stays in memory. */
  restart: (path = "/") => window.location.replace(path),
  onBack(handler: () => void) {
    window.addEventListener("popstate", handler)
    return () => window.removeEventListener("popstate", handler)
  },
}
