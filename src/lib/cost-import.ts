import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { restrictToStore, withUser, type Tx } from "@/db"
import { reconcile } from "@/ebay/data"
import { encodeCsv } from "@/reporting/period"
import { type User } from "./models"
import { access, check, id, lockMemberships, Problem } from "./server"

type Mode = "sku" | "title"
type Cost = { line: number; cost: number } & ({ sku: string } | { title: string })
type Review = Cost & { current: number | null; matches?: number }
export type CostPreview = { rows: Review[]; changed: number; token: string }
export type TitleTemplate = { csv: string; count: number; skipped: number; next: number | null }
const keyOf = (row: Cost) => ("sku" in row ? row.sku : row.title)

// Never strip or add an apostrophe to a title to make it spreadsheet-safe.
// The resulting text might be a different product in this same store.
function safeTitle(title: string) {
  return (
    title.trim().length > 0 &&
    Array.from(title).length <= 256 &&
    !/[\p{Cc}\uFFFD\u2028\u2029]|^[\s'\p{Cf}]*[=+@\-\uFF1D\uFF0B\uFF20\uFF0D]/u.test(title)
  )
}

const stale = "The costs, products or file changed. Preview the file again before importing."
const demoKey = randomBytes(32)
const lifetime = 15 * 60_000

function cells(line: string, number: number) {
  // Two single-line fields. Quoting is optional, and a doubled quote is literal.
  const match = line.length <= 560 && /^("(?:[^"]|"")*"|[^",]*),("(?:[^"]|"")*"|[^",]*)$/.exec(line)
  check(match, "Line " + number + " must contain two valid CSV fields.", 400)
  return match.slice(1).map((v) => (v.startsWith('"') ? v.slice(1, -1).replaceAll('""', '"') : v))
}

export function parseCosts(csv: string, mode: Mode = "sku"): Cost[] {
  // Leave room for JSON escaping and the confirmation token in the 64 kB request limit.
  check(Buffer.byteLength(csv) <= 30_000, "Choose a CSV file of 30 KB or less.", 413)
  check(
    !/[\u0000-\u0009\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Cs}]/u.test(csv),
    "Use a UTF-8 CSV with one product per line.",
    400,
  )
  const lines = csv.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)
  const [first, costLabel] = cells(lines[0], 1)
  const label = mode === "title" ? "title" : "SKU"
  check(
    first.trim().toLowerCase() === mode &&
      (mode === "title" ? /^unit cost gbp$/i : /^unit[ _]cost(?:[ _]gbp)?$/i).test(costLabel.trim()),
    "Use the two column headers " + (mode === "title" ? "Title" : "SKU") + " and Unit cost GBP.",
    400,
  )
  const seen = new Map<string, number>()
  const rows: Cost[] = []
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "") continue
    const line = i + 1
    check(rows.length < 500, "Import up to 500 products per file.", 413)
    const [key, raw] = cells(lines[i], line)
    if (mode === "title")
      check(
        safeTitle(key),
        "Line " + line + " needs a plain title of up to 256 characters without a formula prefix.",
        400,
      )
    else check(key.trim() && key.length <= 256, "Line " + line + " needs a SKU of up to 256 characters.", 400)
    check(!seen.has(key), "Line " + line + " repeats the " + label + " on line " + seen.get(key) + ".", 400)
    seen.set(key, line)
    const parts = /^([0-9]{1,6})(?:\.([0-9]{1,2}))?$/.exec(raw.trim())
    check(parts, "Line " + line + " needs a GBP cost from 0 to 999999.99 with up to two decimal places.", 400)
    const cost = Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"))
    rows.push(mode === "title" ? { line, title: key, cost } : { line, sku: key, cost })
  }
  check(rows.length, "Add at least one " + label + " and unit cost below the header.", 400)
  return rows
}

// Match against this store's current inventory and historical order lines, just
// like a single cost edit. The cost version also catches intervening edits
// that restored the old value between preview and confirmation.
async function products(tx: Tx, scope: string[], keys: string[], mode: Mode) {
  const result = await tx.query<{
    identifier: string
    cost: number | null
    version: string | null
    matches?: number
  }>(
    mode === "title"
      ? `with known as (
       select title,count(*)::int as matches from order_items
       where agency_id=$1 and client_id=$2 and store_id=$3 and sku is null and title=any($4::text[])
       group by title
     )
     select k.title identifier,k.matches,c.unit_cost cost,c.xmin::text version from known k
     left join title_costs c on c.agency_id=$1 and c.client_id=$2 and c.store_id=$3 and c.title=k.title`
      : `with known as (
       select sku from listings where agency_id=$1 and client_id=$2 and store_id=$3 and sku=any($4::text[])
       union
       select sku from order_items where agency_id=$1 and client_id=$2 and store_id=$3 and sku=any($4::text[])
     )
     select k.sku identifier, c.unit_cost cost, c.xmin::text version from known k
     left join costs c on c.agency_id=$1 and c.client_id=$2 and c.store_id=$3 and c.sku=k.sku`,
    [...scope, keys],
  )
  return new Map(result.rows.map((row) => [row.identifier, row]))
}

