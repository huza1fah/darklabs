import nodemailer from "nodemailer"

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
export function mailTransport() {
  return nodemailer.createTransport(smtpOptions(process.env.SMTP_URL || ""))
}
