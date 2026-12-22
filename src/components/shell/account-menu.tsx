"use client"
import { ArrowLeftRight, Building2, LifeBuoy, LogOut, Scale, UserRound } from "lucide-react"
import { roles } from "@/lib/models"
import { useApp } from "../app"
import { Avatar } from "../bits"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu"

export function AccountMenu() {
  const { data, show, logout, route, preview } = useApp()
  const { support, legal } = data.agency.branding
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="pressable rounded-full" aria-label="Your account">
        <Avatar name={data.user.name} size={34} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          {data.user.name}
          <span className="block truncate font-normal text-ink-2">{data.user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => show({ kind: "profile" })}>
          <UserRound /> Your account
        </DropdownMenuItem>
        {data.demo && !preview && (
          <DropdownMenuItem onSelect={() => show({ kind: "roles" })}>
            <ArrowLeftRight /> Switch demo login
          </DropdownMenuItem>
        )}
        {data.agencies.length > 1 && (
          <>
            <DropdownMenuSeparator />
            {data.agencies.map((a) => (
              <DropdownMenuItem
                key={a.id}
                active={a.id === data.agency.id}
                onSelect={() => route("Overview", { agencyId: a.id, clientId: "", storeId: "" })}
              >
                <Building2 /> {a.name}
              </DropdownMenuItem>
            ))}
          </>
        )}
        {(support || legal) && <DropdownMenuSeparator />}
        {support && (
          <DropdownMenuItem asChild>
            <a href={"mailto:" + support}>
              <LifeBuoy /> Contact support
            </a>
          </DropdownMenuItem>
        )}
        {legal && (
          <DropdownMenuItem asChild>
            <a href={legal} target="_blank" rel="noreferrer">
              <Scale /> Terms and privacy
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={logout}>
          <LogOut /> Sign out
        </DropdownMenuItem>
        {data.demo && (
          <p className="px-2.5 pt-1 pb-1.5 text-xs text-ink-3">
            Signed in as {roles[data.role].toLowerCase()}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
