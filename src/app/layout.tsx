import "@fontsource-variable/inter/index.css"
import "./globals.css"
import "./workspace.css"
import "./theme.css"
import "@/components/command-palette.css"
import "@/components/date-range-picker.css"
import { headers } from "next/headers"
import { ThemeProvider } from "next-themes"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
export const metadata = {
  title: "DarkLabs · Workspace",
  description: "Manage eBay workspaces, sales and reporting.",
  robots: { index: false, follow: false },
}
export default async function Layout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") || undefined
  return (
    <html lang="en-GB" suppressHydrationWarning>
      <body>
        <ThemeProvider
          nonce={nonce}
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          storageKey="darklabs.theme"
        >
          <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
          <Toaster position="bottom-right" richColors />
        </ThemeProvider>
      </body>
    </html>
  )
}
