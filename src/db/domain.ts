import { resolveTxt } from "node:dns/promises"
import { closeDb, withAdmin } from "./index"
import { domainName, proof } from "../lib/portal"

async function main() {
  const [agency, raw] = process.argv.slice(2)
  const secret = process.env.BETTER_AUTH_SECRET
  if (!process.env.DATABASE_URL || !secret || secret.length < 32 || !agency || !raw)
    throw new Error("Set database and auth configuration and supply an agency ID and domain.")
  const domain = domainName.parse(raw)
  if (domain === new URL(process.env.BETTER_AUTH_URL!).hostname)
    throw new Error("Choose a domain separate from the central portal.")
  const found = await withAdmin((tx) => tx.query("select id from agencies where id=$1", [agency]))
  if (!found.rowCount) throw new Error("Unknown agency.")
  const value = proof(agency, domain, secret)
  const name = "_darklabs." + domain
  const records = await resolveTxt(name).catch(() => [] as string[][])
  if (!records.some((parts) => parts.join("") === value)) {
    console.log(
      "Publish this DNS record and repeat the command after propagation.\n" + name + " TXT " + value,
    )
    process.exitCode = 2
    return
  }
  await withAdmin((tx) =>
    tx.query("update agencies set domain=$2,domain_verified=true where id=$1", [agency, domain]),
  )
  console.log("Verified agency entry domain", domain)
}
main()
  .catch(() => {
    console.error("Could not verify the agency domain. Check the setup, agency ID and domain ownership.")
    process.exitCode = 1
  })
  .finally(closeDb)
