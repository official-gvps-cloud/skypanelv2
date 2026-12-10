import { useEffect, useState } from "react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, AlertTriangle } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export interface CreateRefundDefaults {
  organizationId?: string;
  userId?: string;
  amount?: number;
  currency?: string;
  reason?: string;
  originalTransactionId?: string;
}

interface CreateRefundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaults?: CreateRefundDefaults;
  onCreated?: () => void;
}

interface RefundContext {
  walletBalance: number;
  captureAmount: number;
  alreadyRefunded: number;
  maxRefundable: number;
  captureIdResolved: string | null;
  currency: string;
}

/**
 * Reusable "Create Refund" form, posting to the existing admin-only
 * POST /admin/refunds route. Used both as a standalone action (Refunds tab)
 * and prefilled from a specific transaction row (Transactions tab).
 *
 * When an org + original transaction are supplied, the dialog fetches the
 * refundable context (wallet balance, capture amount, already-refunded total)
 * from GET /admin/refunds/context so the admin sees the max-refundable amount
 * BEFORE confirming — the refund will be capped to this at process time so the
 * wallet never goes negative.
 */
export function CreateRefundDialog({ open, onOpenChange, defaults, onCreated }: CreateRefundDialogProps) {
  const [organizationId, setOrganizationId] = useState(defaults?.organizationId ?? "");
  const [userId, setUserId] = useState(defaults?.userId ?? "");
  const [originalTransactionId, setOriginalTransactionId] = useState(
    defaults?.originalTransactionId ?? "",
  );
  const [amount, setAmount] = useState(defaults?.amount != null ? String(defaults.amount) : "");
  const [currency, setCurrency] = useState(defaults?.currency ?? "USD");
  const [reason, setReason] = useState(defaults?.reason ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [context, setContext] = useState<RefundContext | null>(null);
  const [contextLoading, setContextLoading] = useState(false);

  useEffect(() => {
    if (open) {
      setOrganizationId(defaults?.organizationId ?? "");
      setUserId(defaults?.userId ?? "");
      setOriginalTransactionId(defaults?.originalTransactionId ?? "");
      setAmount(defaults?.amount != null ? String(defaults.amount) : "");
      setCurrency(defaults?.currency ?? "USD");
      setReason(defaults?.reason ?? "");
      setContext(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Fetch the refundable context (wallet balance, capture amount, max refundable)
  // whenever both org + original transaction are present. This lets the admin
  // see exactly how much can be returned before the deposit's consumed portion
  // makes the refund impossible.
  useEffect(() => {
    if (!open || !organizationId) {
      setContext(null);
      return;
    }
    let cancelled = false;
    setContextLoading(true);
    const params = new URLSearchParams({ organization_id: organizationId });
    if (originalTransactionId) params.set("original_transaction_id", originalTransactionId);
    apiClient
      .get<RefundContext>(`/admin/refunds/context?${params.toString()}`)
      .then((data) => {
        if (!cancelled) setContext(data);
      })
      .catch(() => {
        if (!cancelled) setContext(null);
      })
      .finally(() => {
        if (!cancelled) setContextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, organizationId, originalTransactionId]);

  const requestedAmount = parseFloat(amount) || 0;
  const willBeCapped = context != null && requestedAmount > context.maxRefundable;

  const handleSubmit = async () => {
    if (!organizationId || !userId || !amount || !reason) {
      toast.error("Organization ID, User ID, amount, and reason are all required");
      return;
    }

    setSubmitting(true);
    try {
      const work = apiClient.post("/admin/refunds", {
        organization_id: organizationId,
        user_id: userId,
        original_transaction_id: originalTransactionId || undefined,
        amount: parseFloat(amount),
        currency,
        reason,
      });
      toast.promise(work, {
        loading: "Creating refund…",
        success: "Refund created",
        error: (e: any) => e?.message || "Failed to create refund",
      });
      await work;
      onOpenChange(false);
      onCreated?.();
    } catch {
      // toast.promise already surfaced
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Create Refund</DialogTitle>
          <DialogDescription>
            Issue a refund request. Once created, process it from the Refunds tab to trigger the wallet payout
            or wallet credit. The refund is debited from the customer's wallet and returned to their
            the wallet — it will never drive the wallet negative.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <Label htmlFor="refund-org-id">Organization ID</Label>
            <Input
              id="refund-org-id"
              value={organizationId}
              onChange={(e) => setOrganizationId(e.target.value)}
              placeholder="Organization UUID"
              disabled={!!defaults?.organizationId}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="refund-user-id">User ID</Label>
            <Input
              id="refund-user-id"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="User UUID"
              disabled={!!defaults?.userId}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="refund-txn-id">Original Transaction ID</Label>
            <Input
              id="refund-txn-id"
              value={originalTransactionId}
              onChange={(e) => setOriginalTransactionId(e.target.value)}
              placeholder="payment_transactions UUID (optional but recommended)"
              disabled={!!defaults?.originalTransactionId}
            />
            <p className="text-xs text-muted-foreground">
              Links the refund to the original transaction record.
            </p>
          </div>

          {/* Refundable context hint */}
          {contextLoading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking refundable balance…
            </div>
          )}
          {!contextLoading && context && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Wallet balance</span>
                <span className="font-medium">{formatCurrency(context.walletBalance)}</span>
              </div>
              {originalTransactionId && context.captureAmount > 0 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Original deposit</span>
                    <span className="font-medium">{formatCurrency(context.captureAmount)}</span>
                  </div>
                  {context.alreadyRefunded > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Already refunded</span>
                      <span className="font-medium">{formatCurrency(context.alreadyRefunded)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-border pt-1 mt-1">
                    <span className="font-medium">Max refundable</span>
                    <span className="font-bold text-primary">{formatCurrency(context.maxRefundable)}</span>
                  </div>
                </>
              )}
              {originalTransactionId && context.captureAmount === 0 && (
                <p className="text-xs text-muted-foreground">
                  Transaction has no recorded amount.
                </p>
              )}
              {context.maxRefundable <= 0 && (
                <p className="text-xs text-destructive">
                  Nothing is refundable — the deposit has been fully consumed by usage.
                </p>
              )}
            </div>
          )}

          {/* Capping warning */}
          {willBeCapped && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>
                The requested {formatCurrency(requestedAmount)} exceeds the max refundable{" "}
                {formatCurrency(context!.maxRefundable)}. The refund will be capped to{" "}
                {formatCurrency(context!.maxRefundable)} at processing time.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <Label htmlFor="refund-amount">Amount</Label>
              <Input
                id="refund-amount"
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="refund-currency">Currency</Label>
              <Input
                id="refund-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="refund-reason">Reason</Label>
            <Textarea
              id="refund-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for this refund"
              rows={3}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create Refund
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
