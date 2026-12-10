import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { ExternalLink, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";

import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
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
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface ReservedIpRow {
  id: string;
  address: string;
  region: string;
  status: string;
  vps_instance_id: string | null;
  vps_label?: string | null;
  platform_server_id?: string | null;
  platform_server_label?: string | null;
  hourly_price: number;
  monthly_price: number;
  created_at: string;
}

/**
 * A reserved IP binds to at most one server — a VPS or an App Platform server.
 * Returns null when the address is free for a future create.
 */
function boundServer(
  ip: ReservedIpRow,
): { to: string; label: string } | null {
  if (ip.platform_server_id) {
    return {
      to: `/app-platform/${ip.platform_server_id}/overview`,
      label: ip.platform_server_label?.trim() || "View App Platform server",
    };
  }
  if (ip.vps_instance_id) {
    return {
      to: `/vps/${ip.vps_instance_id}`,
      label: ip.vps_label?.trim() || "View VPS",
    };
  }
  return null;
}

interface ReservedIpsTableProps {
  ips: ReservedIpRow[];
  isLoading?: boolean;
  releasingIpId?: string | null;
  /** Resolves a region id (e.g. `us-east`) to its display label when known. */
  regionLabel: (regionId: string) => string;
  onRelease: (ip: ReservedIpRow) => void;
}

/**
 * Mirrors the /volumes status tone map. Statuses come from the
 * `reserved_ips_status_check` constraint (migration 142).
 */
function statusBadge(status: string) {
  const variant: Record<
    string,
    "success-light" | "warning-light" | "info-light" | "destructive-light" | "secondary"
  > = {
    active: "success-light",
    claiming: "warning-light",
    releasing: "info-light",
    released: "secondary",
    suspended: "warning-light",
  };
  const label =
    status === "suspended" ? "suspended — fund wallet to resume" : status;
  return (
    <Badge variant={variant[status] ?? "secondary"} className="font-normal">
      {label}
    </Badge>
  );
}

export function ReservedIpsTable({
  ips,
  isLoading,
  releasingIpId,
  regionLabel,
  onRelease,
}: ReservedIpsTableProps) {
  const { formatPrice, formatPriceHourly } = useMoneyFormat();
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<ReservedIpRow>[]>(
    () => [
      {
        accessorKey: "address",
        header: ({ column }) => (
          <DataGridColumnHeader title="Address" column={column} />
        ),
        cell: ({ row }) => (
          <span className="font-medium">{row.original.address}</span>
        ),
      },
      {
        accessorKey: "region",
        header: ({ column }) => (
          <DataGridColumnHeader title="Region" column={column} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {regionLabel(row.original.region)}
          </span>
        ),
      },
      {
        id: "used_by",
        accessorFn: (row) =>
          row.platform_server_label ?? row.vps_label ?? "",
        header: ({ column }) => (
          <DataGridColumnHeader title="Used by" column={column} />
        ),
        cell: ({ row }) => {
          const bound = boundServer(row.original);
          if (!bound) {
            return (
              <span className="italic text-muted-foreground">
                Available for new server
              </span>
            );
          }
          return (
            <Link
              to={bound.to}
              className="inline-flex items-center gap-1 text-primary underline underline-offset-2 hover:text-primary/80"
            >
              {bound.label}
              <ExternalLink className="h-3 w-3" />
            </Link>
          );
        },
      },
      {
        accessorKey: "monthly_price",
        header: ({ column }) => (
          <DataGridColumnHeader title="$/mo" column={column} />
        ),
        cell: ({ row }) => formatPrice(row.original.monthly_price),
      },
      {
        accessorKey: "hourly_price",
        header: ({ column }) => (
          <DataGridColumnHeader title="$/hr" column={column} />
        ),
        cell: ({ row }) => formatPriceHourly(row.original.hourly_price),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataGridColumnHeader title="Status" column={column} />
        ),
        cell: ({ row }) => statusBadge(row.original.status),
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const ip = row.original;
          const attached = Boolean(boundServer(ip));
          const isReleasing = releasingIpId === ip.id;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0"
                  disabled={isReleasing}
                >
                  {isReleasing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <MoreHorizontal className="h-4 w-4" />
                  )}
                  <span className="sr-only">Open menu</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  disabled={attached}
                  onClick={() => onRelease(ip)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Release
                </DropdownMenuItem>
                {attached ? (
                  <p className="max-w-[210px] px-2 py-1.5 text-xs text-muted-foreground">
                    Delete the server using this address before releasing it.
                  </p>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
        meta: { className: "w-[60px]" },
      },
    ],
    [onRelease, regionLabel, releasingIpId, formatPrice, formatPriceHourly],
  );

  const table = useReactTable({
    data: ips,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  const mobileCards = ips.map((ip) => {
    const bound = boundServer(ip);
    const attached = Boolean(bound);
    const isReleasing = releasingIpId === ip.id;
    return (
      <Card key={ip.id} className="border-l-2 border-l-primary/40">
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">{ip.address}</p>
              <p className="font-mono text-xs text-muted-foreground">
                {regionLabel(ip.region)}
              </p>
            </div>
            {statusBadge(ip.status)}
          </div>
          <p className="text-sm text-muted-foreground">
            {bound ? (
              <Link
                to={bound.to}
                className="text-primary underline underline-offset-2 hover:text-primary/80"
              >
                {bound.label}
              </Link>
            ) : (
              "Available for new server"
            )}{" "}
            · {formatPrice(ip.monthly_price)}/mo
          </p>
          <Button
            size="sm"
            variant="outline"
            className="self-start text-destructive"
            disabled={attached || isReleasing}
            onClick={() => onRelease(ip)}
          >
            {isReleasing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Release
          </Button>
        </CardContent>
      </Card>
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
              No reserved IPs found.
            </CardContent>
          </Card>
        )}
      </div>
      <div className="hidden lg:block">
        <DataGrid
          table={table}
          recordCount={ips.length}
          isLoading={isLoading}
          loadingMode="skeleton"
          emptyMessage={
            <Empty className="bg-transparent py-10">
              <EmptyHeader>
                <EmptyTitle>No results found</EmptyTitle>
                <EmptyDescription>
                  No reserved IPs match your filters. Try adjusting your search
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
            header:
              "text-muted-foreground font-mono text-xs uppercase tracking-wide",
            body: "font-mono text-sm",
          }}
        >
          <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
            <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
              <FrameTitle>Reserved IPs</FrameTitle>
              <Badge variant="secondary" className="tabular-nums">
                {ips.length}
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
