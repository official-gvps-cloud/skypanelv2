/**
 * OrganizationEgressSection — Frame KPIs + dense DataGrids for egress tab.
 */

import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Database,
  RefreshCw,
  ShoppingCart,
} from "lucide-react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { Badge } from "@/components/reui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import {
  DataGrid,
  DataGridContainer,
} from "@/components/data-grid/data-grid";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import {
  createEgressServerColumns,
  createEgressCycleColumns,
  createCreditPurchaseColumns,
} from "@/components/organizations/columns";
import { cn } from "@/lib/utils";
import type { BillingSummary } from "@/services/paymentService";
import type {
  OrganizationEgressOverview,
  OrganizationResources,
} from "@/types/organizations";

interface EgressCredits {
  creditsGb: number;
  warning: boolean;
  purchaseHistory: any[];
}

export interface OrganizationEgressSectionProps {
  organizationId: string;
  organizationName: string;
  memberCount: number;
  egressOverview: OrganizationEgressOverview | null;
  egressLoading: boolean;
  egressMonth: string;
  setEgressMonth: (month: string) => void;
  onReloadEgress: () => void;
  egressCredits: EgressCredits | null;
  creditsLoading: boolean;
  billingSummary: BillingSummary | null;
  resources: OrganizationResources | null;
}

const denseTableLayout = {
  dense: true,
  rowBorder: true,
  headerBackground: true,
  width: "auto" as const,
} as const;

const denseTableClassNames = {
  header: "text-muted-foreground font-mono text-xs uppercase tracking-wide",
  body: "text-sm",
} as const;

const getStatusBadgeVariant = (status: string) =>
  status === "billed" ? ("default" as const) : ("secondary" as const);

