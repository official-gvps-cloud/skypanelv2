/**
 * VPS uptime DataGrid for the /billing page.
 *
 * Replaces the raw shadcn <Table> in Billing.tsx's BillingVpsUptime with the
 * ReUI DataGrid pattern (TanStack-backed) already used by HostingServicesTable
 * and the volume grids — sortable columns, sticky header, skeleton loading,
 * dense mono layout.
 */

import { useMemo, useState } from "react";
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
import { Badge } from "@/components/reui/badge";
import {
  Frame,
  FrameFooter,
  FramePanel,
} from "@/components/shared/frame";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import type { VPSUptimeInstance } from "@/services/paymentService";

const MONO_HEADER =
  "text-muted-foreground font-mono text-xs uppercase tracking-wide";
const MONO_BODY = "font-mono text-sm";

export function VpsUptimeGrid({
  instances,
  isLoading,
}: {
  instances: VPSUptimeInstance[];
  isLoading: boolean;
}) {
  const { formatLedgerHourly } = useMoneyFormat();
  const fmt = (v: number | null | undefined) =>
    formatLedgerHourly(v ?? 0, { absolute: true });
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<VPSUptimeInstance>[]>(
    () => [
      {
        accessorKey: "label",
        id: "label",
        header: ({ column }) => (
          <DataGridColumnHeader title="VPS Label" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="font-medium text-foreground">
            {row.original.label}
          </span>
        ),
        meta: {
          autoSize: true,
          skeleton: <div className="h-4 w-32 rounded-sm bg-muted/60" />,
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
          <Badge
            variant={row.original.status === "running" ? "success-light" : "secondary"}
          >
            {row.original.status.charAt(0).toUpperCase() +
              row.original.status.slice(1)}
          </Badge>
        ),
        meta: {
          skeleton: <div className="h-5 w-20 rounded-sm bg-muted/60" />,
        },
      },
      {
        accessorKey: "activeHours",
        id: "activeHours",
        header: ({ column }) => (
          <DataGridColumnHeader title="Active Hours" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right tabular-nums text-foreground">
            {row.original.activeHours.toLocaleString("en-US", {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}
          </span>
        ),
        meta: {
          cellClassName: "text-right tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60 ml-auto" />,
        },
      },
      {
        accessorKey: "hourlyRate",
        id: "hourlyRate",
        header: ({ column }) => (
          <DataGridColumnHeader title="Hourly Rate" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right tabular-nums text-foreground">
            {fmt(row.original.hourlyRate)}
          </span>
        ),
        meta: {
          cellClassName: "text-right tabular-nums",
          skeleton: <div className="h-4 w-20 rounded-sm bg-muted/60 ml-auto" />,
        },
      },
      {
        accessorKey: "estimatedCost",
        id: "estimatedCost",
        header: ({ column }) => (
          <DataGridColumnHeader title="Estimated Cost" column={column} />
        ),
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-right font-medium tabular-nums text-foreground">
            {fmt(row.original.estimatedCost)}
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
    data: instances,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (i) => i.id,
    state: { sorting },
    onSortingChange: setSorting,
    initialState: { pagination: { pageSize: 10 } },
  });

  return (
    <DataGrid
      table={table}
      recordCount={instances.length}
      isLoading={isLoading}
      loadingMode="skeleton"
      tableLayout={{
        dense: true,
        rowBorder: true,
        headerBackground: true,
        headerSticky: true,
        width: "auto" as const,
      }}
      tableClassNames={{ header: MONO_HEADER, body: MONO_BODY }}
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
