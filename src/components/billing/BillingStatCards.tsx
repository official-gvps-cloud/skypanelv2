/**
 * KPI strip for /billing — one ReUI Frame with divided metric cells
 * (adapted from @reui/c-card-15 density: muted label, large tabular value,
 * separator, context). Replaces the old multi-StatCard grid.
 *
 * Cells: Wallet | Spent this month | VPS hours?
 */

import { AlertTriangle, Clock, Receipt, Wallet } from "lucide-react";

import {
  Frame,
  FramePanel,
} from "@/components/shared/frame";
import { MetricCell } from "@/components/shared/metric-cell";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/reui/badge";
import { cn } from "@/lib/utils";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import type {
  BillingSummary,
  VPSUptimeSummary,
} from "@/services/paymentService";
import type { MonthlySpentResult } from "./useBillingData";

interface BillingStatCardsProps {
  walletBalance: number;
  summary: BillingSummary | null | undefined;
  summaryLoading: boolean;
  monthly: MonthlySpentResult;
  /** VPS uptime summary — drives the optional "VPS Active Hours" cell. */
  uptime: VPSUptimeSummary | null | undefined;
  uptimeLoading: boolean;
  vpsEnabled: boolean;
  walletLoading: boolean;
}

export function BillingStatCards({
  walletBalance,
  summary,
  summaryLoading,
  monthly,
  uptime,
  uptimeLoading,
  vpsEnabled,
  walletLoading,
}: BillingStatCardsProps) {
  const { formatLedgerHourly, formatLedgerAdaptive } = useMoneyFormat();
  // Server summary is authoritative for spent; monthly.amount already prefers it.
  const spentDisplay = monthly.amount ?? summary?.totalSpentThisMonth ?? 0;

  const cellCount =
    2 + (vpsEnabled ? 1 : 0);

  return (
    <Frame className="w-full border-l-2 border-l-primary/40" dense>
      <FramePanel className="p-0 shadow-none">
        <div
          className={cn(
            "grid divide-y divide-border sm:divide-y-0 sm:divide-x",
            cellCount === 2 && "sm:grid-cols-2",
            cellCount === 3 && "sm:grid-cols-3",
            cellCount === 4 && "sm:grid-cols-2 lg:grid-cols-4",
            cellCount >= 5 && "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5",
          )}
        >
          <MetricCell
            title="Wallet Balance"
            icon={<Wallet />}
            value={
              walletLoading ? (
                <Skeleton className="h-8 w-28" />
              ) : (
                formatLedgerAdaptive(walletBalance)
              )
            }
            valueTitle={
              walletLoading ? undefined : formatLedgerHourly(walletBalance)
            }
            context="Available funds"
          />

          <MetricCell
            title="Spent This Month"
            icon={<Receipt />}
            status={monthly.discrepancy || monthly.error ? "warning" : undefined}
            value={
              summaryLoading || monthly.loading ? (
                <Skeleton className="h-8 w-28" />
              ) : (
                <span className="inline-flex flex-wrap items-center gap-2">
                  {formatLedgerAdaptive(spentDisplay)}
                  {monthly.discrepancy && (
                    <Badge
                      variant="warning-light"
                      size="sm"
                      className="gap-1"
                      title="Data discrepancy detected between client and server totals"
                    >
                      <AlertTriangle className="size-3" />
                      Discrepancy
                    </Badge>
                  )}
                </span>
              )
            }
            valueTitle={
              summaryLoading || monthly.loading
                ? undefined
                : formatLedgerHourly(spentDisplay)
            }
            context={
              monthly.error
                ? monthly.error
                : "Total spent this calendar month"
            }
          />

          {vpsEnabled && (
            <MetricCell
              title="VPS Active Hours"
              icon={<Clock />}
              value={
                uptimeLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  `${(uptime?.totalActiveHours ?? 0).toLocaleString("en-US", {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 0,
                  })}h`
                )
              }
              context="Runtime across instances"
            />
          )}
        </div>
      </FramePanel>
    </Frame>
  );
}
