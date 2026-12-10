import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import {
  ArrowUpNarrowWide,
  Link2,
  Lock,
  MoreHorizontal,
  Trash2,
  Unplug,
} from "lucide-react";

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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface VolumeRow {
  id: string;
  vps_id: string | null;
  vps_label: string | null;
  platform_server_id?: string | null;
  platform_server_label?: string | null;
  target_kind?: "vps" | "platform";
  provider_volume_id?: string;
  label: string;
  region: string;
  size_gb: number;
  status: string;
  encryption_enabled: boolean;
  filesystem_path?: string | null;
  hourly_price_computed: number;
  monthly_price: number;
  created_at?: string;
  updated_at?: string;
}

interface VolumePricing {
  per_gb_month: number;
  per_gb_hour: number;
}

interface VolumesTableProps {
  volumes: VolumeRow[];
  pricing: VolumePricing | null;
  isLoading?: boolean;
  eligibleCountForRegion: (region: string) => number;
  onAttach: (volume: VolumeRow) => void;
  onDetach: (volume: VolumeRow) => void;
  onResize: (volume: VolumeRow) => void;
  onDelete: (volume: VolumeRow) => void;
}

const HOURS_PER_MONTH = 730;

function monthlyAmount(volume: VolumeRow, pricing: VolumePricing | null): number {
  return pricing?.per_gb_month
    ? pricing.per_gb_month * volume.size_gb
    : Number(volume.hourly_price_computed) * HOURS_PER_MONTH;
}

function statusBadge(status: string) {
  const cls: Record<string, string> = {
    active: "bg-green-500/10 text-green-600",
    creating: "bg-yellow-500/10 text-yellow-600",
    resizing: "bg-blue-500/10 text-blue-600",
    detaching: "bg-blue-500/10 text-blue-600",
    deleting: "bg-orange-500/10 text-orange-600",
    failed: "bg-red-500/10 text-red-600",
    suspended: "bg-amber-500/10 text-amber-700",
  };
  const label =
    status === "suspended" ? "suspended — fund wallet to resume" : status;
  return (
    <Badge className={cls[status] || "bg-muted text-muted-foreground"}>
      {label}
    </Badge>
  );
}

