import type { NextConfig } from "next"
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: [
    "pg",
    "@electric-sql/pglite",
    "better-auth",
    "@better-auth/drizzle-adapter",
    "drizzle-orm",
    "pg-boss",
    "nodemailer",
  ],
  outputFileTracingIncludes: { "/*": ["./src/db/**/*.sql"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
      {
        source: "/api/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
          },
        ],
      },
    ]
  },
}
export default config
