import { useMemo, useState } from "react";
import type { ColumnDef, PaginationState } from "@tanstack/react-table";
import {
  useEnhanceAdminSubscriptions,
  useEnhanceAdminSubscriptionHealth,
} from "@/hooks/useEnhanceAdmin";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useQueryClient } from "@tanstack/react-query";
import {
  DataTable,
  DataTableColumnHeader,
  type FilterSidebarValues,
} from "@/components/data-table";
import { classifyHostingCard } from "@/lib/hostingSubscriptionStatus";

interface Subscription {
  id: string;
  organization_name: string;
  domain: string;
  plan_name: string;
  status: "active" | "suspended" | "cancelled" | "error" | "provisioning" | string;
  next_billing_at: string;
  price_monthly?: string | number | null;
  latest_billing_status?: string | null;
  latest_billing_failure_reason?: string | null;
  latest_invoice_id?: string | null;
  error_reason?: string | null;
  status_label?: string | null;
  display_status?: string | null;
  is_ended?: boolean;
  enhance_sync_missing?: boolean;
  needs_attention?: boolean;
  cancelled_at?: string | null;
}

const EMPTY_SUBSCRIPTIONS: Subscription[] = [];
const STATUS_FILTERS = [
  {
    id: "status",
    label: "Status",
    options: [
      { value: "attention", label: "Needs attention" },
      { value: "active", label: "Active" },
      { value: "suspended", label: "Suspended" },
      { value: "error", label: "Error" },
      { value: "cancelled", label: "Cancelled" },
    ],
  },
];

