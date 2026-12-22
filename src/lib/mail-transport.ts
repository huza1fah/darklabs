import nodemailer from "nodemailer"
import { savedSender, type Sender } from "./sender-storage"
import { providers } from "./mail-providers"
export { canSetSender } from "./sender-storage"

export function smtpOptions(value: string) {
  const url = new URL(value)
  if (
    !["smtp:", "smtps:"].includes(url.protocol) ||
    !url.hostname ||
    url.search ||
    url.hash ||
    (url.pathname && url.pathname !== "/") ||
    !!url.username !== !!url.password
  ) {
    throw new Error("Use an SMTP URL with a host, optional port and URL-encoded credentials.")
  }
  const secure = url.protocol === "smtps:"
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: Number(url.port || (secure ? 465 : 587)),
    secure,
    requireTLS: true,
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" as const },
    auth: url.username
      ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) }
      : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
    dnsTimeout: 5000,
    disableFileAccess: true,
    disableUrlAccess: true,
  }
}
export function mailFrom() {
  if (process.env.SMTP_URL || process.env.SMTP_FROM) return process.env.SMTP_FROM || ""
  return savedSender()?.from || ""
}
export function mailReady() {
  if (process.env.SMTP_URL || process.env.SMTP_FROM) return !!(process.env.SMTP_URL && process.env.SMTP_FROM)
  return !!savedSender()
}
export function senderTransport(sender: Sender) {
  const options = smtpOptions("smtp://" + providers[sender.provider][1] + ":587")
  return nodemailer.createTransport({ ...options, auth: { user: sender.username, pass: sender.secret } })
}
export function mailTransport() {
  if (!process.env.SMTP_URL && !process.env.SMTP_FROM) {
    const sender = savedSender()
    if (sender) return senderTransport(sender)
  }
  return nodemailer.createTransport(smtpOptions(process.env.SMTP_URL || ""))
}
