/**
 * "Volumes" tab on /billing — block-storage pricing + active volumes +
 * recent charges. Only mounted when vpsEnabled is true.
 *
 * The pricing block uses StatCards; the two tables use the ReUI DataGrid
 * (TanStack-backed) via BillingVolumesTable.tsx — matches the grid already
 * used by HostingServicesTable so the billing surface reads as the same
 * component family (sortable columns, sticky header, skeleton loading).
 */

import { RefreshCw } from "lucide-react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/shared/stat-card";
import { TerminalPanel } from "@/components/terminal";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { useVolumesBilling } from "./useBillingData";
import { ActiveVolumesGrid, VolumeChargesGrid } from "./BillingVolumesTable";

export function BillingVolumesTab() {
  const { formatLedgerHourly } = useMoneyFormat();
  const fmt = (v: number | null | undefined) =>
    formatLedgerHourly(v ?? 0, { absolute: true });
  const { data, isLoading, isFetching, refetch } = useVolumesBilling(true);

  const pricing = data?.pricing;
  const volumes = data?.volumes ?? [];
  const charges = data?.charges ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-row items-center justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Block Storage Volumes</h3>
          <p className="text-xs text-muted-foreground">
            Hourly billing for VPS volumes, charged to the org wallet.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          <RefreshCw className={isFetching ? "size-4 animate-spin" : "size-4"} />
          Refresh
        </Button>
      </div>

      {/* PRICING — StatCard grid */}
      <TerminalPanel title="Current Pricing" bodyClassName="p-4 md:p-6">
        {isLoading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : !pricing ? (
          <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-10 ring-1 ring-foreground/10">
            <EmptyHeader>
              <EmptyTitle>Pricing unavailable</EmptyTitle>
              <EmptyDescription>
                Volume pricing is currently unavailable.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <StatCard
              title="Per GB / month"
              value={fmt(pricing.per_gb_month)}
              context="Monthly equivalent rate"
            />
            <StatCard
              title="Per GB / hour"
              value={fmt(pricing.per_gb_hour)}
              context="Hourly billable rate"
            />
            <StatCard
              title="Status"
              value={
                <span className="inline-flex items-center gap-2">
                  {pricing.is_active ? "Active" : "Disabled"}
                  <span className="text-xs text-muted-foreground">
                    {pricing.min_size_gb}–{pricing.max_size_gb} GB
                  </span>
                </span>
              }
              context="Size range per volume"
            />
          </div>
        )}
      </TerminalPanel>

      {/* ACTIVE VOLUMES — ReUI DataGrid */}
      <TerminalPanel title="Active Volumes" bodyClassName="p-4 md:p-6">
        <p className="mb-4 text-xs text-muted-foreground">
          Costs are derived from current size and the pricing above. Click a row to manage.
        </p>
        <ActiveVolumesGrid volumes={volumes} isLoading={isLoading} />
      </TerminalPanel>

      {/* RECENT CHARGES — ReUI DataGrid */}
      <TerminalPanel title="Recent Volume Charges" bodyClassName="p-4 md:p-6">
        <p className="mb-4 text-xs text-muted-foreground">
          Last 50 ledger rows from the hourly billing cycle.
        </p>
        <VolumeChargesGrid charges={charges} isLoading={isLoading} />
      </TerminalPanel>
    </div>
  );
}
