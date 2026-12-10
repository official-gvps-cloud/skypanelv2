/**
 * Admin support inbox — DataTable triage queue.
 *
 * Filter chip bar lives in SupportInboxToolbar. Row click opens TicketDetailSheet.
 * Server-side filters/sort/pagination map 1:1 to useAdminTickets.
 */

import React, { useEffect, useMemo, useState } from "react";
import type { ColumnDef, RowSelectionState } from "@tanstack/react-table";
import {
  Archive,
  Clock,
  Flame,
  LifeBuoy,
  UserCircle2,
} from "lucide-react";

import { Badge } from "@/components/reui/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DataTable,
  DataTableColumnHeader,
  createSelectColumn,
} from "@/components/data-table";
import {
  TICKET_PRIORITY_BADGE_VARIANT,
  TICKET_PRIORITY_META,
  TICKET_STATUS_BADGE_VARIANT,
  TICKET_STATUS_META,
  isSlaBreached,
  getSlaState,
} from "@/components/support/shared/constants";
import type { SupportTicket, TicketStatus } from "@/types/support";
import {
  useAdminTickets,
  useBulkArchive,
  useBulkStatus,
  useTicketDepartments,
} from "@/hooks/useSupportTickets";
import {
  AUTO_REFRESH_STORAGE_KEY,
  autoRefreshIntervalToMs,
  useAutoRefreshInterval,
} from "@/hooks/useAutoRefreshInterval";
import { toast } from "@/lib/toast";
import {
  DEFAULT_INBOX_FILTERS,
  SupportInboxToolbar,
  type InboxFilterState,
} from "@/components/admin/SupportInboxToolbar";

