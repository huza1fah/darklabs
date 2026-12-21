import { getAuth, createUser } from "./auth"
import { closeDb, migrateDb, withAdmin } from "./index"
import { z } from "zod"

class SetupError extends Error {}

async function provision() {
  if (!process.env.DATABASE_URL) throw new SetupError("Set DATABASE_URL to a dedicated PostgreSQL database.")
  const options = process.argv.slice(2)
  if (options.length && (options.length !== 1 || options[0] !== "--migrate-only")) {
    throw new SetupError("Supported commands are db:setup and db:setup -- --migrate-only.")
  }
  await migrateDb()
  console.log("PostgreSQL migrations applied.")
  if (process.argv.includes("--migrate-only")) return

  const agency = process.env.AGENCY_NAME?.trim() || "DarkLabs"
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const name = process.env.ADMIN_NAME?.trim()
  const password = process.env.ADMIN_PASSWORD
  if (!email || !name || !password) {
    throw new SetupError("Set ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD, or use --migrate-only.")
  }
  if (
    !z.email().max(254).safeParse(email).success ||
    name.length > 160 ||
    agency.length > 160 ||
    /[\p{Cc}]/u.test(name + agency) ||
    password.length < 10 ||
    password.length > 128
  ) {
    throw new SetupError(
      "Check ADMIN_EMAIL, names (up to 160 characters) and ADMIN_PASSWORD (10–128 characters).",
    )
  }
  await getAuth()
  const id = await withAdmin(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(180050132, 2)")
    const known = await tx.query("SELECT 1 FROM agencies WHERE lower(name) = lower($1)", [agency])
    if (known.rowCount)
      throw new SetupError("This agency name already exists. Manage access from the dashboard.")
    const exists = await tx.query('SELECT 1 FROM "user" WHERE lower(email) = $1', [email])
    if (exists.rowCount) throw new SetupError("Choose a new admin email for a new agency.")
    const admin = await createUser(name, email, password, tx)
    const {
      rows: [record],
    } = await tx.query<{ id: string }>("INSERT INTO agencies(name) VALUES ($1) RETURNING id", [agency])
    await tx.query("INSERT INTO memberships(agency_id,user_id,role) VALUES($1,$2,'admin')", [
      record.id,
      admin.id,
    ])
    return record.id
  })
  console.log("Agency and initial admin created. Agency ID", id)
  console.log("Remove ADMIN_PASSWORD from the runtime environment.")
}

provision()
  .catch((error) => {
    // PostgreSQL / URL parser messages can contain private connection values.
    const known =
      error instanceof SetupError ||
      (error instanceof Error &&
        /^(Migration |Database migrations |Unsafe database role |Set BETTER_AUTH_URL |BETTER_AUTH_URL )/.test(
          error.message,
        ))
    const code = /^[0-9A-Z]{5}$/.test(error?.code) ? " (" + error.code + ")" : ""
    console.error(
      "Database setup failed" + code + ".",
      known ? error.message : "Check configuration, migrations and database grants.",
    )
    process.exitCode = 1
  })
  .finally(closeDb)
