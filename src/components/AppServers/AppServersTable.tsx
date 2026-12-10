import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { CopyIcon } from "lucide-react";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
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
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/reui/badge";
import { PlatformServerStatus, platformCancelCopy } from "@/lib/platformStatus";
import { CycleRemaining } from "@/components/services/RemainingIndicator";
import { toast } from "@/lib/toast";

export type PlatformServerRow = {
  id: string;
  label: string;
  status: string;
  rdns_hostname?: string | null;
  ipv4?: string | null;
  deploy_type?: string;
  plan_name?: string | null;
  period_end?: string | null;
  cancel_at_period_end?: boolean;
  agent_connected?: boolean | null;
};

export function AppServersTable({
  servers,
  isLoading,
  onOpen,
}: {
  servers: PlatformServerRow[];
  isLoading?: boolean;
  onOpen: (id: string) => void;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const copy = (value: string) => {
    void navigator.clipboard.writeText(value);
    toast.success("Copied");
  };

  const columns = useMemo<ColumnDef<PlatformServerRow>[]>(
    () => [
      {
        accessorKey: "label",
        header: ({ column }) => <DataGridColumnHeader title="Server" column={column} />,
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.label}</div>
            <div className="font-mono text-xs text-muted-foreground">
              {row.original.rdns_hostname || "hostname pending"}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
        cell: ({ row }) => (
          <PlatformServerStatus
            status={row.original.status}
            agentConnected={row.original.agent_connected}
          />
        ),
      },
      {
        accessorKey: "ipv4",
        header: ({ column }) => <DataGridColumnHeader title="IPv4" column={column} />,
        cell: ({ row }) => {
          const ip = row.original.ipv4;
          if (!ip) return <span className="text-muted-foreground">pending</span>;
          return (
            <span className="inline-flex items-center gap-1 font-mono text-xs">
              {ip}
              <Button
                size="sm"
                variant="ghost"
                className="h-6 w-6 p-0"
                onClick={(e) => {
                  e.stopPropagation();
                  copy(ip);
                }}
              >
                <CopyIcon className="h-3 w-3" />
              </Button>
            </span>
          );
        },
      },
      {
        accessorKey: "deploy_type",
        header: ({ column }) => <DataGridColumnHeader title="Deploy" column={column} />,
        cell: ({ row }) => <Badge variant="secondary">{row.original.deploy_type}</Badge>,
      },
      {
        accessorKey: "plan_name",
        header: ({ column }) => <DataGridColumnHeader title="Plan" column={column} />,
        cell: ({ row }) => row.original.plan_name || "—",
      },
      {
        accessorKey: "period_end",
        header: ({ column }) => <DataGridColumnHeader title="Period end" column={column} />,
        cell: ({ row }) => {
          if (row.original.cancel_at_period_end) {
            return (
              <span className="text-sm text-muted-foreground">
                {platformCancelCopy(row.original.period_end)}
              </span>
            );
          }
          return (
            <div className="space-y-1">
              <CycleRemaining iso={row.original.period_end} prefix="Period" />
              {row.original.period_end ? (
                <p className="text-[11px] text-muted-foreground">
                  {new Date(row.original.period_end).toLocaleDateString()}
                </p>
              ) : null}
            </div>
          );
        },
      },
    ],
    [],
  );

  const table = useReactTable({
    data: servers,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getRowId: (row) => row.id,
    initialState: { pagination: { pageSize: 10 } },
    state: { sorting },
    onSortingChange: setSorting,
  });

  return (
    <DataGrid
      table={table}
      recordCount={servers.length}
      isLoading={isLoading}
      loadingMode="skeleton"
      onRowClick={(row) => onOpen(row.id)}
      emptyMessage={
        <Empty className="bg-transparent py-10">
          <EmptyHeader>
            <EmptyTitle>No results found</EmptyTitle>
            <EmptyDescription>No servers match your filters.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      }
      tableLayout={{ dense: true, rowBorder: true, headerBackground: true, headerSticky: true, width: "auto" as const }}
      tableClassNames={{ header: "text-muted-foreground text-xs uppercase tracking-wide", body: "text-sm" }}
    >
      <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
        <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
          <FrameTitle>Servers</FrameTitle>
          <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 tabular-nums">
            {servers.length}
          </Badge>
        </FrameHeader>
        <FramePanel className="p-0 shadow-none">
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </FramePanel>
        <FrameFooter className="py-3 px-4 border-t border-border">
          <DataGridPagination sizes={[10, 20, 50]} />
        </FrameFooter>
      </Frame>
    </DataGrid>
  );
}
