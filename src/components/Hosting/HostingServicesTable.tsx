import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
  type SortingState,
} from "@tanstack/react-table";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  ExternalLink,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import { Link } from "react-router-dom";

import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Pagination from "@/components/ui/Pagination";
import { HostingServiceExpansion } from "./HostingServiceExpansion";
import { CycleRemaining } from "@/components/services/RemainingIndicator";
import { isUnconvertedHostingTrial } from "@/hooks/useHosting";
import { classifyHostingCard } from "@/lib/hostingSubscriptionStatus";

export interface HostingService {
  id: string;
  domain: string | null;
  status: "active" | "suspended" | "cancelled" | "error" | "provisioning" | string;
  primary_ip: string | null;
  next_billing_at: string | null;
  created_at: string;
  cancelled_at: string | null;
  plan_id: string | null;
  plan_name: string | null;
  service_type: string | null;
  price_monthly: number | null;
  enhance_plan_id: string | null;
  is_reseller_plan?: boolean;
  trial_ends_at?: string | null;
  trial_converted_at?: string | null;
  error_reason?: string | null;
  display_status?: string | null;
  status_label?: string | null;
  is_ended?: boolean;
}

interface HostingServicesTableProps {
  services: HostingService[];
  isLoading?: boolean;
  totalFiltered: number;
  currentPage: number;
  itemsPerPage: number;
  onPageChange: (page: number) => void;
  onCancel: (id: string) => void;
  cancellingId: string | null;
}

const renderStatusCell = (service: HostingService) => {
  const classified = classifyHostingCard(service);
  switch (classified.kind) {
    case "active":
      return <Status variant="running" label={classified.label} showPing size="sm" />;
    case "suspended":
      return <Status variant="stopped" label={classified.label} size="sm" />;
    case "error":
      return (
        <div className="space-y-0.5">
          <Status variant="error" label={classified.label} size="sm" />
          {classified.errorReason ? (
            <p className="max-w-48 truncate text-[11px] text-destructive">{classified.errorReason}</p>
          ) : null}
        </div>
      );
    case "provisioning":
      return <Status variant="provisioning" label={classified.label} animated size="sm" />;
    case "cancelled":
      return <Status variant="offline" label={classified.label} size="sm" />;
    default:
      return <Status variant="stopped" label={classified.label} size="sm" />;
  }
};

