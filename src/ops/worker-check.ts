import { closeDb } from "../db"
import { probe } from "./health"
probe("worker")
  .then((ok) => {
    if (!ok) {
      console.error("Worker heartbeat missing or stale.")
      process.exitCode = 1
    }
  })
  .finally(closeDb)