export function VolumesTable({
  volumes,
  pricing,
  isLoading,
  eligibleCountForRegion,
  onAttach,
  onDetach,
  onResize,
  onDelete,
}: VolumesTableProps) {
  const { formatPrice } = useMoneyFormat();
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<VolumeRow>[]>(
    () => [
      {
        accessorKey: "label",
        header: ({ column }) => (
          <DataGridColumnHeader title="Label" column={column} />
        ),
        cell: ({ row }) => (
          <span className="font-medium">{row.original.label}</span>
        ),
      },
      {
        id: "attached_to",
        accessorFn: (row) => row.vps_label ?? "",
        header: ({ column }) => (
          <DataGridColumnHeader title="Attached to" column={column} />
        ),
        cell: ({ row }) =>
          row.original.vps_label ? (
            row.original.platform_server_id ? (
              <Link
                to={`/app-platform/${row.original.platform_server_id}/volumes`}
                className="text-primary underline-offset-4 hover:underline"
              >
                {row.original.vps_label}
              </Link>
            ) : row.original.vps_id ? (
              <Link
                to={`/vps/${row.original.vps_id}`}
                className="text-primary underline-offset-4 hover:underline"
              >
                {row.original.vps_label}
              </Link>
            ) : (
              row.original.vps_label
            )
          ) : (
            <span className="italic text-muted-foreground">Detached</span>
          ),
      },
      {
        accessorKey: "region",
        header: ({ column }) => (
          <DataGridColumnHeader title="Region" column={column} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs">{row.original.region}</span>
        ),
      },
      {
        accessorKey: "size_gb",
        header: ({ column }) => (
          <DataGridColumnHeader title="Size" column={column} />
        ),
        cell: ({ row }) => `${row.original.size_gb} GB`,
      },
      {
        accessorKey: "encryption_enabled",
        header: ({ column }) => (
          <DataGridColumnHeader title="Encrypted" column={column} />
        ),
        cell: ({ row }) =>
          row.original.encryption_enabled ? (
            <Badge className="bg-primary/10 text-primary">
              <Lock className="mr-1 h-3 w-3" /> Yes
            </Badge>
          ) : (
            <span className="text-muted-foreground">No</span>
          ),
      },
      {
        id: "monthly",
        accessorFn: (row) =>
          pricing?.per_gb_month
            ? pricing.per_gb_month * row.size_gb
            : Number(row.hourly_price_computed) * HOURS_PER_MONTH,
        header: ({ column }) => (
          <DataGridColumnHeader title="$/mo" column={column} />
        ),
        cell: ({ row }) => formatPrice(monthlyAmount(row.original, pricing)),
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
          const volume = row.original;
          const attachEligible = eligibleCountForRegion(volume.region);
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                  <MoreHorizontal className="h-4 w-4" />
                  <span className="sr-only">Open menu</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {volume.vps_id === null ? (
                  <DropdownMenuItem
                    disabled={attachEligible === 0}
                    onClick={() => onAttach(volume)}
                  >
                    <Link2 className="mr-2 h-4 w-4" />
                    Attach
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onClick={() => onDetach(volume)}>
                    <Unplug className="mr-2 h-4 w-4" />
                    Detach
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  disabled={volume.status !== "active"}
                  onClick={() => onResize(volume)}
                >
                  <ArrowUpNarrowWide className="mr-2 h-4 w-4" />
                  Resize
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() => onDelete(volume)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
        meta: { className: "w-[60px]" },
      },
    ],
    [eligibleCountForRegion, onAttach, onDetach, onDelete, onResize, pricing, formatPrice],
  );

  const table = useReactTable({
    data: volumes,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  const mobileCards = volumes.map((volume) => (
    <Card key={volume.id} className="border-l-2 border-l-primary/40">
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-medium">{volume.label}</p>
            <p className="text-xs text-muted-foreground font-mono">
              {volume.region} · {volume.size_gb} GB
            </p>
          </div>
          {statusBadge(volume.status)}
        </div>
        <p className="text-sm text-muted-foreground">
          {volume.vps_label ?? "Detached"} · {formatPrice(monthlyAmount(volume, pricing))}/mo
        </p>
        <div className="flex flex-wrap gap-2">
          {volume.vps_id === null ? (
            <Button
              size="sm"
              variant="outline"
              disabled={eligibleCountForRegion(volume.region) === 0}
              onClick={() => onAttach(volume)}
            >
              <Link2 className="mr-2 h-4 w-4" />
              Attach
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => onDetach(volume)}>
              <Unplug className="mr-2 h-4 w-4" />
              Detach
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={volume.status !== "active"}
            onClick={() => onResize(volume)}
          >
            <ArrowUpNarrowWide className="mr-2 h-4 w-4" />
            Resize
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            onClick={() => onDelete(volume)}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
          </Button>
        </div>
      </CardContent>
    </Card>
  ));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 lg:hidden">
        {mobileCards.length > 0 ? (
          mobileCards
        ) : (
          <Card className="border border-dashed border-border bg-card">
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              No volumes found.
            </CardContent>
          </Card>
        )}
      </div>
      <div className="hidden lg:block">
        <DataGrid
          table={table}
          recordCount={volumes.length}
          isLoading={isLoading}
          loadingMode="skeleton"
          emptyMessage={
            <Empty className="bg-transparent py-10">
              <EmptyHeader>
                <EmptyTitle>No results found</EmptyTitle>
                <EmptyDescription>
                  No volumes match your filters. Try adjusting your search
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
              <FrameTitle>Volumes</FrameTitle>
              <Badge variant="secondary" className="tabular-nums">
                {volumes.length}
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
