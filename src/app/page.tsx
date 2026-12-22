import { cookies } from "next/headers"
import { WorkspaceApp } from "@/components/workspace"

export default async function Page() {
  // Only decides what to download first. Every request still checks the session itself.
  const returning = (await cookies()).getAll().some((cookie) => cookie.name.endsWith(".session_token"))
  return <WorkspaceApp returning={returning} />
}
