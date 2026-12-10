import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
  type RowSelectionState,
} from "@tanstack/react-table";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CopyIcon,
  EyeIcon,
  MoreHorizontal,
  PlayIcon,
  PowerIcon,
  RefreshCwIcon,
  Trash2,
} from "lucide-react";
import { Link } from "react-router-dom";

import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import {
  DataGridPagination,
} from "@/components/data-grid/data-grid-pagination";
import {
  DataGridTable,
  DataGridTableRowSelect,
  DataGridTableRowSelectAll,
} from "@/components/data-grid/data-grid-table";
import {
  Frame,
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Status } from "@/components/ui/status";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { VPSInstance } from "@/types/vps";
import type { Dispatch, SetStateAction } from "react";
import { formatGigabytes } from "@/lib/formatters";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";

interface RegionShape {
  id: string;
  label: string;
}

interface VpsInstancesTableProps {
  instances: VPSInstance[];
  isLoading?: boolean;
  allowedRegions: RegionShape[];
  onAction: (instanceId: string, action: "boot" | "shutdown" | "reboot" | "delete") => void;
  onCopy: (value: string) => void;
  onSelectionChange?: (selectedInstances: VPSInstance[]) => void;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: Dispatch<SetStateAction<RowSelectionState>>;
}

const statusLabel = (status: VPSInstance["status"]): string => {
  switch (status) {
    case "running":
      return "Running";
    case "stopped":
      return "Stopped";
    case "provisioning":
      return "Provisioning";
    case "rebooting":
      return "Rebooting";
    case "error":
      return "Error";
    case "restoring":
      return "Restoring";
    case "backing_up":
      return "Backing Up";
    default:
      return status;
  }
};

const formatInstanceSize = (megabytes: number | null | undefined): string =>
  formatGigabytes(megabytes, { fallback: "0 GB" });

const formatDate = (date: string): string =>
  new Date(date).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const getStatusVariant = (status: VPSInstance["status"]) => {
  switch (status) {
    case "running":
      return "running";
    case "stopped":
      return "stopped";
    case "provisioning":
      return "provisioning";
    case "rebooting":
      return "rebooting";
    case "error":
      return "error";
    case "restoring":
      return "loading";
    case "backing_up":
      return "loading";
    default:
      return "offline";
  }
};

const clampPercent = (value: number | null | undefined): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  if (value < 0) return 0;
  if (value > 100) return 100;
  return value;
};

const getProgressValue = (instance: VPSInstance) => {
  const providerPercent = clampPercent(instance.progress?.percent ?? null);
  if (providerPercent !== null) {
    if (providerPercent >= 100 && (instance.status === "running" || instance.status === "stopped")) {
      return null;
    }
    return providerPercent;
  }

  if (instance.status === "provisioning") {
    if (instance.created) {
      const createdTime = new Date(instance.created).getTime();
      if (!Number.isNaN(createdTime)) {
        const now = Date.now();
        const elapsed = now - createdTime;
        const estimatedTotal = 5 * 60 * 1000; // 5 minutes fallback heuristic
        return Math.min(90, (elapsed / estimatedTotal) * 100);
      }
    }
    return 25;
  }
  if (instance.status === "rebooting") return 60;
  if (instance.status === "restoring") return 40;
  if (instance.status === "backing_up") return 70;
  return null;
};

function DetailItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 min-w-0">
      <p className="text-muted-foreground text-xs">{label}</p>
      <div className="text-foreground text-sm font-medium truncate">{children}</div>
    </div>
  );
}

