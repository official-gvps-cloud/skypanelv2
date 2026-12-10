"use client"

import {
  ChevronsUpDown,
  LifeBuoy,
  Loader2,
  LogOut,
  Settings,
  Shield,
  ShieldAlert,
} from "lucide-react"
import { useNavigate } from "react-router-dom"

import { useAuth } from "@/contexts/AuthContext"
import { useImpersonation } from "@/contexts/ImpersonationContext"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuItem,
  sidebarMenuButtonVariants,
  useSidebar,
} from "@/components/ui/sidebar"
import { cn } from "@/lib/utils"

export function NavUser({
  user,
}: {
  user: {
    name: string
    email: string
    avatar: string
    role?: string
  }
}) {
  const { isMobile } = useSidebar()
  const { logout } = useAuth()
  const {
    isImpersonating,
    impersonatedUser,
    originalAdmin,
    exitImpersonation,
    isExiting,
  } = useImpersonation()
  const navigate = useNavigate()

  // During impersonation the session user equals the impersonated user, so the
  // trigger's name/email/avatar are correct as-is; the dropdown header
  // additionally surfaces the richer acting-as + original-admin context.
  const isAdmin = user.role === "admin" && !isImpersonating

  const handleLogout = async () => {
    await logout()
    navigate("/")
  }

  // The exit path is async (network + redirect); guard it so a rejection never
  // escapes the click handler.
  const handleExitImpersonation = () => {
    void Promise.resolve(exitImpersonation()).catch((error) => {
      console.error("Error during impersonation exit:", error)
    })
  }

  const initials = user.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2)

  const triggerClassName = cn(
    sidebarMenuButtonVariants({ size: "lg" }),
    isImpersonating
      ? // Impersonation shows 3 lines (Acting as + name + email). Fixed h-8/h-12
        // clips under overflow-hidden. Auto-height + padding keeps the amber
        // chip readable; icon-collapsed still uses size-8! from the variants.
        "h-auto min-h-8 py-1.5 border border-amber-500/25 bg-amber-500/10 text-amber-700 hover:bg-amber-500/15 hover:text-amber-800 data-[popup-open]:bg-amber-500/20 data-[popup-open]:text-amber-800 data-[state=open]:bg-amber-500/20 data-[state=open]:text-amber-800 dark:text-amber-100 dark:hover:text-amber-50 dark:data-[popup-open]:text-amber-50 dark:data-[state=open]:text-amber-50"
      : "data-[popup-open]:bg-primary/10 data-[popup-open]:text-primary data-[state=open]:bg-primary/10 data-[state=open]:text-primary md:h-8 md:p-0",
  )

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          {/*
            Do not nest SidebarMenuButton (especially with tooltip) as the menu
            trigger. Base UI tooltip + menu fight over the same button and the
            dropdown never opens. Style DropdownMenuTrigger with sidebar button
            variants instead.
          */}
          <DropdownMenuTrigger className={triggerClassName}>
            {isImpersonating ? (
              <span className="flex size-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <ShieldAlert className="size-4" />
              </span>
            ) : (
              <Avatar className="h-8 w-8 rounded-lg">
                <AvatarImage src={user.avatar} alt={user.name} />
                <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
              </Avatar>
            )}
            <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
              {isImpersonating && (
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-600 dark:text-amber-300">
                  Acting as
                </span>
              )}
              <span className="truncate font-semibold">{user.name}</span>
              <span className="truncate text-xs">{user.email}</span>
            </div>
            <ChevronsUpDown className="ml-auto size-4 group-data-[collapsible=icon]:hidden" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            {isImpersonating ? (
              <>
                <DropdownMenuLabel className="p-0 font-normal">
                  <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                    <span className="flex size-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
                      <ShieldAlert className="size-4" />
                    </span>
                    <div className="grid flex-1 text-left text-sm leading-tight">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-600 dark:text-amber-300">
                        Acting as
                      </span>
                      <span className="truncate font-semibold">
                        {impersonatedUser?.name ?? user.name}
                      </span>
                      <span className="truncate text-xs">
                        {impersonatedUser?.email ?? user.email}
                      </span>
                      {originalAdmin ? (
                        <span className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          Admin: {originalAdmin.name}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleExitImpersonation}
                  disabled={isExiting}
                  className="text-amber-700 focus:bg-amber-500/15 focus:text-amber-800 dark:text-amber-200 dark:focus:bg-amber-500/20 dark:focus:text-amber-100"
                >
                  {isExiting ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <LogOut />
                  )}
                  {isExiting ? "Exiting..." : "Exit Impersonation"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            ) : (
              <>
                <DropdownMenuLabel className="p-0 font-normal">
                  <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                    <Avatar className="h-8 w-8 rounded-lg">
                      <AvatarImage src={user.avatar} alt={user.name} />
                      <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
                    </Avatar>
                    <div className="grid flex-1 text-left text-sm leading-tight">
                      <span className="truncate font-semibold">{user.name}</span>
                      <span className="truncate text-xs">{user.email}</span>
                    </div>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuGroup>
              {isAdmin && (
                <DropdownMenuItem onClick={() => navigate("/admin")}>
                  <Shield />
                  Admin
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => navigate("/settings")}>
                <Settings />
                Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate("/support")}>
                <LifeBuoy />
                Support
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout}>
              <LogOut />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
