// Only these fixed TLS endpoints can be configured in the web interface.
// An operator can also provision a custom SMTP_URL directly in the deployment.
export const providers = {
  resend: ["Resend", "smtp.resend.com", "resend"],
  brevo: ["Brevo", "smtp-relay.brevo.com", ""],
  postmark: ["Postmark", "smtp.postmarkapp.com", ""],
  sendgrid: ["SendGrid", "smtp.sendgrid.net", "apikey"],
  mailgun: ["Mailgun US", "smtp.mailgun.org", ""],
  mailgunEU: ["Mailgun EU", "smtp.eu.mailgun.org", ""],
  gmail: ["Gmail / Google Workspace", "smtp.gmail.com", ""],
  outlook: ["Microsoft 365", "smtp.office365.com", ""],
  zoho: ["Zoho Mail", "smtp.zoho.com", ""],
  zohoEU: ["Zoho Mail EU", "smtp.zoho.eu", ""],
  smtp2go: ["SMTP2GO", "mail.smtp2go.com", ""],
} as const
export type Provider = keyof typeof providers
