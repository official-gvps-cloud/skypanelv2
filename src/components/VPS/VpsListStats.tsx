import { Badge } from "@/components/reui/badge";
import { StatCard } from "@/components/shared/stat-card";
import { useWalletBalance } from "@/components/billing/useBillingData";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { walletRunway } from "@/lib/serviceRunway";
import type { VPSInstance } from "@/types/vps";

interface VpsListStatsProps {
  instances: VPSInstance[];
  filteredCount: number;
  totalMonthlySpend: number;
}

export function VpsListStats({
  instances,
  filteredCount,
  totalMonthlySpend,
}: VpsListStatsProps) {
  const { formatPrice } = useMoneyFormat();
  const wallet = useWalletBalance();
  const runningCount = instances.filter(
    (instance) => instance.status === "running",
  ).length;
  const hourlyBurn = instances
    .filter((instance) => instance.status === "running")
    .reduce((sum, instance) => sum + (instance.pricing?.hourly ?? 0), 0);
  const runway = walletRunway(wallet.data ?? 0, hourlyBurn);

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <StatCard
        title="Instances"
        value={String(instances.length)}
        context={
          <Badge
            variant={runningCount > 0 ? "success-light" : "secondary"}
            className="font-normal"
          >
            <span className="tabular-nums font-medium">{runningCount}</span>
            {" "}
            running
          </Badge>
        }
      />
      <StatCard
        title="Monthly Spend"
        value={formatPrice(totalMonthlySpend)}
        context="Estimated total across all instances"
      />
      <StatCard
        title="Wallet runway"
        value={runway.compact}
        context={runway.text}
      />
      <StatCard
        title="Filtered"
        value={String(filteredCount)}
        context={
          <>
            of{" "}
            <span className="text-foreground font-medium tabular-nums">
              {instances.length}
            </span>{" "}
            instance{instances.length === 1 ? "" : "s"} shown
          </>
        }
      />
    </div>
  );
}
