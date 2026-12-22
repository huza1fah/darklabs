import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { existsSync } from "node:fs"
const require = createRequire(import.meta.url)
if (existsSync(".env") || existsSync(".env.local") || process.env.DATABASE_URL) {
  console.error("Use a separate development checkout without database or .env settings to start the demo.")
  process.exit(1)
}
const port = process.env.PORT || "3000"
const next = require.resolve("next/dist/bin/next")
const env = {
  ...process.env,
  DARKLABS_DEMO: "1",
  DATABASE_URL: "",
  BETTER_AUTH_URL: "http://localhost:" + port,
  PGLITE_DIR: "memory://",
  NEXT_TELEMETRY_DISABLED: "1",
}
for (const key of Object.keys(env)) if (/^(EBAY_|SMTP_|ADMIN_)/.test(key)) delete env[key]
const production = existsSync(".next/BUILD_ID")
const child = spawn(
  process.execPath,
  [
    // The development server hands its flags on through NODE_OPTIONS, which refuses this one.
    ...(production ? ["--no-wasm-tier-up"] : []),
    next,
    ...(production ? ["start"] : ["dev", "--webpack"]),
    "-H",
    "127.0.0.1",
    "-p",
    port,
  ],
  { stdio: "inherit", env },
)
child.once("exit", (code) => (process.exitCode = code ?? 0))
