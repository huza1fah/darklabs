import { isDemo } from "@/db"

// Only expose capabilities to the browser, never deployment secrets.
export function availability(env: NodeJS.ProcessEnv = process.env, demo = isDemo()) {
  const portalOnly = !demo && env.DARKLABS_PORTAL_ONLY === "1"
  const smtp = !!(env.SMTP_URL && env.SMTP_FROM)
  const manual =
    demo ||
    (!portalOnly &&
      !env.SMTP_URL &&
      !env.SMTP_FROM &&
      (env.NODE_ENV === "development" || env.NODE_ENV === "test" || env.DARKLABS_STAGE === "staging"))
  return { portalOnly, canInvite: manual || smtp, manual }
}