function VpsInstanceExpansion({
  instance,
  regionLabel,
}: {
  instance: VPSInstance;
  regionLabel: string;
}) {
  const { formatPrice, formatPriceHourly } = useMoneyFormat();
  const progressValue = getProgressValue(instance);
  const providerMessage =
    typeof instance.progress?.message === "string" ? instance.progress.message.trim() : "";
  const progressLabel =
    providerMessage.length > 0 ? providerMessage : statusLabel(instance.status);

  return (
    <div className="bg-muted/20 px-4 py-3 sm:px-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <DetailItem label="Plan">{instance.planName ?? instance.type ?? "—"}</DetailItem>
        <DetailItem label="Region">{regionLabel}</DetailItem>
        <DetailItem label="IPv4">
          <span className="font-mono text-xs">{instance.ipv4[0] ?? "—"}</span>
        </DetailItem>
        <DetailItem label="IPv6">
          <span className="font-mono text-xs">{instance.ipv6 || "—"}</span>
        </DetailItem>
        <DetailItem label="CPU">{instance.specs.vcpus} vCPU</DetailItem>
        <DetailItem label="Memory">{formatInstanceSize(instance.specs.memory)}</DetailItem>
        <DetailItem label="Storage">{formatInstanceSize(instance.specs.disk)}</DetailItem>
        <DetailItem label="Transfer">{formatInstanceSize(instance.specs.transfer)}</DetailItem>
        <DetailItem label="Hourly">{formatPriceHourly(instance.pricing.hourly)}</DetailItem>
        <DetailItem label="Monthly">{formatPrice(instance.pricing.monthly)}</DetailItem>
        <DetailItem label="Created">{formatDate(instance.created)}</DetailItem>
        <DetailItem label="Status">{statusLabel(instance.status)}</DetailItem>
      </div>
      {progressValue !== null && (
        <div className="mt-3 space-y-1.5 max-w-md">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{progressLabel}</span>
            <span>{Math.round(progressValue)}%</span>
          </div>
          <Progress value={progressValue} className="h-1.5" />
        </div>
      )}
      <div className="mt-3">
        <Button
          size="sm"
          variant="outline"
          asChild
        >
          <Link to={`/vps/${instance.id}`}>
            <EyeIcon className="size-3.5" aria-hidden="true" />
            View details
          </Link>
        </Button>
      </div>
    </div>
  );
}

