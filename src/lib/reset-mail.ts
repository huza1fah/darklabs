import { after } from "next/server"
import { mailTransport } from "./mail-transport"

export function recoveryLink(origin: string, token: string) {
  const link = new URL("/", origin)
  // The fragment is handled by the sign-in screen, so the token stays out of HTTP access logs.
  link.hash = new URLSearchParams({ reset: token }).toString()
  return link.toString()
}
export async function sendResetPassword({
  user,
  token,
}: {
  user: { email: string; name: string }
  url: string
  token: string
}) {
  const link = recoveryLink(process.env.BETTER_AUTH_URL!, token)
  // Mail server latency must not be observable in the response for an existing address.
  after(async () => {
    try {
      const transport = mailTransport()
      try {
        await transport.sendMail({
          from: process.env.SMTP_FROM,
          to: user.email,
          subject: "Reset your workspace password",
          text:
            "Use this private link within 15 minutes to choose a new password.\n\n" +
            link +
            "\n\nThis will sign you out on all devices. If you didn't request a reset, ignore this message.",
        })
      } finally {
        transport.close()
      }
    } catch {
      console.error(JSON.stringify({ event: "password_reset_email_failed" }))
    }
  })
}