const PAGE_SIZE = 25;

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface SupportInboxProps {
  onOpenTicket: (ticketId: string) => void;
  onManageMacros: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const SupportInbox: React.FC<SupportInboxProps> = ({
  onOpenTicket,
  onManageMacros,
}) => {
  const [filters, setFilters] = useState<InboxFilterState>(DEFAULT_INBOX_FILTERS);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkMode, setBulkMode] = useState(false);
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const { autoRefreshInterval, setAutoRefreshInterval } = useAutoRefreshInterval(
    AUTO_REFRESH_STORAGE_KEY,
  );

  // Reset to page 1 whenever filters change.
  useEffect(() => {
    setPage(1);
    setRowSelection({});
  }, [
    filters.status,
    filters.priority,
    filters.assignedTo,
    filters.escalated,
    filters.archived,
    filters.search,
    filters.sort,
    filters.departmentId,
  ]);

  const queryFilters = useMemo(
    () => ({
      status: filters.status,
      priority: filters.priority,
      assigned_to:
        filters.assignedTo === "all" ? undefined : filters.assignedTo,
      escalated:
        filters.escalated === "all"
          ? undefined
          : filters.escalated === "escalated",
      archived:
        filters.archived === "all"
          ? ("all" as const)
          : filters.archived === "archived",
      search: filters.search || undefined,
      sort: filters.sort,
      department_id:
        filters.departmentId === "all" ? undefined : filters.departmentId,
      page,
      limit,
    }),
    [filters, page, limit],
  );

  const { data, isLoading, refetch } = useAdminTickets(queryFilters, {
    refetchInterval: autoRefreshIntervalToMs(autoRefreshInterval),
  });

  const { data: departmentData } = useTicketDepartments(true);
  const departments = useMemo(
    () => departmentData ?? [],
    [departmentData],
  );

  const handleRefresh = async () => {
    setManualRefreshing(true);
    try {
      await refetch();
    } finally {
      setManualRefreshing(false);
    }
  };
  const tickets = useMemo(() => data?.tickets ?? [], [data]);
  const pagination = useMemo(
    () =>
      data?.pagination ?? { page: 1, limit, total: 0, totalPages: 0 },
    [data, limit],
  );
  const metrics = data?.metrics;

  const bulkStatusMutation = useBulkStatus();
  const bulkArchiveMutation = useBulkArchive();

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const breachedOnPage = useMemo(
    () => tickets.filter((t) => isSlaBreached(t)).length,
    [tickets],
  );

  const columns = useMemo<ColumnDef<SupportTicket>[]>(
    () => [
      ...(bulkMode ? [createSelectColumn<SupportTicket>()] : []),
      {
        id: "subject",
        accessorKey: "subject",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Subject" />,
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="flex min-w-0 items-center gap-2">
              {t.escalated && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Flame className="size-3.5 shrink-0 text-destructive" />
                    </TooltipTrigger>
                    <TooltipContent>Escalated</TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
              {t.archived_at && (
                <Archive className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate font-medium text-foreground">
                {t.subject}
              </span>
            </div>
          );
        },
        meta: {
          cellClassName: "min-w-[200px]",
          skeleton: <div className="h-4 w-40 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "requester",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Requester" />,
        cell: ({ row }) => {
          const t = row.original;
          const name =
            t.creator?.displayName ||
            t.creator?.name ||
            t.creator?.email ||
            "Unknown";
          const org = t.organization_name || t.organization_slug;
          return (
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm">{name}</span>
              {org && (
                <span className="truncate text-xs text-muted-foreground">
                  {org}
                  {t.organization_slug && t.organization_name ? (
                    <span className="opacity-70"> @{t.organization_slug}</span>
                  ) : null}
                </span>
              )}
            </div>
          );
        },
        meta: {
          skeleton: <div className="h-4 w-28 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => {
          const meta = TICKET_STATUS_META[row.original.status];
          return (
            <Badge
              variant={TICKET_STATUS_BADGE_VARIANT[row.original.status]}
              size="sm"
            >
              {meta?.label ?? row.original.status}
            </Badge>
          );
        },
        meta: {
          skeleton: <div className="h-5 w-16 rounded-full bg-muted/60" />,
        },
      },
      {
        id: "department",
        header: "Dept",
        cell: ({ row }) => (
          <span className="truncate text-sm text-muted-foreground">
            {row.original.department_name || "—"}
          </span>
        ),
        meta: {
          className: "hidden lg:table-cell",
          skeleton: <div className="h-4 w-16 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "priority",
        accessorKey: "priority",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Priority" />,
        cell: ({ row }) => {
          const meta = TICKET_PRIORITY_META[row.original.priority];
          return (
            <Badge
              variant={TICKET_PRIORITY_BADGE_VARIANT[row.original.priority]}
              size="sm"
            >
              {meta?.label ?? row.original.priority}
            </Badge>
          );
        },
        meta: {
          skeleton: <div className="h-5 w-14 rounded-full bg-muted/60" />,
        },
      },
      {
        id: "assignee",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Assignee" />,
        cell: ({ row }) => {
          const a = row.original.assignee;
          if (!a) {
            return (
              <span className="text-xs text-muted-foreground">Unassigned</span>
            );
          }
          return (
            <span className="flex items-center gap-1.5 text-sm">
              <UserCircle2 className="size-3.5 text-muted-foreground" />
              <span className="truncate">{a.name || a.email || "Assigned"}</span>
            </span>
          );
        },
        meta: {
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "sla",
        accessorKey: "due_by",
        header: ({ column }) => <DataTableColumnHeader column={column} title="SLA" />,
        cell: ({ row }) => {
          const t = row.original;
          // This is the admin inbox, so SLA is always in scope here.
          const sla = getSlaState(t, { isAdmin: true });
          if (sla.kind === "none") {
            return <span className="text-xs text-muted-foreground">—</span>;
          }
          const breached = sla.kind === "breached";
          return (
            <span
              className={`flex items-center gap-1.5 text-xs tabular-nums ${
                breached
                  ? "font-medium text-destructive"
                  : "text-muted-foreground"
              }`}
              title={sla.label}
            >
              {breached && <Clock className="size-3" />}
              {new Date(t.due_by!).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
              })}
            </span>
          );
        },
        meta: {
          skeleton: <div className="h-4 w-14 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "updated_at",
        accessorKey: "updated_at",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Updated" />,
        cell: ({ row }) => (
          <span className="text-xs tabular-nums text-muted-foreground">
            {row.original.updated_at
              ? new Date(row.original.updated_at).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })
              : "—"}
          </span>
        ),
        meta: {
          className: "hidden md:table-cell",
          skeleton: <div className="h-4 w-14 rounded-sm bg-muted/60" />,
        },
      },
    ],
    [bulkMode],
  );

  const handleBulkStatus = async (status: TicketStatus) => {
    if (selectedIds.length === 0) return;
    const label = status.replace("_", " ");
    if (
      !window.confirm(
        `Move ${selectedIds.length} ticket${selectedIds.length === 1 ? "" : "s"} to "${label}"?`,
      )
    ) {
      return;
    }
    try {
      const result = await bulkStatusMutation.mutateAsync({
        ticketIds: selectedIds,
        status,
      });
      toast.successDescribed(
        "Bulk status updated",
        `${result.updated.length} ticket${result.updated.length === 1 ? "" : "s"} moved to ${label}` +
          (result.skipped.length ? `, ${result.skipped.length} skipped` : ""),
      );
      setRowSelection({});
    } catch (e: any) {
      toast.errorDescribed("Bulk status failed", e.message || "Unknown error");
    }
  };

  const handleBulkArchive = async (archive: boolean) => {
    if (selectedIds.length === 0) return;
    if (
      !window.confirm(
        `${archive ? "Archive" : "Restore"} ${selectedIds.length} ticket${selectedIds.length === 1 ? "" : "s"}?`,
      )
    ) {
      return;
    }
    try {
      const result = await bulkArchiveMutation.mutateAsync({
        ticketIds: selectedIds,
        archived: archive,
      });
      toast.successDescribed(
        archive ? "Tickets archived" : "Tickets restored",
        `${result.ok.length} succeeded${result.failed.length ? `, ${result.failed.length} failed` : ""}`,
      );
      setRowSelection({});
    } catch (e: any) {
      toast.errorDescribed("Bulk archive failed", e.message || "Unknown error");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <SupportInboxToolbar
        filters={filters}
        onFiltersChange={setFilters}
        onRefresh={handleRefresh}
        isRefreshing={manualRefreshing}
        autoRefreshInterval={autoRefreshInterval}
        onAutoRefreshIntervalChange={setAutoRefreshInterval}
        bulkMode={bulkMode}
        onToggleBulkMode={() => {
          setBulkMode((p) => !p);
          setRowSelection({});
        }}
        onManageMacros={onManageMacros}
        departments={departments}
      />

      <DataTable
        className="min-h-0 flex-1"
        columns={columns}
        data={tickets}
        isLoading={isLoading}
        getRowId={(row) => row.id}
        rowSelection={bulkMode ? rowSelection : {}}
        onRowSelectionChange={setRowSelection}
        enableRowSelection={bulkMode}
        searchPlaceholder="Search tickets…"
        searchValue={filters.search}
        onSearchChange={(value) => setFilters((prev) => ({ ...prev, search: value }))}
        onRowClick={(ticket) => {
          if (!bulkMode) onOpenTicket(ticket.id);
        }}
        manualFiltering
        manualPagination
        pageCount={Math.max(1, pagination.totalPages)}
        pagination={{ pageIndex: Math.max(0, page - 1), pageSize: limit }}
        onPaginationChange={(updater) => {
          const current = { pageIndex: Math.max(0, page - 1), pageSize: limit };
          const next = typeof updater === "function" ? updater(current) : updater;
          if (next.pageSize !== limit) {
            setLimit(next.pageSize);
            setPage(1);
            return;
          }
          setPage(next.pageIndex + 1);
        }}
        pageSizeOptions={[10, 25, 50, 100]}
        bulkActions={
          bulkMode
            ? [
                { id: "progress", label: "In Progress", onClick: () => void handleBulkStatus("in_progress") },
                { id: "resolved", label: "Resolved", onClick: () => void handleBulkStatus("resolved") },
                { id: "closed", label: "Closed", onClick: () => void handleBulkStatus("closed") },
                { id: "archive", label: "Archive", onClick: () => void handleBulkArchive(true) },
                { id: "restore", label: "Restore", onClick: () => void handleBulkArchive(false) },
              ]
            : undefined
        }
        toolbar={
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="secondary" size="sm" className="tabular-nums">
              {pagination.total}
            </Badge>
            {breachedOnPage > 0 ? (
              <Badge variant="destructive-light" size="sm" className="tabular-nums">
                {breachedOnPage} SLA breached (page)
              </Badge>
            ) : null}
            {metrics?.avg_first_response_label ? (
              <Badge variant="secondary" size="sm" className="tabular-nums">
                Avg first response {metrics.avg_first_response_label}
                {metrics.avg_first_response_sample
                  ? ` · ${metrics.avg_first_response_sample}`
                  : ""}
              </Badge>
            ) : null}
          </div>
        }
        emptyState={
          <Empty className="bg-transparent py-8">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden="true" className="h-24 w-22 text-primary">
                  <LifeBuoy className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>No tickets match your filters</EmptyTitle>
              <EmptyDescription>
                Try adjusting status, priority, assignee, or search.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
      />
    </div>
  );
};

export default SupportInbox;
