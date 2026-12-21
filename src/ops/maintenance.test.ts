import test from "node:test"
import { strict as assert } from "node:assert"
import { readFile } from "node:fs/promises"
import { closeDb, authDatabase } from "../db"

test("maintenance is repeatable and preserves valid tokens, recent limits and the deletion ledger", async () => {
  delete process.env.DATABASE_URL
  delete process.env.PGLITE_DIR
  process.env.DARKLABS_DEMO = "1"
  const db = await authDatabase()
  try {
    if (db.kind !== "embedded") throw new Error("Expected a private test database.")
    const sql = await readFile("deploy/maintenance.sql", "utf8")
    await db.db.exec(`
    INSERT INTO verification (id,identifier,value,"expiresAt") VALUES
      ('expired','first','one',now()-interval '2 days'), ('active','second','two',now()+interval '10 minutes');
    INSERT INTO "rateLimit" (id,key,count,"lastRequest") VALUES ('old','x',1,1000), ('current','y',1,(extract(epoch FROM now())*1000)::bigint);
    INSERT INTO ebay_deletion_receipts (event_hash) VALUES ('hash')`)
    await db.db.exec(sql)
    await db.db.exec(sql)
    assert.deepEqual((await db.db.query("SELECT id FROM verification")).rows, [{ id: "active" }])
    assert.deepEqual((await db.db.query('SELECT id FROM "rateLimit"')).rows, [{ id: "current" }])
    assert.deepEqual((await db.db.query("SELECT event_hash FROM ebay_deletion_receipts")).rows, [
      { event_hash: "hash" },
    ])
  } finally {
    await closeDb()
  }
})
