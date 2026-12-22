import { createHmac, randomInt, randomUUID } from "node:crypto"
import { withAdmin, withUser, isDemo } from "@/db"
import { getAuth } from "@/db/auth"
import { z } from "zod"
import { check, id, Problem } from "./server"
import type { User } from "./models"
import { canManageEbay } from "./availability"
import { mailFrom, mailReady, mailTransport, senderTransport } from "./mail-transport"
import { canSetSender, parseSender, saveSender } from "./sender-storage"

async function budget(key: string, limit: number) {
  const now = Date.now()
  const result = await withAdmin((tx) =>
    tx.query(
      `insert into "rateLimit" (id,key,count,"lastRequest") values ($1,$2,1,$3)
     on conflict(key) do update set
       count=case when "rateLimit"."lastRequest" <= $4 then 1 else "rateLimit".count+1 end,
       "lastRequest"=case when "rateLimit"."lastRequest" <= $4 then $3 else "rateLimit"."lastRequest" end
     returning count`,
      [randomUUID(), key, now, now - 5 * 60 * 1000],
    ),
  )
  check(Number(result.rows[0].count) <= limit, "Too many attempts. Try again in five minutes.", 429)
}

export async function setupMail(user: User, form: Record<string, unknown>, headers: Headers) {
  const agency = id.parse(form.agencyId)
  check(canManageEbay(user.id, agency) && canSetSender())
  const isAdmin = async () =>
    (
      await withUser(user.id, (tx) =>
        tx.query("select 1 from memberships where user_id=$1 and agency_id=$2 and role='admin'", [
          user.id,
          agency,
        ]),
      )
    ).rowCount
  check(await isAdmin())
  const password = z.string().min(1).max(128).parse(form.password)
  await budget("mail-setup:" + user.id, 5)
  const verified = await (
    await getAuth()
  ).api
    .verifyPassword({ headers, body: { password } })
    .catch(() => null)
  check(verified?.status, "Check your current DarkLabs password.", 403)
  const sender = parseSender(form)
  const transport = senderTransport(sender)
  try {
    await transport.verify()
  } catch {
    throw new Problem(
      "The provider could not verify the SMTP login. Check the provider, username and SMTP key.",
      400,
    )
  } finally {
    transport.close()
  }
  check(await isAdmin())
  await saveSender(sender)
  return { ok: true }
}

// Bind short codes to the signed-in account and current address. The existing
// verification cleanup removes expired values, including abandoned requests.
export async function confirmAddress(user: User, form: Record<string, unknown>) {
  check(!isDemo() && mailReady(), "Email delivery is unavailable.", 409)
  const identifier = "mail-confirm:" + user.id
  const secret = process.env.BETTER_AUTH_SECRET
  check(secret, "Email verification is unavailable.", 503)
  const hash = (code: string) =>
    createHmac("sha256", secret)
      .update(JSON.stringify([identifier, user.email, code]))
      .digest("hex")
  if (form.code !== undefined) {
    await budget("mail-check:" + user.id, 8)
    const code = z
      .string()
      .regex(/^\d{8}$/, "Enter the eight-digit code.")
      .parse(form.code)
    await withAdmin(async (tx) => {
      const result = await tx.query(
        'delete from verification where identifier=$1 and value=$2 and "expiresAt">clock_timestamp() returning id',
        [identifier, hash(code)],
      )
      check(result.rowCount, "That code is incorrect or expired.", 400)
      check(
        (
          await tx.query(
            'update "user" set "emailVerified"=true, "updatedAt"=now() where id=$1 and email=$2',
            [user.id, user.email],
          )
        ).rowCount,
      )
    })
    return { verified: true }
  }
  check(form.request === true, "Request a code first.", 400)
  await budget("mail-send:" + user.id, 3)
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0")
  await withAdmin(async (tx) => {
    check(
      (
        await tx.query('select id from "user" where id=$1 and email=$2 and not "emailVerified" for update', [
          user.id,
          user.email,
        ])
      ).rowCount,
      "This address has already been confirmed.",
      409,
    )
    await tx.query("delete from verification where identifier=$1", [identifier])
    await tx.query(
      `insert into verification (id,identifier,value,"expiresAt") values($1,$2,$3,now()+interval '10 minutes')`,
      [randomUUID(), identifier, hash(code)],
    )
  })
  const transport = mailTransport()
  try {
    const result = await transport.sendMail({
      from: mailFrom(),
      to: user.email,
      subject: "Confirm your DarkLabs email address",
      text:
        "Enter " +
        code +
        " in Account settings within ten minutes. If you did not request this code, ignore this email.",
    })
    if (!result.accepted.length) throw new Error()
  } catch {
    throw new Problem("The verification email could not be sent. Check the sender settings.", 502)
  } finally {
    transport.close()
  }
  return { verified: false }
}
