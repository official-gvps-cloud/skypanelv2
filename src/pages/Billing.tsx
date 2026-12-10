/**
 * Billing Page — /billing
 *
 * Orchestrates the billing surface. Composed of:
 *   - TerminalPageHeader (matches /dashboard + /activity)
 *   - BillingStatCards  (Frame KPI strip — Wallet / Spent / VPS hours?)
 *   - BillingActions    (stacked Frame — Add Funds / Egress)
 *   - BillingVpsUptime  (VPS uptime summary, vps-enabled orgs only)
 *   - Tabs              (Transactions / Invoices / Volumes)
 *
 * Former "Overview" and "Payment History" tabs were consolidated: the wallet
 * KPIs + actions above the tabs already serve as the overview, and payment
 * attempts (failed/cancelled, provider) live in the Transactions tab's status
 * filter. Legacy ?tab=overview / ?tab=history URLs alias to "transactions".
 *
 * Data fetching is TanStack Query throughout (see useBillingData.ts); the old
 * monolith held ~30 useState + 5 useEffect loaders. Each tab owns its own
 * query so switching tabs never refetches siblings.
 */

import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, RefreshCw, ArrowUpDown, FileText, HardDrive } from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";

import { csvCell } from "@/lib/csv";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import { TerminalPanel, TerminalPageHeader } from "@/components/terminal";
import { StatCard } from "@/components/shared/stat-card";
import { toast } from "@/lib/toast";
import { formatBillingAmount, formatBillingDate } from "@/lib/formatters";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { useVpsProductStatus } from "@/hooks/useHosting";

import PayRamTopupDialog, { type PayramResumeIntent } from "@/components/billing/PayRamTopupDialog";
import { BillingStatCards } from "@/components/billing/BillingStatCards";
import { BillingActions } from "@/components/billing/BillingActions";
import { PendingTopupBanner } from "@/components/billing/PendingTopupBanner";
import { BillingTransactionsTab } from "@/components/billing/BillingTransactionsTab";
import { BillingInvoicesTab } from "@/components/billing/BillingInvoicesTab";
import { BillingVolumesTab } from "@/components/billing/BillingVolumesTab";
import { VpsUptimeGrid } from "@/components/billing/VpsUptimeGrid";
import {
  useWalletBalance,
  useBillingSummary,
  useMonthlySpent,
  useVpsUptimeSummary,
  billingKeys,
} from "@/components/billing/useBillingData";
import type { PayramTopupIntent, VPSUptimeSummary } from "@/services/paymentService";

const fmt = (v: number | null | undefined) =>
  formatBillingAmount(v ?? 0, { absolute: true });

/** Tabs that exist on /billing. "volumes" only renders when VPS is enabled. */
const BILLING_TABS = [
  "transactions",
  "invoices",
  "volumes",
] as const;
type BillingTab = (typeof BILLING_TABS)[number];

/**
 * Retired tab values that still deserve a working page: old bookmarks and
 * browser-back history may carry them. Both mapped views now live inside the
 * Transactions tab (wallet ledger + payment-attempt status filter).
 */
const LEGACY_TAB_ALIASES: Partial<Record<string, BillingTab>> = {
  overview: "transactions",
  history: "transactions",
};

/**
 * VPS uptime summary — its own component because it's conditionally rendered
 * above the tabs (only when the org has VPS instances with uptime data).
 *
 * Receives the uptime query as a prop (fetched once in the orchestrator) so
 * the same data also feeds the "VPS Active Hours" KPI tile in BillingStatCards.
 */
