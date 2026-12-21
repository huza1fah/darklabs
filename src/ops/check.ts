import { configErrors } from "./config"
import { mailTransport } from "../lib/mail-transport"
async function check() {
  const errors = configErrors(process.env)
  if (errors.length) {
    console.error("Configuration check failed\n- " + errors.join("\n- "))
    process.exitCode = 1
    return
  }
  if (process.argv.includes("--smtp")) {
    const smtp = mailTransport()
    try {
      await smtp.verify()
    } finally {
      smtp.close()
    }
    console.log("SMTP connection verified. No message sent.")
  }
  console.log("Deployment settings validated for " + (process.env.DARKLABS_STAGE || "production") + ".")
}
check().catch(() => {
  console.error("SMTP verification failed. Check TLS, transport and credentials.")
  process.exitCode = 1
})
