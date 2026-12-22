import { isDemo } from "@/db"
import { isManaged } from "@/ebay/managed"
import { mailReady } from "./mail-transport"

export function canManageEbay(userId: string, agencyId: string) {
  return (
    !isDemo() &&
    isManaged() &&
    process.env.DARKLABS_EBAY_ADMIN_ID === userId &&
    process.env.DARKLABS_EBAY_AGENCY_ID === agencyId
  )
}

// Only expose capabilities to the browser, never deployment secrets.
export function availability(env: NodeJS.ProcessEnv = process.env, demo = isDemo()) {
  const managed = !demo && !!env.DARKLABS_EBAY_DIR && !!env.DARKLABS_EBAY_KEY
  const portalOnly =
    !demo &&
    env.DARKLABS_PORTAL_ONLY === "1" &&
    !(managed && env.EBAY_ENV === "production" && env.EBAY_TOKEN_KEY)
  const smtp = env === process.env && !demo ? mailReady() : !!(env.SMTP_URL && env.SMTP_FROM)
  const manual =
    demo ||
    (!portalOnly &&
      !smtp &&
      !env.SMTP_URL &&
      !env.SMTP_FROM &&
      (env.NODE_ENV === "development" || env.NODE_ENV === "test" || env.DARKLABS_STAGE === "staging"))
  return {
    portalOnly,
    canInvite: manual || smtp,
    manual,
    internalClients: (managed || portalOnly) && !(manual || smtp),
  }
}
