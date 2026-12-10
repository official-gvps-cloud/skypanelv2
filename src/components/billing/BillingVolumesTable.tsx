/**
 * ReUI DataGrid tables for the "Volumes" tab on /billing.
 *
 * Replaces the two raw shadcn <Table>-in-ScrollArea blocks with the
 * TanStack-backed ReUI DataGrid already used by HostingServicesTable —
 * so volume billing matches the rest of the app's data grids (sortable
 * columns, sticky header, skeleton loading, dense mono layout).
 *
 * Two exported components:
 *   - <ActiveVolumesGrid />  — clickable rows → /volumes
 *   - <VolumeChargesGrid />  — read-only ledger
 */

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";

import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import {
  Frame,
  FrameFooter,
  FramePanel,
} from "@/components/shared/frame";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Badge } from "@/components/reui/badge";
import { paymentStatusVariant } from "./billingStatus";
import { formatBillingDate } from "@/lib/formatters";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import type {
  VolumeBillingChargeRow,
  VolumeBillingVolumeRow,
} from "@/services/paymentService";

const MONO_HEADER =
  "text-muted-foreground font-mono text-xs uppercase tracking-wide";
const MONO_BODY = "font-mono text-sm";


const volEmpty = (
  <Empty className="bg-transparent py-10">
    <EmptyHeader>
      <EmptyTitle>No volumes</EmptyTitle>
      <EmptyDescription>
        You don&apos;t have any block storage volumes yet.
      </EmptyDescription>
    </EmptyHeader>
  </Empty>
);

const chargesEmpty = (
  <Empty className="bg-transparent py-10">
    <EmptyHeader>
      <EmptyTitle>No volume charges yet</EmptyTitle>
      <EmptyDescription>
        Charges will appear here once the hourly billing cycle runs.
      </EmptyDescription>
    </EmptyHeader>
  </Empty>
);

// Shared layout — matches HostingServicesTable's tableLayout/tableClassNames
// so the billing grid reads as the same component family.
const sharedTableLayout = {
  dense: true,
  rowBorder: true,
  headerBackground: true,
  headerSticky: true,
  width: "auto" as const,
};
const sharedClassNames = {
  header: MONO_HEADER,
  body: MONO_BODY,
};

/**
 * Active volumes — clickable rows route to /volumes for management.
 */
