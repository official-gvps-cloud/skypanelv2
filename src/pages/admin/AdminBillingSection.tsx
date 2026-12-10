import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { AdminPage } from "@/components/admin/AdminPage";
import { Card, CardContent } from "@/components/ui/card";
import { apiClient } from "@/lib/api";
import { formatCurrency as formatCurrencyDisplay } from "@/lib/formatters";
import { toast } from "@/lib/toast";

const BillingDashboard = lazy(async () => {
  const mod = await import("@/components/admin/billing/BillingDashboard");
  return { default: mod.BillingDashboard };
});

interface RegionEgressPricing {
  id: string;
  provider_type: string;
  region_id: string;
  region_label?: string | null;
  pricing_scope: "global" | "region";
  pricing_category: "core" | "special" | "distributed";
  base_price_per_gb: number;
  upcharge_price_per_gb: number;
  final_price_per_gb: number;
  billing_enabled: boolean;
  source: string;
  sync_status: "pending" | "synced" | "manual" | "error";
  synced_at?: string | null;
}

interface EgressAllocationItem {
  organizationId: string;
  organizationName: string;
  vpsInstanceId: string;
  providerInstanceId: string;
  label: string;
  regionId: string;
  measuredUsageGb: number;
  usageShare: number;
  allocatedPoolQuotaGb: number;
  allocatedBillableGb: number;
  unitPricePerGb: number;
  amount: number;
}

interface EgressAllocationPool {
  poolId: string;
  poolScope: "global" | "region";
  regionId?: string | null;
  regionLabel?: string | null;
  pricingCategory: "core" | "special" | "distributed";
  billingEnabled: boolean;
  basePricePerGb: number;
  upchargePricePerGb: number;
  finalPricePerGb: number;
  accountUsageGb: number;
  accountQuotaGb: number;
  accountBillableGb: number;
  totalMeasuredUsageGb: number;
  totalAllocatedQuotaGb: number;
  totalAllocatedBillableGb: number;
  items: EgressAllocationItem[];
}

interface EgressBillingHistoryRecord {
  id: string;
  billingMonth: string;
  poolId: string;
  poolScope: "global" | "region";
  regionId?: string | null;
  organizationId: string;
  organizationName?: string | null;
  totalMeasuredUsageGb: number;
  allocatedPoolQuotaGb: number;
  allocatedBillableGb: number;
  unitPricePerGb: number;
  totalAmount: number;
  status: "projected" | "pending" | "billed" | "failed" | "void";
  billedTransactionId?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface BillingProvider {
  id: string;
  type: string;
  active: boolean;
  allowed_regions?: string[] | null;
}

const formatCurrency = (value: number | null | undefined) =>
  formatCurrencyDisplay(value, { currency: "USD" });

const formatDateTime = (value: string | Date | null | undefined) => {
  if (!value) return "—";
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return typeof value === "string" ? value : "—";
  }
  return parsed.toLocaleString();
};

