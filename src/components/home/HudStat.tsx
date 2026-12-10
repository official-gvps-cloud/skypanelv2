import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface HudStatProps {
  /** Small uppercase caption above the value (e.g. "Regions"). */
  label: string;
  /** The headline figure — accepts a node so callers can drop in <CountUp />. */
  value: ReactNode;
  /** Optional trailing glyph, rendered top-right at low emphasis. */
  icon?: LucideIcon;
  /** Optional sub-caption below the value (e.g. "live · global"). */
  hint?: string;
  className?: string;
}

/**
 * A single storefront metric tile — the atomic unit of the catalog preview
 * and dashboard widgets band. Accents stay `--primary`-derived so they
 * recolor with `/admin#theme`.
 */
export function HudStat({ label, value, icon: Icon, hint, className }: HudStatProps) {
  return (
    <div
      className={cn(
        "relative flex flex-col gap-1.5 rounded-[0.5rem] border border-border/60 border-l-2 border-l-primary/40 bg-card p-4",
        className,
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-[0.65rem] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
        {Icon ? (
          <Icon className="h-3.5 w-3.5 text-primary/70" aria-hidden />
        ) : null}
      </div>
      <span className="text-2xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
        {value}
      </span>
      {hint ? (
        <span className="text-[0.7rem] leading-snug text-muted-foreground">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export default HudStat;
