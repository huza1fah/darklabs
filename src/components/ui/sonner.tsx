"use client"

import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = (props: ToasterProps) => {
  const { resolvedTheme } = useTheme()
  return (
    <Sonner
      theme={(resolvedTheme ?? "system") as ToasterProps["theme"]}
      gap={10}
      icons={{
        success: <CircleCheckIcon className="size-4.5 text-good" />,
        info: <InfoIcon className="size-4.5 text-brand" />,
        warning: <TriangleAlertIcon className="size-4.5 text-warn" />,
        error: <OctagonXIcon className="size-4.5 text-bad" />,
        loading: <Loader2Icon className="size-4.5 animate-spin text-ink-3" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "toast glass glass-solid",
          title: "text-sm font-medium text-ink",
          description: "text-sm text-ink-2",
          icon: "grid place-items-center",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
