import { randomBytes, randomUUID } from "node:crypto"
import { betterAuth } from "better-auth"
import { hashPassword } from "better-auth/crypto"
import { drizzleAdapter } from "@better-auth/drizzle-adapter"
import { drizzle as postgres } from "drizzle-orm/node-postgres"
import { drizzle as embedded } from "drizzle-orm/pglite"
import { z } from "zod"
import { authDatabase, isDemo, withAdmin, type Tx } from "./index"
import * as schema from "./auth-schema"

type Identity = { id: string; name: string; email: string }

async function configureAuth() {
  const demo = isDemo()
  const port = process.env.PORT || "3000"
  const baseURL = process.env.BETTER_AUTH_URL || (demo ? "http://localhost:" + port : "")
  const secret = process.env.BETTER_AUTH_SECRET || (demo ? randomBytes(32).toString("hex") : "")
  if (
    !baseURL ||
    secret.length < 32 ||
    /\s|changeme|replace[-_]?me|example|placeholder|your[-_]?secret/i.test(secret) ||
    new Set(secret).size < 10
  ) {
    throw new Error("Set BETTER_AUTH_URL and a random BETTER_AUTH_SECRET of at least 32 characters")
  }
  const url = new URL(baseURL)
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("BETTER_AUTH_URL must be the public site origin without a path, credentials or query.")
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("BETTER_AUTH_URL requires HTTPS outside localhost")
  }
  const reset =
    !demo && process.env.SMTP_URL && process.env.SMTP_FROM
      ? (await import("../lib/reset-mail")).sendResetPassword
      : undefined
  const connection = await authDatabase()
  const db =
    connection.kind === "pg" ? postgres(connection.pool, { schema }) : embedded(connection.db, { schema })

  return betterAuth({
    appName: "DarkLabs",
    baseURL: url.origin,
    secret,
    trustedOrigins: demo
      ? ["http://localhost:" + port, "http://127.0.0.1:" + port, url.origin]
      : [url.origin],
    database: drizzleAdapter(db, { provider: "pg", schema, transaction: true }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: demo ? 8 : 10,
      maxPasswordLength: 128,
      sendResetPassword: reset,
      resetPasswordTokenExpiresIn: 15 * 60,
      revokeSessionsOnPasswordReset: true,
    },
    verification: { storeIdentifier: "hashed" },
    disabledPaths: ["/sign-up/email"],
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, cookieCache: { enabled: false } },
    rateLimit: {
      enabled: !demo,
      storage: "database",
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/request-password-reset": { window: 300, max: 4 },
        "/change-password": { window: 300, max: 6 },
        "/reset-password": { window: 300, max: 10 },
      },
    },
    advanced: {
      cookiePrefix: "darklabs",
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
      useSecureCookies: url.protocol === "https:",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
    },
    telemetry: { enabled: false },
    // Never log raw adapter errors. They may carry SQL arguments, cookies or email addresses.
    logger: { level: "error", log: () => console.error('{"event":"authentication_error"}') },
  })
}

const runtime = globalThis as typeof globalThis & { darklabsAuth?: ReturnType<typeof configureAuth> }

export function getAuth() {
  runtime.darklabsAuth ??= configureAuth().catch((error) => {
    delete runtime.darklabsAuth
    throw error
  })
  return runtime.darklabsAuth
}

export async function currentUser(headers: Headers): Promise<Identity | null> {
  const auth = await getAuth()
  const result = await auth.api.getSession({ headers })
  if (!result) return null
  const { id, name, email } = result.user
  return { id, name, email }
}

/**
 * Called only by trusted bootstrap and invitation acceptance. Use the same
 * transaction for the one-use invite, identity, credential and membership.
 * A duplicate email must be handled by signing in to the existing identity.
 */
export async function createUser(name: string, email: string, password: string, tx?: Tx): Promise<Identity> {
  const user = {
    id: randomUUID(),
    name: z.string().trim().min(1).max(160).parse(name),
    email: z.string().trim().toLowerCase().max(254).email().parse(email),
  }
  if (typeof password !== "string" || password.length < (isDemo() ? 8 : 10) || password.length > 128) {
    throw new Error("Invalid password length")
  }
  const hash = await hashPassword(password)
  async function insert(client: Tx) {
    await client.query('INSERT INTO "user" (id,name,email) VALUES ($1,$2,$3)', [
      user.id,
      user.name,
      user.email,
    ])
    await client.query(
      'INSERT INTO account (id,"accountId","providerId","userId",password) VALUES ($1,$2,$3,$2,$4)',
      [randomUUID(), user.id, "credential", hash],
    )
    return user
  }
  return tx ? insert(tx) : withAdmin(insert)
}
