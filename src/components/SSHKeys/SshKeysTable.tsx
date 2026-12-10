import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { Loader2, MoreHorizontal, Trash2 } from "lucide-react";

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
import { cn } from "@/lib/utils";
import type { OrganizationSSHKey } from "@/types/organizations";

interface SshKeysTableProps {
  keys: OrganizationSSHKey[];
  isLoading?: boolean;
  highlightedKeyId?: string | null;
  deletingKeyId?: string | null;
  onDelete: (key: OrganizationSSHKey) => void;
  getProviderCount: (key: OrganizationSSHKey) => number;
  getCreatorDisplayName: (key: OrganizationSSHKey) => string;
  formatDate: (dateString: string) => string;
}

export function SshKeysTable({
  keys,
  isLoading,
  highlightedKeyId,
  deletingKeyId,
  onDelete,
  getProviderCount,
  getCreatorDisplayName,
  formatDate,
}: SshKeysTableProps) {
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<OrganizationSSHKey>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <DataGridColumnHeader title="Label" column={column} />
        ),
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <span className="font-medium">{row.original.name}</span>
            {highlightedKeyId === row.original.id ? (
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wide">
                Selected
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "fingerprint",
        header: ({ column }) => (
          <DataGridColumnHeader title="Fingerprint" column={column} />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs truncate max-w-[240px] inline-block">
            {row.original.fingerprint}
          </span>
        ),
      },
      {
        id: "providers",
        accessorFn: (row) => getProviderCount(row),
        header: ({ column }) => (
          <DataGridColumnHeader title="Providers" column={column} />
        ),
        cell: ({ row }) => {
          const count = getProviderCount(row.original);
          return (
            <Badge variant="secondary" className="tabular-nums">
              {count} {count === 1 ? "Provider" : "Providers"}
            </Badge>
          );
        },
      },
      {
        id: "creator",
        accessorFn: (row) => getCreatorDisplayName(row),
        header: ({ column }) => (
          <DataGridColumnHeader title="Added by" column={column} />
        ),
        cell: ({ row }) => (
          <span className="text-sm">{getCreatorDisplayName(row.original)}</span>
        ),
      },
      {
        accessorKey: "created_at",
        header: ({ column }) => (
          <DataGridColumnHeader title="Created" column={column} />
        ),
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const key = row.original;
          const isDeleting = deletingKeyId === key.id;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0" disabled={isDeleting}>
                  {isDeleting ? (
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
                  onClick={() => onDelete(key)}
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
    [
      deletingKeyId,
      formatDate,
      getCreatorDisplayName,
      getProviderCount,
      highlightedKeyId,
      onDelete,
    ],
  );

  const table = useReactTable({
    data: keys,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });

  const mobileCards = keys.map((key) => {
    const providers = getProviderCount(key);
    return (
      <Card
        key={key.id}
        data-testid={`ssh-key-card-${key.id}`}
        data-selected={highlightedKeyId === key.id ? "true" : "false"}
        className={cn(
          "border-l-2 border-l-primary/40",
          highlightedKeyId === key.id && "border-l-primary/60 ring-1 ring-primary/30",
        )}
      >
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">{key.name}</p>
              <p className="font-mono text-xs text-muted-foreground truncate max-w-[240px]">
                {key.fingerprint}
              </p>
            </div>
            <Badge variant="secondary" className="tabular-nums">
              {providers} {providers === 1 ? "Provider" : "Providers"}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Added by {getCreatorDisplayName(key)} · {formatDate(key.created_at)}
          </p>
          <Button
            size="sm"
            variant="outline"
            className="text-destructive self-start"
            onClick={() => onDelete(key)}
            disabled={deletingKeyId === key.id}
          >
            {deletingKeyId === key.id ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="mr-2 h-4 w-4" />
            )}
            Delete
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
              No SSH keys found.
            </CardContent>
          </Card>
        )}
      </div>
      <div className="hidden lg:block">
        <DataGrid
          table={table}
          recordCount={keys.length}
          isLoading={isLoading}
          loadingMode="skeleton"
          emptyMessage={
            <Empty className="bg-transparent py-10">
              <EmptyHeader>
                <EmptyTitle>No results found</EmptyTitle>
                <EmptyDescription>
                  No SSH keys match your filters. Try adjusting your search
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
              <FrameTitle>SSH Keys</FrameTitle>
              <Badge variant="secondary" className="tabular-nums">
                {keys.length}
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
