import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { open, rename, unlink } from "node:fs/promises"
import { join, isAbsolute } from "node:path"
import { z } from "zod"
import { providers } from "./mail-providers"

const fields = z.object({
  provider: z.enum(Object.keys(providers) as [keyof typeof providers, ...(keyof typeof providers)[]]),
  from: z.email().max(254),
  username: z
    .string()
    .trim()
    .min(1)
    .max(320)
    .regex(/^[^\p{Cc}]+$/u),
  secret: z
    .string()
    .min(1)
    .max(2048)
    .regex(/^[^\p{Cc}]+$/u),
})
export type Sender = z.infer<typeof fields>
export function parseSender(data: unknown) {
  const input = fields.parse(data)
  const [, , fixed] = providers[input.provider]
  return { ...input, username: fixed || input.username }
}
function location() {
  const dir = process.env.DARKLABS_EBAY_DIR
  const raw = process.env.DARKLABS_MAIL_KEY
  if (
    !dir ||
    !isAbsolute(dir) ||
    !raw ||
    raw === process.env.DARKLABS_EBAY_KEY ||
    raw === process.env.BETTER_AUTH_SECRET
  )
    return null
  const key = Buffer.from(raw, "base64")
  if (key.length !== 32 || key.toString("base64") !== raw) return null
  return { file: join(dir, "sender.v1"), key }
}
export function canSetSender() {
  return !process.env.SMTP_URL && !process.env.SMTP_FROM && !!location()
}
const purpose = Buffer.from("darklabs:mail:sender:v1")
export function savedSender() {
  const store = location()
  if (!store) return null
  try {
    const bytes = readFileSync(store.file)
    if (bytes.length < 29 || bytes.length > 32768) throw new Error()
    const decipher = createDecipheriv("aes-256-gcm", store.key, bytes.subarray(0, 12))
    decipher.setAAD(purpose)
    decipher.setAuthTag(bytes.subarray(12, 28))
    return parseSender(
      JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8")),
    )
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT")
      console.error("Unable to read protected mail settings")
    return null
  }
}
export async function saveSender(input: Sender) {
  const store = location()
  if (!store || !canSetSender()) throw new Error("Mail setup unavailable.")
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", store.key, iv)
  cipher.setAAD(purpose)
  const content = Buffer.concat([cipher.update(JSON.stringify(parseSender(input)), "utf8"), cipher.final()])
  const temporary = store.file + "." + randomBytes(16).toString("hex")
  const handle = await open(temporary, "wx", 0o600)
  try {
    try {
      await handle.writeFile(Buffer.concat([iv, cipher.getAuthTag(), content]))
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temporary, store.file)
  } finally {
    await unlink(temporary).catch(() => {})
  }
}