export function VpsInstancesTable({
  instances,
  isLoading,
  allowedRegions,
  onAction,
  onCopy,
  onSelectionChange,
  rowSelection,
  onRowSelectionChange,
}: VpsInstancesTableProps) {
  const { formatPrice, formatPriceHourly } = useMoneyFormat();
  const [expanded, setExpanded] = useState<ExpandedState>({});

  const regionLookup = useMemo(() => {
    const map = new Map<string, string>();
    allowedRegions.forEach((region) => {
      map.set(region.id, region.label || region.id);
    });
    return map;
  }, [allowedRegions]);

  const columns = useMemo<ColumnDef<VPSInstance>[]>(
    () => [
      {
        id: "select",
        header: () => <DataGridTableRowSelectAll />,
        cell: ({ row }) => <DataGridTableRowSelect row={row} />,
        enableSorting: false,
        enableHiding: false,
        size: 48,
        meta: {
          className: "w-12 min-w-[48px]",
        },
      },
      {
        id: "expand",
        header: () => null,
        cell: ({ row }) =>
          row.getCanExpand() ? (
            <Button
              size="icon-xs"
              variant="ghost"
              className="size-6 text-muted-foreground hover:bg-transparent"
              onClick={(e) => {
                e.stopPropagation();
                row.getToggleExpandedHandler()();
              }}
              aria-label={
                row.getIsExpanded()
                  ? `Collapse details for ${row.original.label}`
                  : `Expand details for ${row.original.label}`
              }
            >
              {row.getIsExpanded() ? (
                <ChevronUpIcon className="size-4" aria-hidden="true" />
              ) : (
                <ChevronDownIcon className="size-4" aria-hidden="true" />
              )}
            </Button>
          ) : null,
        size: 36,
        enableSorting: false,
        enableHiding: false,
        enableResizing: false,
        meta: {
          expandedContent: (row) => {
            const regionLabel =
              row.regionLabel || regionLookup.get(row.region) || row.region;
            return <VpsInstanceExpansion instance={row} regionLabel={regionLabel} />;
          },
          className: "w-9 min-w-[36px]",
        },
      },
      {
        accessorKey: "label",
        header: ({ column }) => (
          <DataGridColumnHeader title="Server" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => {
          const instance = row.original;
          const regionLabel =
            instance.regionLabel || regionLookup.get(instance.region) || instance.region;
          const progressValue = getProgressValue(instance);
          const providerMessage = typeof instance.progress?.message === "string" ? instance.progress.message.trim() : "";
          const progressLabel = providerMessage.length > 0 ? providerMessage : statusLabel(instance.status);
          const showPing = ["running", "provisioning", "rebooting", "restoring", "backing_up"].includes(instance.status);
          
          return (
            <div className="space-y-2 min-w-[200px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground text-sm sm:text-base truncate max-w-[150px] sm:max-w-none">
                  {instance.label}
                </span>
                <Status 
                  variant={getStatusVariant(instance.status)}
                  label={statusLabel(instance.status)}
                  showPing={showPing}
                  animated={instance.status === "provisioning"}
                />
              </div>
              {progressValue !== null && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{progressLabel}</span>
                    <span>{Math.round(progressValue)}%</span>
                  </div>
                  <Progress value={progressValue} className="h-1.5" />
                </div>
              )}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {instance.planName && <span className="font-medium text-foreground/80">{instance.planName}</span>}
                {instance.ipv4[0] && <span className="font-mono text-xs">{instance.ipv4[0]}</span>}
                <span className="text-xs">{regionLabel}</span>
              </div>
            </div>
          );
        },
        meta: {
          className: "sticky left-0 bg-card z-10 min-w-[200px] border-r border-border",
          skeleton: <div className="h-4 w-32 rounded-md bg-muted/60" />,
        },
      },
      {
        id: "specs",
        header: "Resources",
        cell: ({ row }) => {
          const instance = row.original;
          return (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs min-w-[160px]">
              <div>
                <div className="text-muted-foreground text-xs">CPU</div>
                <div className="font-medium text-foreground text-xs">{instance.specs.vcpus} vCPU</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Memory</div>
                <div className="font-medium text-foreground text-xs">{formatInstanceSize(instance.specs.memory)}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Storage</div>
                <div className="font-medium text-foreground text-xs">{formatInstanceSize(instance.specs.disk)}</div>
              </div>
              <div>
                <div className="text-muted-foreground text-xs">Transfer</div>
                <div className="font-medium text-foreground text-xs">{formatInstanceSize(instance.specs.transfer)}</div>
              </div>
            </div>
          );
        },
        meta: {
          className: "min-w-[160px]",
          skeleton: <div className="h-4 w-24 rounded-md bg-muted/60" />,
        },
      },
      {
        id: "pricing",
        header: "Billing",
        cell: ({ row }) => {
          const { pricing } = row.original;
          return (
            <div className="space-y-1 text-xs min-w-[100px]">
              <div className="text-muted-foreground text-xs">Hourly</div>
              <div className="font-medium text-foreground text-xs">{formatPriceHourly(pricing.hourly)}</div>
              <div className="text-muted-foreground text-xs">Monthly est.</div>
              <div className="font-medium text-foreground text-xs">{formatPrice(pricing.monthly)}</div>
              <p className="text-[10px] text-muted-foreground">Billed from wallet</p>
            </div>
          );
        },
        meta: {
          className: "min-w-[100px]",
          skeleton: <div className="h-4 w-16 rounded-md bg-muted/60" />,
        },
      },
      {
        accessorKey: "created",
        header: ({ column }) => (
          <DataGridColumnHeader title="Created" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <div className="text-xs text-muted-foreground min-w-[100px]">
            {formatDate(row.original.created)}
          </div>
        ),
        meta: {
          className: "min-w-[100px] hidden sm:table-cell",
          skeleton: <div className="h-4 w-20 rounded-md bg-muted/60" />,
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const instance = row.original;
          const isRunning = instance.status === "running";
          const isStopped = instance.status === "stopped";
          const isTransitioning =
            instance.status === "provisioning" ||
            instance.status === "rebooting" ||
            instance.status === "restoring" ||
            instance.status === "backing_up";

          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="touch-manipulation"
                    aria-label={`Actions for ${instance.label}`}
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel>Quick actions</DropdownMenuLabel>
                  {isRunning && (
                    <>
                      <DropdownMenuItem onClick={() => onAction(instance.id, "shutdown")}>
                        <PowerIcon aria-hidden="true" />
                        Stop
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => onAction(instance.id, "reboot")}>
                        <RefreshCwIcon aria-hidden="true" />
                        Reboot
                      </DropdownMenuItem>
                    </>
                  )}
                  {isStopped && (
                    <DropdownMenuItem
                      disabled={isTransitioning}
                      onClick={() => onAction(instance.id, "boot")}
                    >
                      <PlayIcon aria-hidden="true" />
                      Start
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem asChild>
                    <Link to={`/vps/${instance.id}`}>
                      <EyeIcon aria-hidden="true" />
                      View details
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => onCopy(instance.ipv4[0] ?? "")}>
                    <CopyIcon aria-hidden="true" />
                    Copy IPv4
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onCopy(instance.id)}>
                    <CopyIcon aria-hidden="true" />
                    Copy instance ID
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => onAction(instance.id, "delete")}
                  >
                    <Trash2 aria-hidden="true" />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
        size: 56,
        meta: {
          className: "w-14 min-w-[56px]",
          skeleton: <div className="h-7 w-7 rounded-md bg-muted/60 ml-auto" />,
        },
      },
    ],
    [onAction, onCopy, regionLookup, formatPrice, formatPriceHourly]
  );

  const table = useReactTable({
    data: instances,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    enableRowSelection: true,
    getRowCanExpand: () => true,
    state: {
      rowSelection: rowSelection ?? {},
      expanded,
    },
    onRowSelectionChange: onRowSelectionChange ?? (() => {}),
    onExpandedChange: setExpanded,
    getRowId: (row) => row.id,
  });

  // Keep the parent's `selectedInstances` (full row objects) in sync with
  // TanStack's rowSelection map. Fingerprint by id+status so background
  // refreshes only push parent state when selection membership or row
  // status actually changes (avoids thrash; keeps bulk actions accurate).
  const lastSelectionFingerprintRef = useRef<string>("");
  useEffect(() => {
    if (!onSelectionChange) return;
    const selected = table
      .getFilteredSelectedRowModel()
      .rows.map((r) => r.original);
    const fingerprint = selected
      .map((i) => `${i.id}:${i.status}`)
      .sort()
      .join("|");
    if (fingerprint === lastSelectionFingerprintRef.current) return;
    lastSelectionFingerprintRef.current = fingerprint;
    onSelectionChange(selected);
  }, [rowSelection, onSelectionChange, table, instances]);

  const handleMobileSelection = useCallback(
    (instanceId: string, checked: boolean) => {
      if (!onRowSelectionChange) return;
      onRowSelectionChange((prev) => {
        const next: RowSelectionState = { ...prev };
        if (checked) {
          next[instanceId] = true;
        } else {
          delete next[instanceId];
        }
        return next;
      });
    },
    [onRowSelectionChange]
  );

  const mobileCards = instances.map((instance) => {
    const progressValue = getProgressValue(instance);
    const providerMessage = typeof instance.progress?.message === "string" ? instance.progress.message.trim() : "";
    const progressLabel = providerMessage.length > 0 ? providerMessage : statusLabel(instance.status);
    const isTransitioning = ["provisioning", "rebooting", "restoring"].includes(instance.status);
    const isRunning = instance.status === "running";
    const isStopped = instance.status === "stopped";
    const regionLabel = instance.regionLabel || regionLookup.get(instance.region) || instance.region;

    return (
      <Fragment key={instance.id}>
        <Card className="border-l-2 border-l-primary/40 bg-card">
          <CardHeader className="space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="text-base font-semibold text-foreground">
                  {instance.label}
                </CardTitle>
                <CardDescription className="text-xs text-muted-foreground">
                  Created {formatDate(instance.created)}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  aria-label="Select instance"
                  checked={Boolean(rowSelection?.[instance.id])}
                  onCheckedChange={(value) => handleMobileSelection(instance.id, Boolean(value))}
                  className="mt-1"
                />
                <Status
                  variant={getStatusVariant(instance.status)}
                  label={statusLabel(instance.status)}
                  showPing={instance.status !== "stopped"}
                  animated={instance.status === "provisioning"}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
              {instance.ipv4[0] && (
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {instance.ipv4[0]}
                </Badge>
              )}
              {regionLabel && (
                <Badge variant="outline" className="text-[11px]">
                  {regionLabel}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {progressValue !== null && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{progressLabel}</span>
                  <span>{Math.round(progressValue)}%</span>
                </div>
                <Progress value={progressValue} className="h-1.5" />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <p className="text-muted-foreground">CPU</p>
                <p className="font-medium text-foreground">{instance.specs.vcpus} vCPU</p>
              </div>
              <div className="space-y-1">
                <p className="text-muted-foreground">Memory</p>
                <p className="font-medium text-foreground">{formatInstanceSize(instance.specs.memory)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-muted-foreground">Storage</p>
                <p className="font-medium text-foreground">{formatInstanceSize(instance.specs.disk)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-muted-foreground">Transfer</p>
                <p className="font-medium text-foreground">{formatInstanceSize(instance.specs.transfer)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <p className="text-muted-foreground">Hourly</p>
                <p className="font-medium text-foreground">{formatPriceHourly(instance.pricing.hourly)}</p>
              </div>
              <div className="space-y-1">
                <p className="text-muted-foreground">Monthly est.</p>
                <p className="font-medium text-foreground">{formatPrice(instance.pricing.monthly)}</p>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">Billed hourly from the organization wallet</p>
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2">
            <Button
              variant={isRunning ? "secondary" : "outline"}
              size="sm"
              className="flex-1"
              onClick={() => onAction(instance.id, isRunning ? "shutdown" : "boot")}
              disabled={isTransitioning}
            >
              {isRunning ? "Stop" : isStopped ? "Start" : "Action"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => onAction(instance.id, "reboot")}
              disabled={isTransitioning}
            >
              Reboot
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="flex-1"
              asChild
            >
              <Link to={`/vps/${instance.id}`}>Details</Link>
            </Button>
            <Button
              variant="destructive"
              size="sm"
              className="flex-1"
              onClick={() => onAction(instance.id, "delete")}
            >
              Delete
            </Button>
          </CardFooter>
        </Card>
      </Fragment>
    );
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:hidden">
        {mobileCards.length > 0 ? (
          mobileCards
        ) : (
          <Card className="border border-dashed border-border bg-card">
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No VPS instances found.
            </CardContent>
          </Card>
        )}
      </div>
      <div className="hidden lg:block">
        <DataGrid
          table={table}
          recordCount={instances.length}
          isLoading={isLoading}
          loadingMode="skeleton"
          emptyMessage={
            <Empty className="bg-transparent py-10">
              <EmptyHeader>
                <EmptyTitle>No results found</EmptyTitle>
                <EmptyDescription>
                  No instances match your filters. Try adjusting your search
                  terms.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          }
          tableLayout={{
            dense: true,
            rowBorder: true,
            headerBackground: true,
            headerSticky: true,
            width: "auto" as const,
          }}
          tableClassNames={{
            header: "text-muted-foreground font-mono text-xs uppercase tracking-wide",
            body: "font-mono text-sm",
          }}
        >
          {/* Table shell adapted from @reui c-data-grid-23 (grid in Frame) */}
          <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
            <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
              <FrameTitle>Instances</FrameTitle>
              <Badge variant="secondary" className="tabular-nums">
                {instances.length}
              </Badge>
            </FrameHeader>
            <FramePanel className="p-0 shadow-none">
              <DataGridScrollArea>
                <DataGridTable />
              </DataGridScrollArea>
            </FramePanel>
            <FrameFooter className="py-1.5 pr-2 pl-2.5">
              <DataGridPagination sizes={[10, 20, 50]} />
            </FrameFooter>
          </Frame>
        </DataGrid>
      </div>
    </div>
  );
}
