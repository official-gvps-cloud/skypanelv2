import { Activity, ShieldAlert, ShieldCheck, UserRound } from "lucide-react";
import { MetricCell } from "@/components/shared/metric-cell";
import { formatNumber, formatPercentage } from "@/components/admin/rate-limit-monitoring/utils";
import type { RateLimitHealthResponse, RateLimitMetrics } from "@/components/admin/rate-limit-monitoring/types";
import { cn } from "@/lib/utils";

interface SecurityMetricsRailProps {
  health: RateLimitHealthResponse | null;
  metrics: RateLimitMetrics | null;
  overridesCount: number;
  fraudToday: number;
  fraudRegistration: number;
  fraudPayment: number;
  lastUpdated: Date | null;
  loading: boolean;
  className?: string;
}

export function SecurityMetricsRail({
  health,
  metrics,
  overridesCount,
  fraudToday,
  fraudRegistration,
  fraudPayment,
  lastUpdated,
  loading,
  className,
}: SecurityMetricsRailProps) {
  const hitRate = metrics?.rateLimitHitRate ?? 0;
  const healthStatus = health?.status ?? (loading ? "loading" : "—");

  return (
    <div
      className={cn(
        "grid grid-cols-2 divide-x divide-y divide-border border border-border bg-card/30 md:grid-cols-4 md:divide-y-0",
        className,
      )}
    >
      <MetricCell
        title="System"
        value={healthStatus}
        context={lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : "Waiting for telemetry"}
        icon={<ShieldCheck />}
        status={
          health?.status === "healthy"
            ? "success"
            : health?.status === "error"
              ? "warning"
              : undefined
        }
        className="border-l-2 border-l-primary/40"
      />
      <MetricCell
        title="Rate hit"
        value={loading && !metrics ? "…" : formatPercentage(hitRate)}
        context={`${formatNumber(metrics?.rateLimitedRequests ?? 0)} blocked of ${formatNumber(metrics?.totalRequests ?? 0)} requests`}
        icon={<Activity />}
        status={hitRate > 10 ? "warning" : undefined}
        className="border-l-2 border-l-primary/40 md:border-l-0"
      />
      <MetricCell
        title="Account overrides"
        value={formatNumber(overridesCount)}
        context="Authenticated users with custom budgets"
        icon={<UserRound />}
        className="border-l-2 border-l-primary/40 md:border-l-0"
      />
      <MetricCell
        title="FraudLabsPro"
        value={loading && fraudToday === 0 ? "…" : formatNumber(fraudToday)}
        context={`${formatNumber(fraudRegistration)} registrations, ${formatNumber(fraudPayment)} funding today`}
        icon={<ShieldAlert />}
        className="border-l-2 border-l-primary/40 md:border-l-0"
      />
    </div>
  );
}
