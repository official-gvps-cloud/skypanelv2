"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
} from "lucide-react"
import { useTheme } from "@/hooks/useTheme"

/**
 * ReUI/shadcn radix-nova Sonner.
 *
 * Visual contract (non-negotiable):
 * - Surface = popover tokens; text = popover-foreground; border = border token.
 * - Status conveyed by colored icon + 4px left accent border using design tokens
 *   from Admin → Theme (ThemeContext): --primary (loading/default), --success,
 *   --destructive, --warning, --info.
 * - NEVER use `richColors` here or at the mount site. It overrides tokens with
 *   Sonner's built-in palette (the old hardcoded green/red pills).
 * - NEVER hardcode greys for accents — loading must track --primary so red/teal/
 *   emerald admin themes show brand color, not muted zinc.
 *
 * Per-type accent classes live in src/index.css under [data-sonner-toast][data-type=...].
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme } = useTheme()

  return (
    <Sonner
      theme={(theme as ToasterProps["theme"]) ?? "system"}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          // All of these resolve through ThemeContext-injected CSS variables
          // so Admin → Theme preset changes recolor toasts live.
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          // Sonner also reads these for action/close chrome in some versions
          "--success-bg": "var(--popover)",
          "--success-border": "var(--border)",
          "--success-text": "var(--popover-foreground)",
          "--error-bg": "var(--popover)",
          "--error-border": "var(--border)",
          "--error-text": "var(--popover-foreground)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