function BillingVpsUptime({
  query,
}: {
  query: UseQueryResult<VPSUptimeSummary | null>;
}) {
  const { formatLedgerHourly } = useMoneyFormat();
  const { data, isLoading, refetch, isFetching } = query;

  if (isLoading) {
    return (
      <TerminalPanel title="VPS Uptime" bodyClassName="p-4 md:p-6">
        <Skeleton className="h-48 w-full" />
      </TerminalPanel>
    );
  }

  // No instances → hide the panel entirely (matches old behaviour).
  if (!data || data.vpsInstances.length === 0) return null;

  const handleExport = () => {
    if (!data || data.vpsInstances.length === 0) {
      toast.error("No VPS uptime data to export");
      return;
    }
    const headers = [
      "VPS Label",
      "Status",
      "Created Date",
      "Active Hours",
      "Hourly Rate",
      "Estimated Cost",
    ];
    const rows = data.vpsInstances.map((v) => ({
      vpslabel: v.label,
      status: v.status.charAt(0).toUpperCase() + v.status.slice(1),
      createddate: formatBillingDate(v.createdAt),
      activehours: v.activeHours.toLocaleString("en-US", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      hourlyrate: fmt(v.hourlyRate),
      estimatedcost: fmt(v.estimatedCost),
    }));
    const csv = [
      headers.join(","),
      ...rows.map((r) =>
        // F-SEC-001: route every cell through csvCell() (see src/lib/csv.ts).
        headers
          .map((h) => {
            const key = h.toLowerCase().replace(/\s+/g, "");
            return csvCell((r as Record<string, unknown>)[key] ?? "");
          })
          .join(","),
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vps-uptime-report-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.short("VPS uptime report exported");
  };

  return (
    <TerminalPanel title="VPS Uptime" bodyClassName="p-4 md:p-6">
      <div className="space-y-6">
        {/* Action bar */}
        <div className="flex flex-row items-center justify-between gap-3 border-b border-border pb-4">
          <p className="text-xs text-muted-foreground">
            Hourly usage across all active instances.
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={isFetching ? "size-4 animate-spin" : "size-4"} />
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={handleExport}>
              <Download className="size-4" />
              Export
            </Button>
          </div>
        </div>

        {/* Summary StatCards */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <StatCard
            title="Total Active Hours"
            value={`${data.totalActiveHours.toLocaleString("en-US", {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}h`}
            context="Across all instances"
          />
          <StatCard
            title="Total Estimated Cost"
            value={formatLedgerHourly(data.totalEstimatedCost, { absolute: true })}
            context="Running total"
          />
        </div>

        {/* Instance details — ReUI DataGrid */}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold">VPS Instance Details</h4>
          <VpsUptimeGrid instances={data.vpsInstances} isLoading={false} />
        </div>
      </div>
    </TerminalPanel>
  );
}

const Billing: React.FC = () => {
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;

  // Crypto top-up dialog state — stays in the orchestrator so both action
  // panels can trigger it. resumeIntent switches the dialog from "create a
  // new checkout" to "reopen the still-open one" (pending-top-up banner).
  const [isTopupDialogOpen, setIsTopupDialogOpen] = useState(false);
  const [currentPaymentAmount, setCurrentPaymentAmount] = useState<number | null>(null);
  const [currentPaymentDescription, setCurrentPaymentDescription] = useState("");
  const [resumeIntent, setResumeIntent] = useState<PayramResumeIntent | null>(null);
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  // Tab state lives in the ?tab= search param so tabs are deep-linkable and
  // browser-back from /billing/invoice/:id returns to the invoices tab.
  // Derived + validated — unknown values fall back to "transactions", legacy
  // values alias onto it, and "volumes" only counts as valid when VPS is
  // enabled. Written with { replace: true } so tab switches don't spam
  // history; other params (e.g. the reason strip below) are preserved.
  const rawTab = searchParams.get("tab");
  const requestedTab = (rawTab ? (LEGACY_TAB_ALIASES[rawTab] ?? rawTab) : null) as BillingTab | null;
  const validTabs: BillingTab[] = vpsEnabled
    ? [...BILLING_TABS]
    : BILLING_TABS.filter((t) => t !== "volumes");
  const activeTab: BillingTab =
    requestedTab && validTabs.includes(requestedTab) ? requestedTab : "transactions";
  const handleTabChange = (tab: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", tab);
    setSearchParams(next, { replace: true });
  };

  // Top-level KPI data — always fetched; tabs fetch their own data.
  const wallet = useWalletBalance();
  const summary = useBillingSummary();
  const monthly = useMonthlySpent(summary.data);
  // Uptime query is fetched here (once) and shared between the KPI tile in
  // BillingStatCards and the detail panel in BillingVpsUptime.
  const uptime = useVpsUptimeSummary(vpsEnabled);

  // Surface a critical toast when redirected here from the hosting store funds
  // gate, then strip the params so the toast doesn't re-fire on refresh.
  useEffect(() => {
    if (searchParams.get("reason") !== "insufficient_hosting_funds") return;

    const required = searchParams.get("required");
    const needed = required ? `$${Number(required).toFixed(2)}` : "funds";
    toast.critical(
      `Insufficient wallet balance — add at least ${needed} to your wallet before purchasing a hosting plan.`,
    );

    searchParams.delete("reason");
    searchParams.delete("required");
    setSearchParams(searchParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleRequestTopup = (
    amount: number,
    description: string,
  ) => {
    setResumeIntent(null);
    setCurrentPaymentAmount(amount);
    setCurrentPaymentDescription(description);
    setIsTopupDialogOpen(true);
  };

  /** Pending-top-up banner → reopen the still-open PayRam checkout. */
  const handleResumeTopup = (intent: PayramTopupIntent) => {
    if (!intent.referenceId || !intent.checkoutUrl) return;
    setCurrentPaymentAmount(intent.amountRequestedUsd);
    setCurrentPaymentDescription(`Add ${fmt(intent.amountRequestedUsd)} to wallet`);
    setResumeIntent({
      referenceId: intent.referenceId,
      checkoutUrl: intent.checkoutUrl,
      expiresAt: intent.expiresAt,
    });
    setIsTopupDialogOpen(true);
    window.open(intent.checkoutUrl, "_blank", "noopener,noreferrer");
  };

  const handleTopupSuccess = async () => {
    toast.successDescribed(
      "Payment completed",
      "Wallet updated.",
    );
    // Clears the pending-top-up banner (the intent is now credited).
    void queryClient.invalidateQueries({ queryKey: billingKeys.payramLatestIntent() });
    await wallet.refetch();
    await summary.refetch();
    await uptime.refetch();
  };

  const handleTopupCancel = () => {
    // Closing the dialog cancels nothing at PayRam — the banner keeps the
    // checkout reachable until the window expires.
    void queryClient.invalidateQueries({ queryKey: billingKeys.payramLatestIntent() });
    toast.info("Checkout still open — resume it from Billing any time before the payment window ends.");
  };

  const handleTopupError = (message: string) => {
    toast.critical(message);
  };

  return (
    <div className="space-y-6 font-mono">
      <TerminalPageHeader
        description="Manage your wallet, add funds with card or crypto, and track your spending across all services."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void wallet.refetch();
              void summary.refetch();
              void monthly.refetch();
              void uptime.refetch();
            }}
          >
            <RefreshCw className="size-4" />
            Refresh
          </Button>
        }
      />

      <BillingStatCards
        walletBalance={wallet.data ?? 0}
        summary={summary.data}
        summaryLoading={summary.isLoading}
        monthly={monthly}
        uptime={uptime.data}
        uptimeLoading={uptime.isLoading}
        vpsEnabled={vpsEnabled}
        walletLoading={wallet.isLoading}
      />

      <PendingTopupBanner onResume={handleResumeTopup} />

      <BillingActions
        vpsEnabled={vpsEnabled}
        onRequestTopup={handleRequestTopup}
      />

      <PayRamTopupDialog
        open={isTopupDialogOpen}
        amount={currentPaymentAmount}
        description={currentPaymentDescription}
        onOpenChange={setIsTopupDialogOpen}
        onPaymentSuccess={handleTopupSuccess}
        onPaymentCancel={handleTopupCancel}
        onError={handleTopupError}
        resumeIntent={resumeIntent}
      />

      {vpsEnabled && <BillingVpsUptime query={uptime} />}

      {/* Tabs — styled to match /dashboard's TabsList */}
      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="space-y-4"
      >
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(vpsEnabled ? 3 : 2)}>
          <TabsTrigger value="transactions">
            <ArrowUpDown className="mr-1.5 size-4" />
            Transactions
          </TabsTrigger>
          <TabsTrigger value="invoices">
            <FileText className="mr-1.5 size-4" />
            Invoices
          </TabsTrigger>
          {vpsEnabled ? (
            <TabsTrigger value="volumes">
              <HardDrive className="mr-1.5 size-4" />
              Volumes
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="transactions" className="mt-0">
          <TerminalPanel title="Wallet Transactions" bodyClassName="p-4 md:p-6">
            <BillingTransactionsTab />
          </TerminalPanel>
        </TabsContent>

        <TabsContent value="invoices" className="mt-0">
          <TerminalPanel title="Invoices" bodyClassName="p-4 md:p-6">
            <BillingInvoicesTab />
          </TerminalPanel>
        </TabsContent>

        {vpsEnabled && (
          <TabsContent value="volumes" className="mt-0">
            <TerminalPanel title="Volumes" bodyClassName="p-4 md:p-6">
              <BillingVolumesTab />
            </TerminalPanel>
          </TabsContent>
        )}
      </Tabs>
</div>
  );
};

export default Billing;
