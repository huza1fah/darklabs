/** Opt-in check against a disposable local PostgreSQL database with no seller connections. */
import { strict as assert } from "node:assert"
import { randomBytes } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { PgBoss } from "pg-boss"
import { closeDb, initDb, withAdmin } from "../db"
import { attachWorkers } from "./queue"

async function check() {
  const url = process.env.DATABASE_URL
  if (!url || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error("This smoke test requires a local disposable PostgreSQL database.")
  }
  Object.assign(process.env, {
    EBAY_ENV: "sandbox",
    EBAY_CLIENT_ID: "unused",
    EBAY_CLIENT_SECRET: "unused",
    EBAY_RUNAME: "unused",
    EBAY_TOKEN_KEY: randomBytes(32).toString("base64"),
  })
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    throw new Error("Network requests are disabled.")
  }
  const fixture = "test-" + randomBytes(8).toString("hex")
  const poll = "ebay-poll-" + fixture
  const queue = "ebay-sync-" + fixture
  const boss = new PgBoss({
    connectionString: url,
    application_name: "darklabs-worker-smoke",
    connectionTimeoutMillis: 5_000,
  })
  try {
    await initDb()
    const connected = await withAdmin((tx) => tx.query("SELECT 1 FROM connections LIMIT 1"))
    assert.equal(connected.rowCount, 0, "Use a disposable database without eBay accounts")
    await boss.start()
    try {
      await attachWorkers(boss, fixture)
      assert.ok(await boss.getSchedule(poll))
      assert.equal((await boss.getQueue(queue))?.policy, "exclusive")
      let processed = false
      for (let i = 0; i < 30 && !processed; i++) {
        await wait(250)
        processed = (await boss.findJobs(poll)).some((job) => job.state === "completed")
      }
      assert.ok(processed, "The poll worker did not complete its first scan.")
      assert.equal(calls, 0)
      console.info(
        "Schedule registered, exclusive queue verified, worker completed its first poll. Zero HTTP calls.",
      )
    } finally {
      await boss.unschedule(poll)
      await boss.offWork(poll, { wait: true })
      await boss.offWork(queue, { wait: true })
      await boss.deleteQueue(poll)
      await boss.deleteQueue(queue)
    }
  } finally {
    try {
      await boss.stop({ graceful: true, timeout: 5_000 })
    } finally {
      await closeDb()
    }
  }
  console.info("Temporary queues removed and worker stopped.")
}

const timeout = setTimeout(() => {
  console.error("Worker smoke check timed out.")
  process.exit(1)
}, 45_000)
check()
  .catch((error) => {
    console.error("Worker smoke check failed", error.name, error.code ?? "")
    process.exitCode = 1
  })
  .finally(() => timeout.unref())
