import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { MoreHorizontal, Shield } from "lucide-react";
import { Link } from "react-router-dom";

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
import type { FirewallRule, OrgFirewall } from "@/hooks/useFirewalls";

export function summarizeOpenPorts(rules?: FirewallRule[]): string {
  if (!rules || rules.length === 0) return "None";
  const ports = rules
    .filter((r) => String(r.action || "").toUpperCase() === "ACCEPT")
    .map((r) => r.ports || r.protocol || "")
    .filter(Boolean);
  return ports.length ? ports.join(", ") : "None";
}

export function firewallManagePath(fw: OrgFirewall): string {
  return `/firewalls/${fw.id}`;
}

function statusBadge(status: string) {
  const s = String(status || "").toLowerCase();
  const variant =
    s === "enabled" || s === "ok"
      ? "success-light"
      : s === "disabled"
        ? "secondary"
        : "warning-light";
  return (
    <Badge variant={variant} className="font-normal">
      {status || "unknown"}
    </Badge>
  );
}

function attachedSummary(fw: OrgFirewall) {
  if (fw.unattached || fw.devices.length === 0) {
    return <Badge variant="warning-light">Unattached</Badge>;
  }
  const labels = fw.devices.map((d) => d.serverLabel).filter(Boolean);
  if (labels.length <= 2) return labels.join(", ");
  return `${labels.slice(0, 2).join(", ")} +${labels.length - 2}`;
}

interface FirewallsTableProps {
  firewalls: OrgFirewall[];
  isLoading?: boolean;
}

export function FirewallsTable({ firewalls, isLoading }: FirewallsTableProps) {
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<OrgFirewall>[]>(
    () => [
      {
        accessorKey: "label",
        header: ({ column }) => (
          <DataGridColumnHeader title="Label" column={column} />
        ),
        cell: ({ row }) => (
          <span className="font-medium">
            {row.original.label || `Firewall ${row.original.id}`}
          </span>
        ),
      },
      {
        id: "attached_to",
        accessorFn: (row) => row.devices.map((d) => d.serverLabel).join(", "),
        header: ({ column }) => (
          <DataGridColumnHeader title="Attached to" column={column} />
        ),
        cell: ({ row }) => (
          <span className="text-sm">{attachedSummary(row.original)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => (
          <DataGridColumnHeader title="Status" column={column} />
        ),
        cell: ({ row }) => statusBadge(row.original.status),
      },
      {
        id: "open_ports",
        accessorFn: (row) => summarizeOpenPorts(row.rules?.inbound),
        header: ({ column }) => (
          <DataGridColumnHeader title="Open ports" column={column} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs">
            {summarizeOpenPorts(row.original.rules?.inbound)}
          </span>
        ),
      },
      {
        id: "inbound_rules",
        accessorFn: (row) => row.rules?.inbound?.length ?? 0,
        header: ({ column }) => (
          <DataGridColumnHeader title="Inbound" column={column} />
        ),
        cell: ({ row }) => {
          const count = row.original.rules?.inbound?.length ?? 0;
          return (
            <span className="tabular-nums">
              {count} rule{count === 1 ? "" : "s"}
            </span>
          );
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const fw = row.original;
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
                <DropdownMenuItem asChild>
                  <Link to={firewallManagePath(fw)}>
                    <Shield className="mr-2 h-4 w-4" />
                    Manage
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
        meta: { className: "w-[60px]" },
      },
    ],
    [],
  );

  const table = useReactTable({
    data: firewalls,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (row) => String(row.id),
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  const mobileCards = firewalls.map((fw) => (
    <Card key={fw.id} className="border-l-2 border-l-primary/40">
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-medium">{fw.label || `Firewall ${fw.id}`}</p>
            <p className="font-mono text-xs text-muted-foreground">
              {summarizeOpenPorts(fw.rules?.inbound)}
            </p>
          </div>
          {statusBadge(fw.status)}
        </div>
        <p className="text-sm text-muted-foreground">
          {attachedSummary(fw)}
          {" · "}
          {fw.rules?.inbound?.length ?? 0} inbound rule
          {(fw.rules?.inbound?.length ?? 0) === 1 ? "" : "s"}
        </p>
        <Button asChild size="sm" variant="outline">
          <Link to={firewallManagePath(fw)}>
            <Shield className="mr-2 h-4 w-4" />
            Manage
          </Link>
        </Button>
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
              No firewalls found.
            </CardContent>
          </Card>
        )}
      </div>
      <div className="hidden lg:block">
        <DataGrid
          table={table}
          recordCount={firewalls.length}
          isLoading={isLoading}
          loadingMode="skeleton"
          emptyMessage={
            <Empty className="bg-transparent py-10">
              <EmptyHeader>
                <EmptyTitle>No results found</EmptyTitle>
                <EmptyDescription>
                  No firewalls match your filters. Try adjusting your search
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
              <FrameTitle>Firewalls</FrameTitle>
              <Badge variant="secondary" className="tabular-nums">
                {firewalls.length}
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
