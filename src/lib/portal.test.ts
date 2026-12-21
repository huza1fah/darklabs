import test from "node:test"
import assert from "node:assert/strict"
import { withAdmin, closeDb } from "../db"
import { domainName, proof, portal } from "./portal"
import { GET } from "../app/api/portal/route"

test("Entry domain verification is tenant-specific and redirects only to the configured authentication host", async () => {
  delete process.env.DATABASE_URL
  process.env.DARKLABS_DEMO = "1"
  process.env.PGLITE_DIR = "memory://"
  process.env.BETTER_AUTH_URL = "https://central.example.org"
  const domain = "portal.partner.example"
  assert.notEqual(proof("a", domain, "secret"), proof("b", domain, "secret"))
  for (const input of [
    "https://example.com",
    "127.0.0.1",
    "localhost",
    "portal.example/redirect",
    "x@y.example",
  ]) {
    assert.equal(domainName.safeParse(input).success, false)
  }
  try {
    await withAdmin((tx) =>
      tx.query("insert into agencies(id,name,domain)values ('a','Partner',$1)", [domain]),
    )
    const req = new Request("https://central.example.org/api/portal?code=ignored", {
      headers: { host: domain },
    })
    assert.equal((await GET(req)).status, 404)
    await withAdmin((tx) => tx.query("update agencies set domain_verified=true where id='a'"))
    assert.equal((await portal(domain)).name, "Partner")
    assert.equal(
      (await GET(req)).headers.get("location"),
      "https://central.example.org/?portal=portal.partner.example",
    )
  } finally {
    await closeDb()
  }
})
