import type { ReactNode } from "react";
import { motion } from "framer-motion";

import { AnimatedStatValue } from "@/components/shared/animated-stat-value";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { fadeUpItem } from "./motion";
import { cn } from "@/lib/utils";

export interface PaneMetricCell {
  label: string;
  /** Formatted display value — numeric portions count up on mount. */
  value: string;
  status?: "success" | "warning";
  context?: ReactNode;
  valueTitle?: string;
}

interface DashboardPaneMetricsProps {
  cells: PaneMetricCell[];
  className?: string;
}

function metricGridClass(count: number): string {
  if (count <= 2) return "grid-cols-2";
  if (count === 3) return "grid-cols-1 sm:grid-cols-3";
  return "grid-cols-2 md:grid-cols-4";
}

/**
 * Compact inline KPI band folded into a workbench pane header — dense divided
 * cells (micro label / count-up value / status dot / context chip) separated
 * by 1px hairlines, per the workbench dashboard direction.
 */
export function DashboardPaneMetrics({
  cells,
  className,
}: DashboardPaneMetricsProps) {
  const reduced = usePrefersReducedMotion();
  const item = fadeUpItem(reduced);

  if (cells.length === 0) return null;

  return (
    <div
      className={cn(
        "grid gap-px border-b border-border bg-foreground/15",
        metricGridClass(cells.length),
        className,
      )}
    >
      {cells.map((cell) => (
        <motion.div
          key={cell.label}
          variants={item}
          className="flex min-w-0 flex-col gap-1 bg-card p-3"
        >
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {cell.label}
          </span>
          <div className="flex min-w-0 items-center gap-2">
            <AnimatedStatValue
              value={cell.value}
              reduced={reduced}
              active
              className="truncate text-xl text-foreground"
              {...(cell.valueTitle ? { title: cell.valueTitle } : {})}
            />
            {cell.status ? (
              <span
                aria-hidden="true"
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  cell.status === "success"
                    ? "bg-[var(--success)]"
                    : "bg-[var(--warning)]",
                )}
              />
            ) : null}
            {cell.context}
          </div>
        </motion.div>
      ))}
    </div>
  );
}