async function titleTemplate(tx: Tx, scope: string[], offset: unknown): Promise<TitleTemplate> {
  check(
    typeof offset === "number" && Number.isSafeInteger(offset) && offset >= 0,
    "Invalid template page.",
    400,
  )
  const { rows } = await tx.query<{ title: string | null; cost: number | null }>(
    `with known as (
       select distinct title from order_items
       where agency_id=$1 and client_id=$2 and store_id=$3 and sku is null
       order by title limit 501 offset $4
     )
     select case when length(k.title)<=256 then k.title end as title,c.unit_cost cost
     from known k left join title_costs c
       on c.agency_id=$1 and c.client_id=$2 and c.store_id=$3 and c.title=k.title
     order by k.title`,
    [...scope, offset],
  )
  let csv = encodeCsv([["Title", "Unit cost GBP"]])
  let size = Buffer.byteLength(csv),
    count = 0,
    skipped = 0
  for (const { title, cost } of rows) {
    if (count + skipped >= 500) break
    if (!title || !safeTitle(title)) {
      skipped++
      continue
    }
    const line = encodeCsv([[title, cost === null ? "" : (cost / 100).toFixed(2)]]).slice(1)
    // Leave enough space for prices the user fills in, including a UTF-8 BOM.
    const bytes = Buffer.byteLength(line) + 9
    if (size + bytes > 30_000) break
    csv += line
    size += bytes
    count++
  }
  const scanned = count + skipped
  return { csv, count, skipped, next: scanned < rows.length ? offset + scanned : null }
}

export async function importCosts(user: User, form: Record<string, unknown>) {
  const agency = id.parse(form.agencyId)
  const client = id.parse(form.clientId)
  const store = id.parse(form.storeId)
  const scope = [agency, client, store]
  const mode = form.mode === undefined ? "sku" : form.mode
  check(mode === "sku" || mode === "title", "Select SKU or exact title matching.", 400)
  const confirm = form.operation === "confirm"
  const template = mode === "title" && form.operation === "template"
  check(confirm || form.operation === "preview" || template, "Choose preview or confirm.", 400)
  return withUser(
    user.id,
    async (tx) => {
      if (confirm) await lockMemberships(tx, agency)
      const ctx = await access(tx, user, agency, client, store)
      check(ctx.staff)
      if (template) return titleTemplate(tx, scope, form.offset ?? 0)
      const csv = form.csv
      check(typeof csv === "string", "Select a CSV file.", 400)
      const input = parseCosts(csv, mode)
      const keys = input.map(keyOf)
      const known = await products(tx, scope, keys, mode)
      const rows = input.map((row) => {
        const product = known.get(keyOf(row))
        check(
          product,
          confirm
            ? stale
            : mode === "title"
              ? "Line " + row.line + " does not exactly match an order line without a SKU in this store."
              : "Line " + row.line + " has a SKU that is unknown in this store. Check the spelling and case.",
          confirm ? 409 : 400,
        )
        return { ...row, current: product.cost, matches: product.matches }
      })
      const changes = rows.filter((row) => row.current !== row.cost)

      // Stateless, short-lived approval bound to the exact file, signed-in actor,
      // selected tenant and the database versions shown in the preview.
      const token = typeof form.token === "string" ? form.token : ""
      if (confirm)
        check(/^[0-9]{13}\.[a-zA-Z0-9_-]{43}$/.test(token), "Preview the CSV before confirming.", 400)
      const expires = confirm ? Number(token.slice(0, 13)) : Date.now() + lifetime
      const signature = createHmac("sha256", process.env.BETTER_AUTH_SECRET || demoKey)
        .update(
          JSON.stringify([
            "cost-import-v1",
            user.id,
            ...scope,
            mode,
            csv,
            expires,
            keys.map((key) => known.get(key)),
          ]),
        )
        .digest("base64url")
      const expected = expires + "." + signature
      if (!confirm) return { rows, changed: changes.length, token: expected } satisfies CostPreview
      check(expires > Date.now(), "The preview expired. Preview the file again.", 409)
      check(timingSafeEqual(Buffer.from(expected), Buffer.from(token)), stale, 409)
      check(changes.length, "All costs already match this file.", 409)

      // The same agency lock serializes single edits and imports. Conditional
      // updates additionally protect against a concurrent insert of a missing cost.
      // SQL identifiers are fixed constants, never raw request values.
      const [table, column] = mode === "title" ? ["title_costs", "title"] : ["costs", "sku"]
      const batch = changes.map((row) => ({
        identifier: keyOf(row),
        cost: row.cost,
        version: known.get(keyOf(row))!.version,
      }))
      const result = await tx.query(
        `with batch as (
         select * from jsonb_to_recordset($4::jsonb) as row(identifier text, cost int, version text)
       )
       insert into ${table}(agency_id,client_id,store_id,${column},unit_cost)
       select $1,$2,$3,identifier,cost from batch order by identifier
       on conflict(store_id,${column}) do update set unit_cost=excluded.unit_cost
       where ${table}.xmin::text=(select version from batch where identifier=excluded.${column})`,
        [...scope, JSON.stringify(batch)],
      )
      check(result.rowCount === changes.length, stale, 409)
      await restrictToStore(tx, agency, client, store)
      // A marketplace sync can remove a listing between the first read and
      // the write. Lock against the worker and re-check before committing.
      check(
        (await tx.query("select 1 from stores where id=$1 for no key update", [store])).rowCount,
        stale,
        409,
      )
      const latest = await products(tx, scope, keys, mode)
      check(
        rows.every((row) => latest.has(keyOf(row)) && latest.get(keyOf(row))?.matches === row.matches),
        stale,
        409,
      )
      try {
        const target = { agency_id: agency, client_id: client, store_id: store }
        const affected = changes.map(keyOf)
        if (mode === "title") await reconcile(tx, target, undefined, affected)
        else await reconcile(tx, target, affected)
      } catch (error) {
        if ((error as { code?: string }).code === "22003") {
          throw new Problem("An order total would exceed the supported range. Check the unit costs.", 400)
        }
        throw error
      }
      return { ok: true, changed: changes.length }
    },
    { snapshot: !confirm },
  )
}