export function ActiveVolumesGrid({
  volumes,
  isLoading,
}: {
  volumes: VolumeBillingVolumeRow[];
  isLoading: boolean;
}) {
  const { formatLedgerHourly } = useMoneyFormat();
  const fmt = (v: number | null | undefined) =>
    formatLedgerHourly(v ?? 0, { absolute: true });
  const navigate = useNavigate();
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<VolumeBillingVolumeRow>[]>(
    () => [
      {
        accessorKey: "label",
        id: "label",
        header: ({ column }) => (
          <DataGridColumnHeader title="Label" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="font-medium text-foreground">
            {row.original.label}
          </span>
        ),
        meta: {
          autoSize: true,
          skeleton: <div className="h-4 w-28 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "attached_to",
        accessorFn: (v) => v.vps_label ?? "Detached",
        header: ({ column }) => (
          <DataGridColumnHeader title="Attached to" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-foreground">
            {row.original.vps_label ?? "Detached"}
          </span>
        ),
        meta: {
          skeleton: <div className="h-4 w-24 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "size_gb",
        id: "size_gb",
        header: ({ column }) => (
          <DataGridColumnHeader title="Size" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-foreground tabular-nums">
            {row.original.size_gb} GB
          </span>
        ),
        meta: {
          skeleton: <div className="h-4 w-16 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "region",
        id: "region",
        header: ({ column }) => (
          <DataGridColumnHeader title="Region" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-muted-foreground">{row.original.region}</span>
        ),
        meta: {
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "monthly_cost",
        id: "monthly_cost",
        header: ({ column }) => (
          <DataGridColumnHeader title="$/month" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right tabular-nums text-foreground">
            {fmt(row.original.monthly_cost)}
          </span>
        ),
        meta: {
          cellClassName: "text-right tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60 ml-auto" />,
        },
      },
      {
        accessorKey: "billed_to_date",
        id: "billed_to_date",
        header: ({ column }) => (
          <DataGridColumnHeader title="Billed to date" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right tabular-nums text-foreground">
            {fmt(row.original.billed_to_date)}
          </span>
        ),
        meta: {
          cellClassName: "text-right tabular-nums",
          skeleton: <div className="h-4 w-24 rounded-sm bg-muted/60 ml-auto" />,
        },
      },
    ],
    [fmt],
  );

  const table = useReactTable({
    data: volumes,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (v) => v.id,
    state: { sorting },
    onSortingChange: setSorting,
    initialState: { pagination: { pageSize: 10 } },
  });

  return (
    <DataGrid
      table={table}
      recordCount={volumes.length}
      isLoading={isLoading}
      loadingMode="skeleton"
      onRowClick={() => navigate("/volumes")}
      emptyMessage={volEmpty}
      tableLayout={sharedTableLayout}
      tableClassNames={sharedClassNames}
    >
      <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
        <FramePanel className="p-0 shadow-none">
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </FramePanel>
        <FrameFooter className="py-1.5 pr-2 pl-2.5">
          <DataGridPagination />
        </FrameFooter>
      </Frame>
    </DataGrid>
  );
}

/**
 * Recent volume charges — read-only ledger of the last 50 hourly billing rows.
 */
export function VolumeChargesGrid({
  charges,
  isLoading,
}: {
  charges: VolumeBillingChargeRow[];
  isLoading: boolean;
}) {
  const { formatLedgerHourly } = useMoneyFormat();
  const fmt = (v: number | null | undefined) =>
    formatLedgerHourly(v ?? 0, { absolute: true });
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<VolumeBillingChargeRow>[]>(
    () => [
      {
        accessorKey: "billing_period_end",
        id: "billing_period_end",
        header: ({ column }) => (
          <DataGridColumnHeader title="Period end" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {formatBillingDate(row.original.billing_period_end, { fallback: "—" })}
          </span>
        ),
        meta: {
          skeleton: <div className="h-4 w-32 rounded-sm bg-muted/60" />,
        },
      },
      {
        id: "volume_label",
        accessorFn: (c) => c.volume_label ?? "—",
        header: ({ column }) => (
          <DataGridColumnHeader title="Volume" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-foreground">
            {row.original.volume_label ?? "—"}
          </span>
        ),
        meta: {
          autoSize: true,
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "hours_billed",
        id: "hours_billed",
        header: ({ column }) => (
          <DataGridColumnHeader title="Hours" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right tabular-nums text-foreground">
            {row.original.hours_billed}
          </span>
        ),
        meta: {
          cellClassName: "text-right tabular-nums",
          skeleton: <div className="h-4 w-12 rounded-sm bg-muted/60 ml-auto" />,
        },
      },
      {
        accessorKey: "price_per_gb_hour",
        id: "price_per_gb_hour",
        header: ({ column }) => (
          <DataGridColumnHeader title="Rate" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right tabular-nums text-foreground">
            {fmt(row.original.price_per_gb_hour)}
          </span>
        ),
        meta: {
          cellClassName: "text-right tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60 ml-auto" />,
        },
      },
      {
        accessorKey: "total_amount",
        id: "total_amount",
        header: ({ column }) => (
          <DataGridColumnHeader title="Amount" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right tabular-nums text-foreground">
            {fmt(row.original.total_amount)}
          </span>
        ),
        meta: {
          cellClassName: "text-right tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60 ml-auto" />,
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
          <Badge variant={paymentStatusVariant(row.original.status)}>
            {row.original.status.charAt(0).toUpperCase() +
              row.original.status.slice(1)}
          </Badge>
        ),
        meta: {
          skeleton: <div className="h-5 w-16 rounded-sm bg-muted/60" />,
        },
      },
    ],
    [fmt],
  );

  const table = useReactTable({
    data: charges,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (c) => c.id,
    state: { sorting },
    onSortingChange: setSorting,
    initialState: { pagination: { pageSize: 10 } },
  });

  return (
    <DataGrid
      table={table}
      recordCount={charges.length}
      isLoading={isLoading}
      loadingMode="skeleton"
      emptyMessage={chargesEmpty}
      tableLayout={sharedTableLayout}
      tableClassNames={sharedClassNames}
    >
      <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
        <FramePanel className="p-0 shadow-none">
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </FramePanel>
        <FrameFooter className="py-1.5 pr-2 pl-2.5">
          <DataGridPagination />
        </FrameFooter>
      </Frame>
    </DataGrid>
  );
}