function HostingActionsCell({
  service,
  onRequestCancel,
  cancellingId,
}: {
  service: HostingService;
  onRequestCancel: (service: HostingService) => void;
  cancellingId: string | null;
}) {
  const isActive = service.status === "active";
  const isCancelling = cancellingId === service.id;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="touch-manipulation"
          aria-label={`Actions for ${service.domain ?? service.id}`}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Actions</DropdownMenuLabel>
        {isActive ? (
          <>
            <DropdownMenuItem asChild>
              <Link to={`/hosting/${service.id}`}>
                <ExternalLink aria-hidden="true" />
                Open subscription
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              disabled={isCancelling}
              onClick={() => onRequestCancel(service)}
            >
              <Trash2 aria-hidden="true" />
              {isCancelling ? "Cancelling…" : "Cancel subscription"}
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem disabled>
            {classifyHostingCard(service).label}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function HostingServicesTable({
  services,
  isLoading,
  totalFiltered,
  currentPage,
  itemsPerPage,
  onPageChange,
  onCancel,
  cancellingId,
}: HostingServicesTableProps) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [cancelTarget, setCancelTarget] = useState<HostingService | null>(null);

  const columns = useMemo<ColumnDef<HostingService>[]>(
    () => [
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
                  ? `Collapse details for ${row.original.domain ?? row.original.id}`
                  : `Expand details for ${row.original.domain ?? row.original.id}`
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
          expandedContent: (row) => <HostingServiceExpansion service={row} />,
          className: "w-9 min-w-[36px]",
        },
      },
      {
        accessorKey: "domain",
        id: "domain",
        header: ({ column }) => (
          <DataGridColumnHeader title="Domain" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => {
          const service = row.original;
          const isActive = service.status === "active";
          return (
            <div className={isActive ? undefined : "opacity-60"}>
              {service.domain ? (
                <span className="font-medium text-foreground">{service.domain}</span>
              ) : (
                <span className="text-muted-foreground italic">No domain</span>
              )}
            </div>
          );
        },
        meta: {
          autoSize: true,
          skeleton: <div className="h-4 w-32 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "plan_name",
        id: "plan",
        header: ({ column }) => (
          <DataGridColumnHeader title="Plan" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => {
          const service = row.original;
          const isResellerPlan = service.is_reseller_plan === true;
          return (
            <div className="flex items-center gap-2">
              <span>
                {service.plan_name ?? (
                  <span className="text-muted-foreground italic">Unknown plan</span>
                )}
              </span>
              {isResellerPlan && <Badge variant="secondary">Reseller</Badge>}
            </div>
          );
        },
        meta: {
          skeleton: <div className="h-4 w-24 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "status",
        id: "status",
        header: ({ column }) => (
          <DataGridColumnHeader title="Status" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            {renderStatusCell(row.original)}
            {isUnconvertedHostingTrial(row.original) && (
              <Badge variant="secondary">Trial</Badge>
            )}
          </div>
        ),
        meta: {
          skeleton: <div className="h-5 w-16 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "primary_ip",
        id: "primary_ip",
        header: ({ column }) => (
          <DataGridColumnHeader title="Primary IP" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) =>
          row.original.primary_ip ? (
            <code className="font-mono text-xs bg-muted/60 px-2 py-0.5 rounded border border-border/40 text-foreground">
              {row.original.primary_ip}
            </code>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
        meta: {
          skeleton: <div className="h-4 w-28 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "next_billing_at",
        id: "next_billing_at",
        header: ({ column }) => (
          <DataGridColumnHeader title="Next Billing" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => {
          const inTrial = isUnconvertedHostingTrial(row.original);
          const classified = classifyHostingCard(row.original);
          const dateValue = inTrial ? row.original.trial_ends_at : row.original.next_billing_at;
          if (!classified.showRunway) {
            return (
              <div className="space-y-1">
                {classified.errorReason ? (
                  <p className="text-xs text-destructive">{classified.errorReason}</p>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </div>
            );
          }
          return (
            <div className="space-y-1">
              <CycleRemaining iso={dateValue} prefix={inTrial ? "Trial" : undefined} />
              {dateValue ? (
                <p className="text-[11px] text-muted-foreground">
                  {new Date(dateValue).toLocaleDateString()}
                </p>
              ) : null}
            </div>
          );
        },
        meta: {
          skeleton: <div className="h-4 w-24 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "created_at",
        id: "created_at",
        header: ({ column }) => (
          <DataGridColumnHeader title="Created" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {new Date(row.original.created_at).toLocaleDateString()}
          </span>
        ),
        meta: {
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div
            className="flex justify-end"
            onClick={(e) => e.stopPropagation()}
          >
            <HostingActionsCell
              service={row.original}
              onRequestCancel={setCancelTarget}
              cancellingId={cancellingId}
            />
          </div>
        ),
        size: 56,
        enableSorting: false,
        enableHiding: false,
        meta: {
          className: "w-14 min-w-[56px]",
          skeleton: <div className="h-7 w-7 rounded-sm bg-muted/60 ml-auto" />,
        },
      },
    ],
    [cancellingId]
  );

  const table = useReactTable({
    data: services,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (row) => row.id,
    getRowCanExpand: () => true,
    state: {
      sorting,
      expanded,
    },
    onSortingChange: setSorting,
    onExpandedChange: setExpanded,
  });

  return (
    <>
      <DataGrid
        table={table}
        recordCount={totalFiltered}
        isLoading={isLoading}
        loadingMode="skeleton"
        onRowClick={(service) => {
          setExpanded((prev) => {
            const current = typeof prev === "boolean" ? {} : prev;
            return { ...current, [service.id]: !current[service.id] };
          });
        }}
        emptyMessage={
          <Empty className="bg-transparent py-10">
            <EmptyHeader>
              <EmptyTitle>No results found</EmptyTitle>
              <EmptyDescription>
                No subscriptions match your filters. Try adjusting your search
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
          header: "text-muted-foreground text-xs uppercase tracking-wide",
          body: "text-sm",
        }}
      >
        <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
          <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
            <FrameTitle>Subscriptions</FrameTitle>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 tabular-nums">
              {totalFiltered}
            </Badge>
          </FrameHeader>
          <FramePanel className="p-0 shadow-none">
            <DataGridScrollArea>
              <DataGridTable />
            </DataGridScrollArea>
          </FramePanel>
          <FrameFooter className="py-3 px-4 border-t border-border">
            <Pagination
              currentPage={currentPage}
              totalItems={totalFiltered}
              itemsPerPage={itemsPerPage}
              onPageChange={onPageChange}
              showItemsPerPage={false}
            />
          </FrameFooter>
        </Frame>
      </DataGrid>

      <AlertDialog
        open={cancelTarget != null}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel subscription?</AlertDialogTitle>
            <AlertDialogDescription>
              This will cancel the hosting subscription for{" "}
              <strong>{cancelTarget?.domain ?? "this site"}</strong>. The website
              will be removed and billing will stop. You will receive a prorated
              refund for unused days credited to your wallet. This action cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep subscription</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (cancelTarget) {
                  onCancel(cancelTarget.id);
                  setCancelTarget(null);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Cancel subscription
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
