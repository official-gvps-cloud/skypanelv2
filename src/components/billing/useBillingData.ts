/**
 * TanStack Query hooks for the /billing surface.
 *
 * Wraps the existing paymentService methods (no API changes — same methods,
 * same response shapes) so billing matches the rest of the app, which uses
 * TanStack Query everywhere (Volumes, VPSDetail, SSHKeys, Activity, …).
 *
 * The previous Billing.tsx held ~30 useState + 5 useEffect loaders and
 * reimplemented pagination/refresh by hand. These hooks replace that with
 * cache + stale-while-revalidate + centralized query-key invalidation.
 */

import {
  useMutation,
  useQuery,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";

import { toast } from "@/lib/toast";
import { isSpendTransaction } from "@/lib/spendAccounting";
import {
  paymentService,
  type BillingSummary,
  type VolumeBillingSnapshot,
  type VPSUptimeSummary,
  type WalletTransaction,
} from "@/services/paymentService";

/** Central query-key factory — invalidating `["billing"]` refreshes everything. */
export const billingKeys = {
  all: ["billing"] as const,
  wallet: () => [...billingKeys.all, "wallet"] as const,
  summary: () => [...billingKeys.all, "summary"] as const,
  uptime: () => [...billingKeys.all, "uptime"] as const,
  volumes: () => [...billingKeys.all, "volumes"] as const,
  transactions: (page: number, limit: number) =>
    [...billingKeys.all, "transactions", page, limit] as const,
  history: (page: number, limit: number, status: string) =>
    [...billingKeys.all, "history", page, limit, status] as const,
  invoices: (
    page: number,
    limit: number,
    status: string,
    type: string,
  ) => [...billingKeys.all, "invoices", page, limit, status, type] as const,
  monthlySpent: () => [...billingKeys.all, "monthly-spent"] as const,
  payramLatestIntent: () => [...billingKeys.all, "payram-latest-intent"] as const,
};

// -----------------------------------------------------------------------------
// Read hooks
// -----------------------------------------------------------------------------

/** Main wallet balance. Returns 0 when the API refuses (returns null). */
export function useWalletBalance() {
  return useQuery({
    queryKey: billingKeys.wallet(),
    queryFn: async () => {
      const balance = await paymentService.getWalletBalance();
      return balance?.balance ?? 0;
    },
    staleTime: 30_000,
  });
}

/**
 * Latest PayRam top-up intent (any status) — powers the pending-checkout
 * resume banner. Slow-poll: the signed webhook credits server-side, this
 * just keeps the banner's open/expired state honest.
 */
export function useLatestPayramIntent() {
  return useQuery({
    queryKey: billingKeys.payramLatestIntent(),
    queryFn: () => paymentService.getLatestPayramIntent(),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

/** Server-side billing summary (monthlyEstimate, totalSpentThisMonth, …). */
export function useBillingSummary() {
  return useQuery({
    queryKey: billingKeys.summary(),
    queryFn: async () => {
      const result = await paymentService.getBillingSummary();
      if (!result.success || !result.summary) {
        return null;
      }
      return result.summary as BillingSummary;
    },
    staleTime: 60_000,
  });
}

/** VPS uptime summary. Caller should gate on vpsEnabled. */
export function useVpsUptimeSummary(enabled: boolean) {
  return useQuery({
    queryKey: billingKeys.uptime(),
    queryFn: async () => {
      const result = await paymentService.getVPSUptimeSummary();
      if (!result.success || !result.data) {
        return null;
      }
      return result.data as VPSUptimeSummary;
    },
    enabled,
    staleTime: 60_000,
  });
}

/** Volume billing snapshot (pricing + active volumes + recent charges). */
export function useVolumesBilling(enabled: boolean) {
  return useQuery({
    queryKey: billingKeys.volumes(),
    queryFn: async (): Promise<VolumeBillingSnapshot | null> => {
      const result = await paymentService.getVolumesBilling();
      if (!result.success || !result.pricing) {
        if (result.error) {
          toast.errorDescribed("Operation failed", result.error);
        }
        return null;
      }
      return {
        pricing: result.pricing,
        volumes: result.volumes ?? [],
        charges: result.charges ?? [],
      };
    },
    enabled,
    staleTime: 60_000,
  });
}

/** Wallet transactions for a single page (server pagination). */
export function useWalletTransactions(
  page: number,
  itemsPerPage: number,
  enabled = true,
) {
  return useQuery({
    queryKey: billingKeys.transactions(page, itemsPerPage),
    queryFn: async () => {
      const offset = (page - 1) * itemsPerPage;
      const result = await paymentService.getWalletTransactions(
        itemsPerPage,
        offset,
      );
      return result as { transactions: WalletTransaction[]; hasMore: boolean };
    },
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

/** Payment history for a single page + status filter (server pagination). */
export function usePaymentHistory(
  page: number,
  itemsPerPage: number,
  status: string,
  enabled = true,
) {
  return useQuery({
    queryKey: billingKeys.history(page, itemsPerPage, status),
    queryFn: async () => {
      const offset = (page - 1) * itemsPerPage;
      const result = await paymentService.getPaymentHistory(
        itemsPerPage,
        offset,
        status || undefined,
      );
      return result;
    },
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

/**
 * Invoices for a single page + server-side status/type filters ("" = all).
 * Errors propagate from paymentService.getInvoices (they carry `.status`), so
 * a missing billing_view permission (403) settles into error state
 * immediately instead of retrying into the same wall.
 */
export function useInvoices(
  page: number,
  itemsPerPage: number,
  status: string,
  type: string,
) {
  return useQuery({
    queryKey: billingKeys.invoices(page, itemsPerPage, status, type),
    queryFn: async () => {
      const offset = (page - 1) * itemsPerPage;
      return paymentService.getInvoices(itemsPerPage, offset, {
        status: status || undefined,
        type: type || undefined,
      });
    },
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: (failureCount, error) =>
      (error as any)?.status === 403 ? false : failureCount < 2,
  });
}

// -----------------------------------------------------------------------------
// Monthly spend — consolidates the client-side walk previously inlined in
// Billing.tsx. Note: `src/lib/billingUtils.ts` exports a DIFFERENT helper
// (`getMonthlySpendWithFallback`) that's still used by Dashboard.tsx +
// MonthlyResetIndicator.tsx — do not delete that file.
// ----------------------------------------------------------------------------

export interface MonthlySpentResult {
  amount: number | null;
  loading: boolean;
  /** True when the client-computed value diverges from the server summary. */
  discrepancy: boolean;
  error: string | null;
}

/**
 * Walks wallet transactions (up to 20 pages of 100) and sums real spend
 * (`wallet_debit` only — not internal wallet_transfer) inside the current
 * calendar month, then compares against the server-side
 * `totalSpentThisMonth`.
 *
 * Server total is the display source of truth (see BillingStatCards). This
 * walk is an integrity check; include the server value in the query key so
 * a post-transfer summary refresh re-runs the comparison (avoids a sticky
 * false "Discrepancy" badge from a stale closed-over summary).
 */
export function useMonthlySpent(summary: BillingSummary | null | undefined) {
  const serverTotal = summary?.totalSpentThisMonth ?? null;
  const query = useQuery({
    queryKey: [...billingKeys.monthlySpent(), serverTotal],
    queryFn: async (): Promise<{ amount: number; discrepancy: boolean }> => {
      const now = new Date();
      // UTC calendar month — must match BillingService.getBillingSummary.
      const monthStart = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0),
      );
      const monthEnd = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999),
      );

      const pageSize = 100;
      let offset = 0;
      let hasMore = true;
      let pagesFetched = 0;
      const maxPages = 20;
      let monthlyTotal = 0;

      while (hasMore && pagesFetched < maxPages) {
        const result = await paymentService.getWalletTransactions(
          pageSize,
          offset,
        );
        const pageTxs = result.transactions || [];
        if (pageTxs.length === 0) break;

        for (const tx of pageTxs) {
          const created = parseDate(tx.createdAt);
          if (!created) continue;
          if (created >= monthStart && created <= monthEnd) {
            // Exclude internal main↔hosting transfers; only wallet_debit counts.
            if (isSpendTransaction(tx)) {
              monthlyTotal += Math.abs(tx.amount || 0);
            }
          }
        }

        hasMore = result.hasMore;
        offset += pageSize;
        pagesFetched += 1;
      }

      let discrepancy = false;
      if (typeof serverTotal === "number") {
        const diff = Math.abs(serverTotal - monthlyTotal);
        const threshold = Math.max(0.01, serverTotal * 0.005);
        discrepancy = diff > threshold;
      }

      return { amount: Number(monthlyTotal.toFixed(6)), discrepancy };
    },
    enabled: !!summary,
    staleTime: 120_000,
  });

  // Prefer the server total for display; client walk is integrity-only.
  // While the walk is in flight, still surface the server figure so transfers
  // don't flash a stale client total.
  const displayAmount =
    typeof serverTotal === "number"
      ? serverTotal
      : (query.data?.amount ?? null);

  // Don't block the spent card on the multi-page walk when the server total
  // is already available.
  const loading =
    typeof serverTotal === "number"
      ? false
      : query.isLoading || query.isFetching;

  const result: MonthlySpentResult & { refetch: typeof query.refetch } = {
    amount: displayAmount,
    loading,
    // Only show discrepancy after the walk has a result (avoid flash)
    discrepancy: query.data?.discrepancy ?? false,
    error: query.error ? "Failed to calculate monthly spend" : null,
    refetch: query.refetch,
  };
  return result;
}

function parseDate(dateString: string): Date | null {
  if (!dateString) return null;
  try {
    if (/^\d+$/.test(dateString)) {
      const ts = parseInt(dateString, 10);
      return new Date(ts < 10_000_000_000 ? ts * 1000 : ts);
    }
    const d = new Date(dateString);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

// -----------------------------------------------------------------------------
// Mutations
// ----------------------------------------------------------------------------

/**
 * Generate an invoice for a wallet transaction. Returns the invoice id so the
 * caller can navigate to `/billing/invoice/:id`. Does NOT invalidate billing
 * queries (invoices live in a separate surface).
 */
export function useCreateInvoiceFromTransaction() {
  return useMutation({
    mutationFn: async (transactionId: string) => {
      const result = await paymentService.createInvoiceFromTransaction(
        transactionId,
      );
      if (!result.success || !result.invoiceId) {
        throw new Error(result.error || "Failed to generate invoice");
      }
      return result;
    },
  });
}
