import type { PgBoss } from "pg-boss"
import { withAdmin } from "../db"
import { hash, scope } from "./protocol"
import { dueJobs, runJob, type Job } from "./sync"

/** A single poller per environment, with at most one outstanding job per store and feed. */
export async function configureQueues(boss: PgBoss, env: string) {
  const poll = "ebay-poll-" + env
  const queue = "ebay-sync-" + env
  const retries = { retryLimit: 4, retryDelay: 30, retryBackoff: true }
  await boss.createQueue(poll, { policy: "exclusive", ...retries })
  await boss.createQueue(queue, { policy: "exclusive", ...retries, expireInSeconds: 1800 })
  await boss.schedule(poll, "* * * * *", null, { tz: "UTC" })
  return { poll, queue }
}

export async function dispatch(boss: PgBoss, queue: string, signal?: AbortSignal) {
  signal?.throwIfAborted()
  for (const job of await dueJobs()) {
    signal?.throwIfAborted()
    await boss.send(queue, job, { singletonKey: hash(JSON.stringify([...scope(job), job.kind])) })
  }
}

export async function pollAndRecord(boss: PgBoss, queue: string, env: string, signal?: AbortSignal) {
  await dispatch(boss, queue, signal)
  signal?.throwIfAborted()
  if (env !== "production" && env !== "sandbox") return // Isolated local smoke queue
  // Liveness is earned by a successful scan and dispatch. A stalled queue
  // must never be hidden by an unrelated periodic timer in the same process.
  await withAdmin((tx) =>
    tx.query(
      `
    INSERT INTO worker_heartbeat (environment,last_seen) VALUES ($1,clock_timestamp())
    ON CONFLICT (environment) DO UPDATE SET last_seen=clock_timestamp()`,
      [env],
    ),
  )
}

export async function attachWorkers(boss: PgBoss, env: string, shutdown = new AbortController().signal) {
  const { poll, queue } = await configureQueues(boss, env)
  await boss.work(poll, ([job]) => pollAndRecord(boss, queue, env, AbortSignal.any([job.signal, shutdown])))
  await boss.work<Job>(queue, { localConcurrency: 4 }, async ([job]) => {
    await runJob(job.data, AbortSignal.any([job.signal, shutdown]))
  })
  await boss.send(poll)
}
