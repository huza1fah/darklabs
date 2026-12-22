import { generateWeeklyDrafts } from "../reporting/weekly"
import { sendDueReports } from "../reporting/automation"
import { runRules } from "../lib/rules"
import { PgBoss } from "pg-boss"
import { closeDb, initDb, poolSize } from "../db"
import { config } from "./protocol"
import { attachWorkers } from "./queue"
import { isManaged, loadManaged } from "./managed"
import { setTimeout as delay } from "node:timers/promises"

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("The eBay worker requires PostgreSQL.")
  if (isManaged()) {
    await initDb()
    if (!(await loadManaged())) {
      console.info("eBay worker waiting for administrator setup.")
      while (!(await loadManaged())) await delay(8000)
    }
  }
  const { env } = config()
  await initDb()
  const boss = new PgBoss({
    connectionString: process.env.DATABASE_URL,
    application_name: "darklabs-ebay",
    max: poolSize(),
    connectionTimeoutMillis: 10_000,
  })
  boss.on("error", (error) => console.error("eBay queue error", error.name))
  const shutdown = new AbortController()
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    // Let short jobs finish. Interrupt pending fetches before pg-boss's drain
    // deadline so interrupted sync history can be committed before pool close.
    const abort = setTimeout(() => shutdown.abort(), 10_000)
    const deadline = setTimeout(() => process.exit(1), 25_000)
    try {
      try {
        await boss.stop({ graceful: true, timeout: 20_000 })
      } finally {
        shutdown.abort()
        await closeDb()
      }
      console.info("eBay worker stopped", env)
    } catch {
      console.error("eBay worker shutdown failed")
      process.exitCode = 1
    } finally {
      clearTimeout(abort)
      deadline.unref()
    }
  }
  process.on("SIGTERM", stop)
  process.on("SIGINT", stop)
  await boss.start()
  if (stopping) return
  await attachWorkers(boss, env, shutdown.signal)
  if (stopping) return
  const insights = "weekly-drafts-" + env
  await boss.createQueue(insights, { policy: "exclusive", retryLimit: 3, retryDelay: 600 })
  await boss.schedule(insights, "0 7 * * 1", null, { tz: "UTC" })
  await boss.work(insights, async () => {
    const result = await generateWeeklyDrafts()
    if (result.failed) throw new Error("Some weekly reports need to be retried.")
  })
  const delivery = "report-delivery-" + env
  await boss.createQueue(delivery, {
    policy: "exclusive",
    retryLimit: 2,
    retryDelay: 60,
    expireInSeconds: 1800,
  })
  await boss.schedule(delivery, "*/5 * * * *", null, { tz: "UTC" })
  await boss.work(delivery, async ([job]) => {
    await sendDueReports(AbortSignal.any([job.signal, shutdown.signal]))
  })
  await boss.send(delivery)
  const rules = "automation-checks-" + env
  await boss.createQueue(rules, { policy: "exclusive", retryLimit: 2, retryDelay: 60, expireInSeconds: 900 })
  await boss.schedule(rules, "*/5 * * * *", null, { tz: "UTC" })
  await boss.work(rules, async ([job]) => {
    const result = await runRules(AbortSignal.any([job.signal, shutdown.signal]))
    if (result.failed) throw new Error("Some automation checks need to be retried.")
  })
  await boss.send(rules)
  console.info("eBay worker ready", env)
}

main().catch(() => {
  console.error(
    "eBay worker could not start. Check the PostgreSQL URL, database grants and eBay credentials.",
  )
  process.exit(1)
})
