/** Back up the compose database or verify an archive inside a fresh, temporary database. */
import { mkdirSync, openSync, closeSync, fstatSync, fsyncSync, linkSync, unlinkSync } from "node:fs"
import { resolve } from "node:path"
import { randomBytes } from "node:crypto"
import { spawnSync } from "node:child_process"

function database(args, { input = "ignore", output = "ignore" } = {}) {
  const command = [
    "compose",
    "--env-file",
    process.env.DARKLABS_ENV_FILE || ".env.deploy",
    "exec",
    "-T",
    "db",
    ...args,
  ]
  const result = spawnSync("docker", command, {
    stdio: [input, output, "pipe"],
    timeout: 2 * 60 * 60 * 1000,
    windowsHide: true,
  })
  if (result.status !== 0) {
    const code = /\b[A-Z0-9]{5}\b/.exec(result.stderr?.toString() || "")?.[0]
    throw new Error(
      args[0] +
        " failed. Check the Compose database, access and disk space." +
        (code ? " (" + code + ")" : ""),
    )
  }
}

function backup() {
  const directory = resolve(process.env.BACKUP_DIR || "backups")
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const name = resolve(directory, "darklabs-" + new Date().toISOString().replace(/[:.]/g, "-") + ".dump")
  const fd = openSync(name + ".partial", "wx", 0o600)
  try {
    database(
      [
        "pg_dump",
        "-U",
        "darklabs_owner",
        "--format=custom",
        "--no-owner",
        "--lock-wait-timeout=30s",
        "darklabs",
      ],
      { output: fd },
    )
    fsyncSync(fd)
    if (fstatSync(fd).size < 256) throw new Error("Archive too short.")
  } finally {
    closeSync(fd)
  }
  // Publish only after a successful dump. Never replace an existing archive.
  linkSync(name + ".partial", name)
  unlinkSync(name + ".partial")
  console.log(name)
}

function verify(path) {
  if (!path) throw new Error("Provide a trusted .dump file created by the backup command.")
  const db = "darklabs_drill_" + randomBytes(12).toString("hex")
  const fd = openSync(resolve(path), "r")
  try {
    if (!fstatSync(fd).isFile()) throw new Error("Expected a regular archive.")
    database(["createdb", "-U", "postgres", "--owner=darklabs_owner", "--template=template0", db])
    try {
      database(
        [
          "pg_restore",
          "-U",
          "postgres",
          "--role=darklabs_owner",
          "--no-owner",
          "--exit-on-error",
          "--single-transaction",
          "--dbname=" + db,
        ],
        { input: fd },
      )
      database([
        "psql",
        "-X",
        "-U",
        "darklabs_owner",
        "-d",
        db,
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        `
    DO $check$
    BEGIN
    IF NOT EXISTS (SELECT 1 FROM darklabs_migrations WHERE name='003_operations.sql' AND length(checksum)=64)
      OR NOT EXISTS (SELECT 1 FROM memberships m JOIN "user" u ON u.id=m.user_id JOIN agencies a ON a.id=m.agency_id WHERE m.role='admin')
      OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.orders'::regclass AND relrowsecurity)
    THEN RAISE EXCEPTION 'Restore checks failed'; END IF;
    END $check$;
    SET ROLE darklabs_member;
    DO $check$ BEGIN
      IF EXISTS (SELECT 1 FROM clients) OR EXISTS (SELECT 1 FROM agencies)
        OR has_table_privilege(current_user,'account','SELECT')
      THEN RAISE EXCEPTION 'Unscoped access after restore'; END IF;
    END $check$;`,
      ])
      console.log("Verified restore, administrator membership and unscoped row isolation.")
    } finally {
      try {
        database(["dropdb", "-U", "postgres", db])
      } catch {
        throw new Error("Remove the temporary recovery database after inspecting it: " + db)
      }
    }
  } finally {
    closeSync(fd)
  }
}

try {
  if (process.argv[2] === "create") backup()
  else if (process.argv[2] === "verify") verify(process.argv[3])
  else throw new Error("Use create or verify <archive>.")
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
}
