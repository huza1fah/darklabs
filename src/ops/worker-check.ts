import { closeDb } from "../db"
import { probe } from "./health"
import { isManaged, loadManaged } from "../ebay/managed"
async function localHealth() {
  // An idle container is healthy while credentials are pending. The public
  // worker probe still requires a genuine successful import dispatch.
  if (isManaged() && !(await loadManaged())) return probe("ready")
  return probe("worker")
}
localHealth()
  .then((ok) => {
    if (!ok) {
      console.error("Worker heartbeat missing or stale.")
      process.exitCode = 1
    }
  })
  .finally(closeDb)
