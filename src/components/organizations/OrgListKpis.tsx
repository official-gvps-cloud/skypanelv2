/**
 * KPI strip for /organizations — ReUI Frame metric cells
 * (same density language as BillingStatCards / @reui c-card-15).
 */

import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  Frame,
  FramePanel,
} from "@/components/shared/frame";
import { cn } from "@/lib/utils";

export interface OrgListKpiStats {
  organizations: number;
  vpsInstances: number;
  tickets: number;
  sshKeys: number;
  hosting: number;
  platform: number;
  members: number;
}

interface OrgListKpisProps {
  stats: OrgListKpiStats;
  vpsEnabled: boolean;
  hostingEnabled: boolean;
  platformEnabled?: boolean;
  loading?: boolean;
}

function MetricCell({
  title,
  value,
  context,
  className,
}: {
  title: string;
  value: React.ReactNode;
  context: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 flex-col gap-2.5 px-4 py-3",
        className,
      )}
    >
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      <div className="space-y-2.5">
        <div className="text-2xl font-medium tracking-tight tabular-nums text-foreground">
          {value}
        </div>
        <Separator />
        <div className="text-xs text-muted-foreground">{context}</div>
      </div>
    </div>
  );
}

export function OrgListKpis({
  stats,
  vpsEnabled,
  hostingEnabled,
  platformEnabled = false,
  loading = false,
}: OrgListKpisProps) {
  const cellCount =
    3 + (vpsEnabled ? 1 : 0) + (vpsEnabled ? 1 : 0) + (hostingEnabled ? 1 : 0) + (platformEnabled ? 1 : 0);

  const val = (n: number) =>
    loading ? <Skeleton className="h-8 w-16" /> : String(n);

  return (
    <Frame className="w-full border-l-2 border-l-primary/40" dense>
      <FramePanel className="p-0 shadow-none">
        <div
          className={cn(
            "grid divide-y divide-border sm:divide-y-0 sm:divide-x",
            cellCount <= 3 && "sm:grid-cols-3",
            cellCount === 4 && "sm:grid-cols-2 lg:grid-cols-4",
            cellCount === 5 && "sm:grid-cols-2 lg:grid-cols-5",
            cellCount >= 6 && "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6",
          )}
        >
          <MetricCell
            title="Organizations"
            value={val(stats.organizations)}
            context="Active memberships"
          />
          {vpsEnabled && (
            <MetricCell
              title="VPS Instances"
              value={val(stats.vpsInstances)}
              context="Across all organizations"
            />
          )}
          <MetricCell
            title="Open Tickets"
            value={val(stats.tickets)}
            context="Open and in progress"
          />
          {vpsEnabled && (
            <MetricCell
              title="SSH Keys"
              value={val(stats.sshKeys)}
              context="Shared across organizations"
            />
          )}
          {hostingEnabled && (
            <MetricCell
              title="Web Hosting"
              value={val(stats.hosting)}
              context="Active Enhance subscriptions"
            />
          )}
          {platformEnabled && (
            <MetricCell
              title="App Platform"
              value={val(stats.platform || 0)}
              context="Servers across organizations"
            />
          )}
          <MetricCell
            title="Team Members"
            value={val(stats.members)}
            context="Total across organizations"
          />
        </div>
      </FramePanel>
    </Frame>
  );
}
