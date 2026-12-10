import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from "@tanstack/react-table";
import { useNavigate } from "react-router-dom";

import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { Badge as ReuiBadge } from "@/components/reui/badge";
import {
  Frame,
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import {
  TICKET_PRIORITY_BADGE_VARIANT,
  TICKET_PRIORITY_META,
  TICKET_STATUS_BADGE_VARIANT,
  TICKET_STATUS_META,
} from "@/components/support/shared/constants";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { SupportTicket } from "@/types/support";

interface SupportTicketsTableProps {
  tickets: SupportTicket[];
  totalItems: number;
  isLoading?: boolean;
  pagination: PaginationState;
  onPaginationChange: React.Dispatch<React.SetStateAction<PaginationState>>;
}

function shortId(id: string): string {
  return id.slice(0, 8);
}

function formatDate(date: string): string {
  return new Date(date).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function ticketStatus(ticket: SupportTicket) {
  return (
    <ReuiBadge
      variant={TICKET_STATUS_BADGE_VARIANT[ticket.status]}
      size="lg"
      radius="full"
    >
      {TICKET_STATUS_META[ticket.status].label}
    </ReuiBadge>
  );
}

function ticketPriority(ticket: SupportTicket) {
  return (
    <ReuiBadge
      variant={TICKET_PRIORITY_BADGE_VARIANT[ticket.priority]}
      size="lg"
      radius="full"
    >
      {TICKET_PRIORITY_META[ticket.priority].label}
    </ReuiBadge>
  );
}

export function SupportTicketsTable({
  tickets,
  totalItems,
  isLoading,
  pagination,
  onPaginationChange,
}: SupportTicketsTableProps) {
  const navigate = useNavigate();
  const [sorting, setSorting] = useState<SortingState>([
    { id: "created_at", desc: true },
  ]);

  const columns = useMemo<ColumnDef<SupportTicket>[]>(
    () => [
      {
        accessorKey: "subject",
        header: ({ column }) => (
          <DataGridColumnHeader title="Subject" column={column} />
        ),
        cell: ({ row }) => (
          <div className="flex min-w-[220px] flex-col gap-0.5">
            <span className="truncate text-sm font-medium text-foreground">
              {row.original.subject}
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              #{shortId(row.original.id)}
            </span>
          </div>
        ),
        meta: {
          className: "min-w-[220px]",
          skeleton: <Skeleton className="h-8 w-48" />,
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataGridColumnHeader title="Status" column={column} />
        ),
        cell: ({ row }) => ticketStatus(row.original),
        meta: {
          className: "min-w-[120px]",
          skeleton: <Skeleton className="h-5 w-20" />,
        },
      },
      {
        accessorKey: "priority",
        header: ({ column }) => (
          <DataGridColumnHeader title="Priority" column={column} />
        ),
        cell: ({ row }) => ticketPriority(row.original),
        meta: {
          className: "min-w-[110px]",
          skeleton: <Skeleton className="h-5 w-16" />,
        },
      },
      {
        accessorKey: "category",
        header: ({ column }) => (
          <DataGridColumnHeader title="Category" column={column} />
        ),
        cell: ({ row }) => (
          <span className="text-sm capitalize text-muted-foreground">
            {row.original.category.replace(/_/g, " ")}
          </span>
        ),
        meta: {
          className: "min-w-[140px]",
          skeleton: <Skeleton className="h-4 w-24" />,
        },
      },
      {
        accessorKey: "created_at",
        header: ({ column }) => (
          <DataGridColumnHeader title="Created" column={column} />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
            {formatDate(row.original.created_at)}
          </span>
        ),
        meta: {
          className: "min-w-[130px]",
          skeleton: <Skeleton className="h-4 w-24" />,
        },
      },
      {
        accessorKey: "updated_at",
        header: ({ column }) => (
          <DataGridColumnHeader title="Updated" column={column} />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
            {formatDate(row.original.updated_at)}
          </span>
        ),
        meta: {
          className: "min-w-[130px]",
          skeleton: <Skeleton className="h-4 w-24" />,
        },
      },
    ],
    [],
  );

  const table = useReactTable({
    data: tickets,
    columns,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    manualPagination: true,
    rowCount: totalItems,
  });

  return (
    <DataGrid
      table={table}
      recordCount={totalItems}
      isLoading={isLoading}
      loadingMode="skeleton"
      onRowClick={(ticket) => navigate(`/support/${ticket.id}`)}
      emptyMessage={
        <Empty className="bg-transparent py-8">
          <EmptyHeader>
            <EmptyTitle>No tickets found</EmptyTitle>
            <EmptyDescription>
              No tickets match your filters. Try adjusting or clearing them.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      }
      tableLayout={{
        dense: true,
        rowBorder: true,
        headerBackground: true,
        headerSticky: true,
        width: "auto",
      }}
      tableClassNames={{
        header:
          "font-mono text-xs uppercase tracking-wide text-muted-foreground",
        body: "text-sm",
      }}
    >
      <div className="space-y-3 lg:hidden">
        <div className="grid gap-3">
          {isLoading && tickets.length === 0
            ? Array.from({ length: 3 }).map((_, index) => (
                <Card key={index} className="border-l-2 border-l-primary/40">
                  <CardContent className="space-y-3 p-4">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-8 w-full" />
                  </CardContent>
                </Card>
              ))
            : tickets.map((ticket) => (
                <Card
                  key={ticket.id}
                  role="link"
                  tabIndex={0}
                  className="cursor-pointer border-l-2 border-l-primary/40 transition-colors hover:bg-muted/30"
                  onClick={() => navigate(`/support/${ticket.id}`)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      navigate(`/support/${ticket.id}`);
                    }
                  }}
                >
                  <CardHeader className="gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <CardTitle className="truncate text-base">
                          {ticket.subject}
                        </CardTitle>
                        <CardDescription className="mt-1 font-mono text-xs">
                          #{shortId(ticket.id)}
                        </CardDescription>
                      </div>
                      {ticketStatus(ticket)}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {ticketPriority(ticket)}
                      <Badge variant="outline" className="capitalize">
                        {ticket.category.replace(/_/g, " ")}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs text-muted-foreground">
                      <div>
                        <p>Created</p>
                        <p className="mt-1 font-mono text-foreground">
                          {formatDate(ticket.created_at)}
                        </p>
                      </div>
                      <div>
                        <p>Updated</p>
                        <p className="mt-1 font-mono text-foreground">
                          {formatDate(ticket.updated_at)}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
        </div>

        {!isLoading && tickets.length === 0 && (
          <Empty className="border border-dashed border-border/70 bg-card py-8">
            <EmptyHeader>
              <EmptyTitle>No tickets found</EmptyTitle>
              <EmptyDescription>
                No tickets match your filters. Try adjusting or clearing them.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}

        <div className="rounded-lg border border-border bg-card px-2">
          <DataGridPagination sizes={[10, 20, 50]} />
        </div>
      </div>

      <div className="hidden lg:block">
        <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
          <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
            <FrameTitle>Support Tickets</FrameTitle>
            <Badge variant="secondary" className="tabular-nums">
              {totalItems}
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
      </div>
    </DataGrid>
  );
}
