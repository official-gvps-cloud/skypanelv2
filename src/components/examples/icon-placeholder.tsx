import * as LucideIcons from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Stand-in for ReUI's installer IconPlaceholder. Maps the static `lucide`
 * name the registry examples ship onto this project's lucide-react icons.
 */
export function IconPlaceholder({
  lucide,
  className,
}: {
  lucide?: string;
  className?: string;
  [key: string]: unknown;
}) {
  const name = String(lucide ?? "Circle").replace(/Icon$/, "");
  const Icon = ((LucideIcons as unknown as Record<string, LucideIcon>)[name] ??
    LucideIcons.Circle) as LucideIcon;
  return <Icon className={cn("size-4 shrink-0", className)} aria-hidden="true" />;
}
