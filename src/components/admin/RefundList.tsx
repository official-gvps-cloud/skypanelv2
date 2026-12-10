import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RefreshCw, DollarSign, Plus } from "lucide-react";
import { toast } from "@/lib/toast";
import { useQuery } from "@tanstack/react-query";
import { CreateRefundDialog } from "@/components/admin/billing/CreateRefundDialog";
import { formatCurrency } from "@/lib/formatters";
import {
  DataTable,
  DataTableColumnHeader,
  type FilterSidebarValues,
} from "@/components/data-table";

const EMPTY_REFUNDS: any[] = [];
const REFUND_FILTERS = [
  {
    id: "status",
    label: "Status",
    options: [
      { value: "pending", label: "Pending" },
      { value: "processing", label: "Processing" },
      { value: "completed", label: "Completed" },
      { value: "failed", label: "Failed" },
      { value: "cancelled", label: "Cancelled" },
    ],
  },
];

export function RefundList() {
  const [filterValues, setFilterValues] = useState<FilterSidebarValues>({});
  const [createOpen, setCreateOpen] = useState(false);
  const status = filterValues.status?.[0] ?? "";

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["refunds", status],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      params.set("limit", "50");
      const res = await apiClient.get(`/admin/refunds?${params.toString()}`);
      return res as { refunds: any[] };
    },
  });

  const handleProcess = async (id: string) => {
    try {
      const work = (async () => {
        const result = await apiClient.post(`/admin/refunds/${id}/process`, {});
        if (!result.success) {
          throw new Error(result.message || "Failed to process refund");
        }
        await refetch();
        return result;
      })();
      toast.promise(work, {
        loading: "Processing refund…",
        success: (result: any) => result.message || "Refund processed",
        error: (e: any) => e?.message || "Failed to process refund",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    }
  };

  const handleCancel = async (id: string) => {
    try {
      const work = (async () => {
        await apiClient.post(`/admin/refunds/${id}/cancel`, {});
        await refetch();
      })();
      toast.promise(work, {
        loading: "Cancelling refund…",
        success: "Refund cancelled",
        error: (e: any) => e?.message || "Failed to cancel refund",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    }
  };

  const refunds = data?.refunds?.length ? data.refunds : EMPTY_REFUNDS;

  const columns = useMemo<ColumnDef<any>[]>(
    () => [
      {
        accessorKey: "amount",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
        cell: ({ row }) => {
          const refund = row.original;
          const meta = typeof refund.metadata === "string" ? JSON.parse(refund.metadata) : refund.metadata;
          const isCapped = meta?.capped === true;
          const requestedAmount = meta?.requested_amount;
          return (
            <div className="flex flex-wrap items-center gap-2">
              <DollarSign className="h-4 w-4 text-muted-foreground" />
              <span className="font-medium">{formatCurrency(refund.amount)}</span>
              {isCapped && requestedAmount != null ? (
                <Badge variant="outline" className="border-amber-500/40 text-amber-600">
                  Capped from {formatCurrency(requestedAmount)}
                </Badge>
              ) : null}
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.status === "completed"
                ? "default"
                : row.original.status === "failed"
                  ? "destructive"
                  : row.original.status === "pending"
                    ? "outline"
                    : "secondary"
            }
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        accessorKey: "organization_name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Organization" />,
      },
      {
        accessorKey: "user_email",
        header: ({ column }) => <DataTableColumnHeader column={column} title="User" />,
      },
      {
        accessorKey: "reason",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Reason" />,
      },
      {
        accessorKey: "created_at",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Created" />,
        cell: ({ row }) => new Date(row.original.created_at).toLocaleString(),
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) =>
          row.original.status === "pending" ? (
            <div className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
              <Button size="sm" onClick={() => handleProcess(row.original.id)}>
                Process
              </Button>
              <Button size="sm" variant="outline" onClick={() => handleCancel(row.original.id)}>
                Cancel
              </Button>
            </div>
          ) : null,
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={refunds}
        isLoading={isLoading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search refunds…"
        getSearchText={(refund) =>
          `${refund.organization_name ?? ""} ${refund.user_email ?? ""} ${refund.reason ?? ""} ${refund.status ?? ""}`
        }
        filters={REFUND_FILTERS}
        filterValues={filterValues}
        onFilterValuesChange={setFilterValues}
        toolbar={
          <>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Create Refund
            </Button>
          </>
        }
        emptyState={<span className="text-sm text-muted-foreground">No refunds found.</span>}
      />
      <CreateRefundDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={() => refetch()} />
    </div>
  );
}