function MetricCell({
  title,
  value,
  context,
}: {
  title: string;
  value: React.ReactNode;
  context: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2.5 px-4 py-3">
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

export const OrganizationEgressSection: React.FC<
  OrganizationEgressSectionProps
> = ({
  organizationId,
  organizationName,
  egressOverview,
  egressLoading,
  egressMonth,
  setEgressMonth,
  onReloadEgress,
  egressCredits,
  creditsLoading,
  resources,
}) => {
  const navigate = useNavigate();

  return (
    <div className="space-y-6">
      <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
        <FrameHeader className="bg-card">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                Transfer
              </p>
              <FrameTitle>Egress Billing Overview</FrameTitle>
              <FrameDescription>
                Monthly egress usage and overage charges for {organizationName}
              </FrameDescription>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="month"
                value={egressMonth}
                onChange={(e) => setEgressMonth(e.target.value)}
                className="w-40"
                aria-label="Egress month"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={onReloadEgress}
                disabled={egressLoading}
              >
                <RefreshCw
                  className={cn("size-4", egressLoading && "animate-spin")}
                />
              </Button>
            </div>
          </div>
        </FrameHeader>

        <FramePanel className="space-y-6 p-0 shadow-none sm:p-0">
          {egressLoading ? (
            <div className="space-y-4 p-4">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : egressOverview ? (
            <div className="space-y-0">
              <div className="grid divide-y divide-border border-b border-border sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
                <MetricCell
                  title="Total Usage"
                  value={`${egressOverview.projectedTotals.totalMeasuredUsageGb.toFixed(4)} GB`}
                  context="Measured transfer"
                />
                <MetricCell
                  title="Billable"
                  value={`${egressOverview.projectedTotals.totalBillableGb.toFixed(4)} GB`}
                  context="After pool coverage"
                />
                <MetricCell
                  title="Projected Cost"
                  value={`$${egressOverview.projectedTotals.totalAmount.toFixed(6)}`}
                  context="Estimated overage"
                />
                <MetricCell
                  title="Active Pools"
                  value={`${egressOverview.projectedTotals.activePoolCount}`}
                  context="Coverage pools"
                />
              </div>

              {egressOverview.servers.length > 0 && (
                <div className="border-b border-border p-4">
                  <EgressDataGrid
                    title="Server Breakdown"
                    data={egressOverview.servers}
                    columnFactory={createEgressServerColumns}
                  />
                </div>
              )}

              {egressOverview.recentCycles.length > 0 && (
                <div className="p-4">
                  <EgressDataGrid
                    title="Recent Billing Cycles"
                    data={egressOverview.recentCycles.slice(0, 12)}
                    columnFactory={createEgressCycleColumns}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="p-4">
              <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-12 ring-1 ring-foreground/10">
                <EmptyHeader>
                  <EmptyMedia>
                    <IconStack aria-hidden className="h-20 w-18 text-primary">
                      <Database className="size-5 text-primary" />
                    </IconStack>
                  </EmptyMedia>
                  <EmptyTitle>No egress data</EmptyTitle>
                  <EmptyDescription>
                    No egress data available for the selected month.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          )}
        </FramePanel>
      </Frame>

      {resources?.permissions.egress_view && (
        <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
          <FrameHeader className="bg-card">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Credits
                </p>
                <FrameTitle className="flex items-center gap-2">
                  <Database className="size-4 text-primary" />
                  Egress Credits
                </FrameTitle>
                <FrameDescription>
                  Pre-paid credits for network transfer overages
                </FrameDescription>
              </div>
              {resources?.permissions.egress_manage && (
                <Button
                  size="sm"
                  onClick={() =>
                    navigate("/egress-credits", {
                      state: { organizationId },
                    })
                  }
                  disabled={creditsLoading}
                >
                  <ShoppingCart className="mr-2 size-4" />
                  Purchase Credits
                </Button>
              )}
            </div>
          </FrameHeader>

          <FramePanel className="space-y-4 p-4 shadow-none sm:p-5">
            {creditsLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : egressCredits ? (
              <>
                <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                      Available credits
                    </p>
                    <p className="mt-1 text-2xl font-medium tabular-nums tracking-tight">
                      {egressCredits.creditsGb.toFixed(2)} GB
                    </p>
                  </div>
                  {egressCredits.warning && (
                    <Badge
                      variant="outline"
                      className="border-amber-500 text-amber-700 dark:text-amber-400"
                    >
                      <AlertTriangle className="mr-1 size-3" />
                      Low Balance
                    </Badge>
                  )}
                </div>

                {egressCredits.warning && (
                  <Alert variant="warning">
                    <AlertTriangle />
                    <AlertTitle>Low egress credit balance</AlertTitle>
                    <AlertDescription>
                      Purchase more credits to avoid overage charges for{" "}
                      {organizationName}.
                    </AlertDescription>
                  </Alert>
                )}

                <p className="text-sm text-muted-foreground">
                  <strong className="text-foreground">Shared pool:</strong>{" "}
                  Credits are shared across all members of {organizationName}.
                  Any member can view usage; members with manage permission can
                  purchase more.
                </p>

                {egressCredits.purchaseHistory.length > 0 && (
                  <CreditHistoryGrid history={egressCredits.purchaseHistory} />
                )}
              </>
            ) : (
              <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-12 ring-1 ring-foreground/10">
                <EmptyHeader>
                  <EmptyMedia>
                    <IconStack aria-hidden className="h-20 w-18 text-primary">
                      <ShoppingCart className="size-5 text-primary" />
                    </IconStack>
                  </EmptyMedia>
                  <EmptyTitle>No credit data</EmptyTitle>
                  <EmptyDescription>
                    Purchase credits to get started with prepaid egress transfer.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </FramePanel>
        </Frame>
      )}
    </div>
  );
};

const EgressDataGrid: React.FC<{
  title: string;
  data: any[];
  columnFactory: (getStatusBadgeVariant: (status: string) => any) => any[];
}> = ({ title, data, columnFactory }) => {
  const columns = useMemo(
    () => columnFactory(getStatusBadgeVariant),
    [columnFactory],
  );

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  const showPagination = data.length > 10;

  return (
    <div className="space-y-2">
      <h4 className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
        {title}
      </h4>
      <DataGrid
        table={table}
        recordCount={data.length}
        tableLayout={denseTableLayout}
        tableClassNames={denseTableClassNames}
        emptyMessage="No data"
      >
        <DataGridContainer>
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGridContainer>
        {showPagination && <DataGridPagination sizes={[10, 20, 50]} />}
      </DataGrid>
    </div>
  );
};

const CreditHistoryGrid: React.FC<{ history: any[] }> = ({ history }) => {
  const columns = useMemo(() => createCreditPurchaseColumns(), []);
  const table = useReactTable({
    data: history,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 5 } },
  });

  return (
    <div className="space-y-2">
      <h4 className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
        Recent Purchases
      </h4>
      <DataGrid
        table={table}
        recordCount={history.length}
        tableLayout={denseTableLayout}
        tableClassNames={denseTableClassNames}
        emptyMessage="No purchases yet"
      >
        <DataGridContainer>
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGridContainer>
      </DataGrid>
    </div>
  );
};
