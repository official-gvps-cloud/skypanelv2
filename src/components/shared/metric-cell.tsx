import type { ReactNode } from "react";

import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export type MetricCellStatus = "success" | "warning";

interface MetricCellProps {
  title: string;
  value: ReactNode;
  context: ReactNode;
  icon?: ReactNode;
  status?: MetricCellStatus;
  /** Exact ledger amount (or other overflow text) shown on hover of the value. */
  valueTitle?: string;
  className?: string;
}

const statusDotClass: Record<MetricCellStatus, string> = {
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
};

/**
 * Divided KPI cell for Frame metric strips (dashboard / billing).
 * Composition: title + optional icon / large tabular value / separator /
 * optional status dot + context. Hover tints the cell and accents the icon.
 */
export function MetricCell({
  title,
  value,
  context,
  icon,
  status,
  valueTitle,
  className,
}: MetricCellProps) {
  return (
    <div
      className={cn(
        "group/metric flex min-w-0 flex-1 flex-col gap-3 bg-card px-4 py-4 transition-colors hover:bg-muted/40",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
        {icon ? (
          <span
            className="text-muted-foreground/70 transition-colors group-hover/metric:text-primary [&_svg]:size-4"
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
      </div>
      <div className="space-y-2.5">
        <div
          className={cn(
            "text-2xl font-medium tracking-tight tabular-nums text-foreground",
            typeof value === "string" && "truncate",
          )}
          title={valueTitle}
        >
          {value}
        </div>
        <Separator />
        <div className="flex items-start gap-1.5 text-xs text-muted-foreground">
          {status ? (
            <span
              className={cn(
                "mt-1 size-1.5 shrink-0 rounded-full",
                statusDotClass[status],
              )}
              aria-hidden="true"
            />
          ) : null}
          <div className="min-w-0">{context}</div>
        </div>
      </div>
    </div>
  );
}