/** `/admin/billing` — self-contained egress pricing/usage/history + BillingDashboard. */
export function AdminBillingSection() {
  const [providers, setProviders] = useState<BillingProvider[]>([]);
  const [egressPricing, setEgressPricing] = useState<RegionEgressPricing[]>([]);
  const [egressPricingLoading, setEgressPricingLoading] = useState(false);
  const [egressPricingSyncing, setEgressPricingSyncing] = useState(false);
  const [savingEgressRegionId, setSavingEgressRegionId] = useState<string | null>(null);
  const [liveEgressUsage, setLiveEgressUsage] = useState<EgressAllocationPool[]>([]);
  const [liveEgressUsageLoading, setLiveEgressUsageLoading] = useState(false);
  const [egressHistory, setEgressHistory] = useState<EgressBillingHistoryRecord[]>([]);
  const [egressHistoryLoading, setEgressHistoryLoading] = useState(false);
  const [egressExecuting, setEgressExecuting] = useState(false);
  const [egressHistoryMonth, setEgressHistoryMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });

  const fetchProviders = useCallback(async () => {
    try {
      const data = await apiClient.get<{ providers: BillingProvider[] }>("/admin/providers");
      setProviders(data.providers || []);
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  }, []);

  const fetchEgressPricing = useCallback(async () => {
    setEgressPricingLoading(true);
    try {
      const data = await apiClient.get<{ pricing: RegionEgressPricing[]; warning?: string }>(
        "/admin/egress/pricing",
      );
      setEgressPricing(Array.isArray(data.pricing) ? data.pricing : []);
    } catch (e: any) {
      toast.errorDescribed("Failed to load egress pricing", e.message || "Unknown error");
    } finally {
      setEgressPricingLoading(false);
    }
  }, []);

  const syncEgressPricing = useCallback(async () => {
    setEgressPricingSyncing(true);
    try {
      const work = apiClient.post<{ pricing: RegionEgressPricing[] }>("/admin/egress/pricing/sync");
      toast.promise(work, {
        loading: "Syncing egress pricing…",
        success: "Egress pricing synced",
        error: (e: any) => e?.message || "Failed to sync egress pricing",
      });
      const data = await work;
      setEgressPricing(Array.isArray(data.pricing) ? data.pricing : []);
    } catch (e: any) {
      console.error("Egress pricing sync failed:", e);
    } finally {
      setEgressPricingSyncing(false);
    }
  }, []);

  const fetchLiveEgressUsage = useCallback(async () => {
    setLiveEgressUsageLoading(true);
    try {
      const data = await apiClient.get<{ pools: EgressAllocationPool[] }>("/admin/egress/live-usage");
      setLiveEgressUsage(Array.isArray(data.pools) ? data.pools : []);
    } catch (e: any) {
      toast.errorDescribed("Failed to load live egress usage", e.message || "Unknown error");
    } finally {
      setLiveEgressUsageLoading(false);
    }
  }, []);

  const fetchEgressHistory = useCallback(async () => {
    setEgressHistoryLoading(true);
    try {
      const data = await apiClient.get<{ cycles: EgressBillingHistoryRecord[] }>(
        `/admin/egress/history?month=${egressHistoryMonth}`,
      );
      setEgressHistory(Array.isArray(data.cycles) ? data.cycles : []);
    } catch (e: any) {
      toast.errorDescribed("Failed to load egress billing history", e.message || "Unknown error");
    } finally {
      setEgressHistoryLoading(false);
    }
  }, [egressHistoryMonth]);

  const executeEgressBilling = useCallback(async () => {
    setEgressExecuting(true);
    try {
      const work = apiClient.post<{
        result?: { billedCount?: number; failedCount?: number };
      }>("/admin/egress/execute");
      toast.promise(work, {
        loading: "Executing egress billing…",
        success: "Egress billing executed",
        description: (data) => {
          const result = data?.result;
          return `${result?.billedCount ?? 0} billed, ${result?.failedCount ?? 0} failed`;
        },
        error: (e: any) => e?.message || "Failed to execute egress billing",
      });
      await work;
      await Promise.all([fetchLiveEgressUsage(), fetchEgressHistory()]);
    } catch (e: any) {
      console.error("Egress billing execute failed:", e);
    } finally {
      setEgressExecuting(false);
    }
  }, [fetchLiveEgressUsage, fetchEgressHistory]);

  const updateEgressPricingRegion = useCallback(
    async (
      regionId: string,
      payload: Partial<Pick<RegionEgressPricing, "upcharge_price_per_gb" | "billing_enabled">>,
    ) => {
      setSavingEgressRegionId(regionId);
      try {
        const work = apiClient.put<{ pricing: RegionEgressPricing }>(
          `/admin/egress/pricing/${regionId}`,
          payload,
        );
        toast.promise(work, {
          loading: `Updating egress pricing for ${regionId}…`,
          success: `Updated egress pricing for ${regionId}`,
          error: (e: any) => e?.message || "Failed to update egress pricing",
        });
        const data = await work;
        setEgressPricing((prev) =>
          prev.map((item) => (item.region_id === regionId ? data.pricing : item)),
        );
        await fetchLiveEgressUsage();
      } catch (e: any) {
        console.error("Egress pricing update failed:", e);
      } finally {
        setSavingEgressRegionId(null);
      }
    },
    [fetchLiveEgressUsage],
  );

  useEffect(() => {
    void fetchProviders();
    void fetchEgressPricing();
    void fetchLiveEgressUsage();
    void fetchEgressHistory();
    // Match Admin.tsx: initial load only; history refresh is manual via the dashboard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allowedRegionSet = useMemo(() => {
    const linodeProvider = providers.find((p) => p.type === "linode" && p.active);
    const list =
      linodeProvider && Array.isArray(linodeProvider.allowed_regions)
        ? linodeProvider.allowed_regions
        : [];
    if (!list.length) return null;
    return new Set(list.map((id) => id.toLowerCase()));
  }, [providers]);

  const filteredEgressPricing = useMemo(() => {
    if (!allowedRegionSet) return egressPricing;
    return egressPricing.filter((region) =>
      allowedRegionSet.has((region.region_id || "").toLowerCase()),
    );
  }, [egressPricing, allowedRegionSet]);

  const filteredLiveEgressUsage = useMemo(() => {
    if (!allowedRegionSet) return liveEgressUsage;
    return liveEgressUsage.filter(
      (pool) =>
        pool.poolScope === "global" ||
        (pool.regionId && allowedRegionSet.has(pool.regionId.toLowerCase())),
    );
  }, [liveEgressUsage, allowedRegionSet]);

  const filteredEgressHistory = useMemo(() => {
    if (!allowedRegionSet) return egressHistory;
    return egressHistory.filter(
      (cycle) =>
        cycle.poolScope === "global" ||
        (cycle.regionId && allowedRegionSet.has(cycle.regionId.toLowerCase())),
    );
  }, [egressHistory, allowedRegionSet]);

  return (
    <AdminPage description="Manage client billing, view financial reports, and handle transactions.">
      <Suspense
        fallback={
          <Card className="border-dashed border-border">
            <CardContent className="flex min-h-[160px] items-center justify-center text-sm text-muted-foreground">
              Loading billing…
            </CardContent>
          </Card>
        }
      >
        <BillingDashboard
          filteredEgressPricing={filteredEgressPricing}
          filteredLiveEgressUsage={filteredLiveEgressUsage}
          filteredEgressHistory={filteredEgressHistory}
          egressPricingLoading={egressPricingLoading}
          liveEgressUsageLoading={liveEgressUsageLoading}
          egressHistoryLoading={egressHistoryLoading}
          egressPricingSyncing={egressPricingSyncing}
          egressExecuting={egressExecuting}
          savingEgressRegionId={savingEgressRegionId}
          egressHistoryMonth={egressHistoryMonth}
          onFetchLiveEgressUsage={fetchLiveEgressUsage}
          onSyncEgressPricing={syncEgressPricing}
          onExecuteEgressBilling={executeEgressBilling}
          onUpdateEgressPricingRegion={updateEgressPricingRegion}
          onFetchEgressHistory={fetchEgressHistory}
          onSetEgressHistoryMonth={setEgressHistoryMonth}
          formatCurrency={formatCurrency}
          formatDateTime={formatDateTime}
        />
      </Suspense>
    </AdminPage>
  );
}

export default AdminBillingSection;