export function UserHostingList() {
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 10,
  });
  const [filterValues, setFilterValues] = useState<FilterSidebarValues>({});
  const [actingId, setActingId] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<Subscription | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("Admin wallet credit refund");
  const [cancelTarget, setCancelTarget] = useState<Subscription | null>(null);

  const statusFilter = filterValues.status?.[0] ?? "all";
  const { data, isLoading } = useEnhanceAdminSubscriptions({
    page: pagination.pageIndex + 1,
    limit: pagination.pageSize,
    status: statusFilter,
  });
  const { data: health } = useEnhanceAdminSubscriptionHealth();
  const queryClient = useQueryClient();

  const subscriptions: Subscription[] = data?.subscriptions?.length
    ? data.subscriptions
    : EMPTY_SUBSCRIPTIONS;
  const totalPages = Math.max(1, data?.pagination?.totalPages ?? 1);
  const isActing = (subId: string) => actingId?.startsWith(`${subId}:`) ?? false;

  const refreshSubscriptions = async () => {
    await queryClient.invalidateQueries({ queryKey: ["enhance-admin", "subscriptions"] });
  };

  const handleSuspend = async (subId: string) => {
    setActingId(`${subId}:suspend`);
    try {
      await apiClient.post(`/admin/enhance/subscriptions/${subId}/suspend`);
      toast.short("Subscription suspended");
      await refreshSubscriptions();
    } catch (error: any) {
      toast.errorDescribed("Failed to suspend subscription", error?.message || "Unknown error");
    } finally {
      setActingId(null);
    }
  };

  const handleUnsuspend = async (subId: string) => {
    setActingId(`${subId}:unsuspend`);
    try {
      await apiClient.post(`/admin/enhance/subscriptions/${subId}/unsuspend`);
      toast.short("Subscription unsuspended");
      await refreshSubscriptions();
    } catch (error: any) {
      toast.errorDescribed("Failed to unsuspend subscription", error?.message || "Unknown error");
    } finally {
      setActingId(null);
    }
  };

  const handleRetryBilling = async (subId: string) => {
    setActingId(`${subId}:retry`);
    try {
      const response = await apiClient.post<{ invoiceId?: string | null }>(
        `/admin/enhance/subscriptions/${subId}/retry-billing`
      );
      toast.short("Billing retry completed");
      if (response.invoiceId) {
        window.location.href = `/billing/invoice/${response.invoiceId}`;
      }
      await refreshSubscriptions();
    } catch (error: any) {
      toast.errorDescribed("Failed to retry billing", error?.message || "Unknown error");
    } finally {
      setActingId(null);
    }
  };

  const handleGenerateInvoice = async (subId: string) => {
    setActingId(`${subId}:invoice`);
    try {
      const response = await apiClient.post<{ invoiceId?: string | null }>(
        `/admin/enhance/subscriptions/${subId}/invoice`
      );
      toast.short("Invoice ready");
      if (response.invoiceId) {
        window.location.href = `/billing/invoice/${response.invoiceId}`;
      }
      await refreshSubscriptions();
    } catch (error: any) {
      toast.errorDescribed("Failed to generate invoice", error?.message || "Unknown error");
    } finally {
      setActingId(null);
    }
  };

  const handleCreditRefundClick = (sub: Subscription) => {
    setRefundTarget(sub);
    setRefundAmount("");
    setRefundReason("Admin wallet credit refund");
  };

  const handleRefundDialogClose = (open: boolean) => {
    if (!open && !isActing(refundTarget?.id ?? "")) {
      setRefundTarget(null);
    }
  };

  const handleCreditRefundConfirm = async () => {
    if (!refundTarget) return;
    const amount = Number(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter a positive refund amount");
      return;
    }
    const reason = refundReason.trim() || "Admin wallet credit refund";

    setActingId(`${refundTarget.id}:refund`);
    try {
      await apiClient.post(`/admin/enhance/subscriptions/${refundTarget.id}/refund`, {
        amount,
        reason,
      });
      toast.critical("Wallet credit issued");
      setRefundTarget(null);
      await refreshSubscriptions();
    } catch (error: any) {
      toast.errorDescribed("Failed to issue hosting refund", error?.message || "Unknown error");
    } finally {
      setActingId(null);
    }
  };

  const handleSyncStatus = async (subId: string) => {
    setActingId(`${subId}:sync`);
    try {
      const response = await apiClient.post<{
        next_status?: string;
        previous_status?: string;
        missing_on_enhance?: boolean;
        error_reason?: string | null;
      }>(`/admin/enhance/subscriptions/${subId}/sync-status`, {});
      const next = response.next_status || "unchanged";
      toast.short(
        response.missing_on_enhance
          ? `Synced — ${next} (missing on Enhance)`
          : `Synced — ${next}`,
      );
      if (response.error_reason && next === response.previous_status) {
        toast.errorDescribed("Enhance lookup note", response.error_reason);
      }
      await refreshSubscriptions();
    } catch (error: any) {
      toast.errorDescribed("Failed to sync from Enhance", error?.message || "Unknown error");
    } finally {
      setActingId(null);
    }
  };

  const handleMarkCanceledConfirm = async () => {
    if (!cancelTarget) return;
    setActingId(`${cancelTarget.id}:mark-canceled`);
    try {
      await apiClient.post(`/admin/enhance/subscriptions/${cancelTarget.id}/mark-canceled`, {});
      toast.short("Marked as canceled");
      setCancelTarget(null);
      await refreshSubscriptions();
    } catch (error: any) {
      toast.errorDescribed("Failed to mark canceled", error?.message || "Unknown error");
    } finally {
      setActingId(null);
    }
  };

  const statusBadgeVariant = (kind: string) => {
    switch (kind) {
      case "active":
        return "default";
      case "suspended":
        return "secondary";
      case "error":
        return "destructive";
      case "cancelled":
        return "outline";
      default:
        return "secondary";
    }
  };

  const billingBadgeVariant = (status: string | null | undefined) => {
    switch (status) {
      case "failed":
        return "destructive";
      case "paid":
      case "refunded":
        return "default";
      case "pending":
        return "secondary";
      default:
        return "outline";
    }
  };

  const columns = useMemo<ColumnDef<Subscription>[]>(
    () => [
      {
        accessorKey: "organization_name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Organization" />,
        cell: ({ row }) => <span className="font-medium">{row.original.organization_name}</span>,
      },
      {
        accessorKey: "domain",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Domain" />,
      },
      {
        accessorKey: "plan_name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Plan" />,
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => {
          const classified = classifyHostingCard(row.original);
          return (
            <div className="space-y-1">
              <Badge variant={statusBadgeVariant(classified.kind)}>{classified.label}</Badge>
              {row.original.enhance_sync_missing && classified.kind !== "cancelled" ? (
                <div className="text-[11px] text-amber-700 dark:text-amber-400">Missing on Enhance</div>
              ) : null}
              {classified.errorReason ? (
                <div className="max-w-44 truncate text-xs text-destructive">{classified.errorReason}</div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "billing",
        accessorFn: (row) => row.latest_billing_status || "not billed",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Billing" />,
        cell: ({ row }) => (
          <div className="space-y-1">
            <Badge variant={billingBadgeVariant(row.original.latest_billing_status) as any}>
              {row.original.latest_billing_status || "not billed"}
            </Badge>
            {row.original.latest_billing_failure_reason ? (
              <div className="max-w-44 truncate text-xs text-destructive">
                {row.original.latest_billing_failure_reason}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "next_billing_at",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Next Billing" />,
        cell: ({ row }) => {
          const classified = classifyHostingCard(row.original);
          if (!classified.showRunway) return "—";
          return row.original.next_billing_at
            ? new Date(row.original.next_billing_at).toLocaleDateString()
            : "—";
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const sub = row.original;
          const classified = classifyHostingCard(sub);
          return (
            <div className="flex flex-wrap items-center justify-end gap-2" onClick={(event) => event.stopPropagation()}>
              {sub.status === "active" ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isActing(sub.id)}
                  onClick={() => handleSuspend(sub.id)}
                >
                  {actingId === `${sub.id}:suspend` ? <Loader2 className="h-4 w-4 animate-spin" /> : "Suspend"}
                </Button>
              ) : null}
              {sub.status === "suspended" ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isActing(sub.id)}
                  onClick={() => handleUnsuspend(sub.id)}
                >
                  {actingId === `${sub.id}:unsuspend` ? <Loader2 className="h-4 w-4 animate-spin" /> : "Unsuspend"}
                </Button>
              ) : null}
              {sub.status === "suspended" || sub.latest_billing_status === "failed" ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isActing(sub.id)}
                  onClick={() => handleRetryBilling(sub.id)}
                >
                  Retry
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={isActing(sub.id)}
                onClick={() => handleSyncStatus(sub.id)}
              >
                {actingId === `${sub.id}:sync` ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sync"}
              </Button>
              {classified.kind !== "cancelled" && sub.status !== "cancelled" ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isActing(sub.id)}
                  onClick={() => setCancelTarget(sub)}
                >
                  Mark canceled
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={isActing(sub.id)}
                onClick={() => handleGenerateInvoice(sub.id)}
              >
                Invoice
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={isActing(sub.id)}
                onClick={() => handleCreditRefundClick(sub)}
              >
                Credit
              </Button>
            </div>
          );
        },
      },
    ],
    [actingId],
  );

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">Hosting Subscriptions</h2>
      {(health?.needs_attention ?? 0) > 0 && statusFilter !== "attention" ? (
        <div className="flex flex-col gap-2 border border-amber-500/30 bg-amber-500/10 p-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm">
            {health?.needs_attention === 1
              ? "1 subscription needs attention (error or missing on Enhance)."
              : `${health?.needs_attention} subscriptions need attention (error or missing on Enhance).`}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setFilterValues({ status: ["attention"] });
              setPagination((prev) => ({ ...prev, pageIndex: 0 }));
            }}
          >
            Show needs attention
          </Button>
        </div>
      ) : null}
      <DataTable
        columns={columns}
        data={subscriptions}
        isLoading={isLoading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search organization, domain, or plan…"
        getSearchText={(sub) =>
          `${sub.organization_name} ${sub.domain} ${sub.plan_name} ${sub.status}`
        }
        filters={STATUS_FILTERS}
        filterValues={filterValues}
        onFilterValuesChange={(next) => {
          setFilterValues(next);
          setPagination((prev) => ({ ...prev, pageIndex: 0 }));
        }}
        manualPagination
        pageCount={totalPages}
        pagination={pagination}
        onPaginationChange={setPagination}
        pageSizeOptions={[10, 25, 50]}
        emptyState={<span className="text-sm text-muted-foreground">No subscriptions found.</span>}
      />

      <Dialog open={!!refundTarget} onOpenChange={handleRefundDialogClose}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Issue Wallet Credit</DialogTitle>
            <DialogDescription>
              Credits <strong>{refundTarget?.organization_name}</strong>'s wallet for{" "}
              <strong>{refundTarget?.domain}</strong>. This does not reverse a crypto payment — it adds
              wallet balance the org can use toward future hosting billing.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="refund-amount">Amount (USD)</Label>
              <Input
                id="refund-amount"
                type="number"
                min={0.01}
                step={0.01}
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                placeholder="0.00"
                disabled={isActing(refundTarget?.id ?? "")}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="refund-reason">Reason</Label>
              <Input
                id="refund-reason"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Admin wallet credit refund"
                disabled={isActing(refundTarget?.id ?? "")}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRefundTarget(null)}
              disabled={isActing(refundTarget?.id ?? "")}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleCreditRefundConfirm}
              disabled={isActing(refundTarget?.id ?? "") || !refundAmount}
            >
              {isActing(refundTarget?.id ?? "") ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Issuing…
                </>
              ) : (
                "Issue Credit"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!cancelTarget}
        onOpenChange={(open) => {
          if (!open && !isActing(cancelTarget?.id ?? "")) setCancelTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark subscription as canceled?</AlertDialogTitle>
            <AlertDialogDescription>
              This only updates SkyPanel for <strong>{cancelTarget?.domain ?? "this site"}</strong>.
              It does not delete the Enhance website, retry billing, or credit the wallet.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isActing(cancelTarget?.id ?? "")}>Keep status</AlertDialogCancel>
            <AlertDialogAction
              disabled={isActing(cancelTarget?.id ?? "")}
              onClick={(event) => {
                event.preventDefault();
                void handleMarkCanceledConfirm();
              }}
            >
              {actingId === `${cancelTarget?.id}:mark-canceled` ? "Marking…" : "Mark canceled"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
