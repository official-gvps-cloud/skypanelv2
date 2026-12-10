import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

interface DashboardServiceCardProps {
  to: string;
  icon: ReactNode;
  title: string;
  subtitle?: string;
  status?: ReactNode;
  remaining?: ReactNode;
  metrics?: ReactNode;
  className?: string;
}

/**
 * WiseCP-style service tile for the customer dashboard. Title comes from the
 * instance/subscription — AppLayout still owns the page heading.
 */
export function DashboardServiceCard({
  to,
  icon,
  title,
  subtitle,
  status,
  remaining,
  metrics,
  className,
}: DashboardServiceCardProps) {
  return (
    <Link
      to={to}
      className={cn(
        "group flex flex-col gap-3 rounded-lg border border-border bg-card p-4 ring-1 ring-foreground/10 transition-colors",
        "hover:border-primary/40 hover:ring-primary/20",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground [&_svg]:size-4">
            {icon}
          </span>
          <div className="min-w-0 space-y-0.5">
            <p className="truncate text-sm font-medium text-foreground">{title}</p>
            {subtitle ? (
              <p className="truncate font-mono text-[10px] text-muted-foreground">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/40 transition-colors group-hover:text-primary"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {status}
        {remaining}
      </div>
      {metrics}
    </Link>
  );
}
