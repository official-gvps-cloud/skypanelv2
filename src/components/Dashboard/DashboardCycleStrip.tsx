import { motion } from "framer-motion";
import { Receipt, RotateCcw } from "lucide-react";

import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  formatResetDate,
  getMonthlyResetInfo,
} from "@/lib/billingUtils";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { barGrow, fadeUpItem } from "./motion";
import { cn } from "@/lib/utils";

interface DashboardCycleStripProps {
  monthlySpend: number;
  className?: string;
}

/**
 * Org-wide billing cycle band: progress through the current month, estimated
 * spend to date, and the next reset date. Sits above the product panes so it
 * stays visible on every tab.
 */
export function DashboardCycleStrip({
  monthlySpend,
  className,
}: DashboardCycleStripProps) {
  const reduced = usePrefersReducedMotion();
  const { formatLedgerHourly } = useMoneyFormat();
  const { resetDate, daysIntoMonth, daysInMonth, progressPercent, isNewMonth } =
    getMonthlyResetInfo();

  const resetLabel = formatResetDate(resetDate).toUpperCase();

  return (
    <motion.section
      variants={fadeUpItem(reduced)}
      initial="hidden"
      animate="show"
      className={cn(
        "w-full rounded-lg border border-border border-l-2 border-l-primary/40 bg-muted/30 p-1",
        className,
      )}
      aria-label="Billing cycle progress"
    >
      <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-muted/20 p-4 md:flex-row md:items-center">
        <div className="flex items-center gap-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Cycle progress
          </div>
          <div className="flex w-32 flex-col gap-1">
            <div className="h-1 overflow-hidden rounded-full bg-muted">
              <motion.div
                className={cn(
                  "h-full origin-left",
                  isNewMonth ? "bg-[var(--success)]" : "bg-primary",
                )}
                style={{ width: `${progressPercent}%` }}
                initial={reduced ? { scaleX: 1 } : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={reduced ? { duration: 0.01 } : barGrow}
              />
            </div>
            <div className="font-mono text-[9px] text-muted-foreground">
              Day {daysIntoMonth} / {daysInMonth}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4 text-[10px] font-medium text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <Receipt aria-hidden="true" className="size-3" />
            <span className="uppercase tracking-wide">Estimated spend:</span>
            <span className="font-semibold tabular-nums text-foreground">
              {formatLedgerHourly(monthlySpend)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <RotateCcw aria-hidden="true" className="size-3" />
            <span className="uppercase tracking-wide">Next reset:</span>
            <span className="font-semibold text-foreground">{resetLabel}</span>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
