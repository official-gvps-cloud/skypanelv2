import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";

export interface HostingPlanFeatures {
  planType?: string;
  resources?: Record<string, { total?: number | null }>;
  allowances?: string[];
  selections?: Record<string, string>;
  subscriptionsCount?: number;
  allowedPhpVersions?: string[];
  defaultPhpVersion?: string | null;
  /** Unset/null means all WebsiteAppKind values are allowed (Enhance Plan.allowedApps). */
  allowedApps?: string[] | null;
  redisAllowed?: boolean;
  persistentAppsAllowed?: boolean;
  allowServerGroupSelection?: boolean;
  serverGroupIds?: string[];
  cgroupLimits?: {
    virtualCpus?: number | null;
    memoryLimit?: number | null;
    nproc?: number | null;
    iops?: number | null;
    ioBandwidth?: number | null;
    swapLimit?: number | null;
  } | null;
  fsQuotaLimit?: { totalAvailable?: number } | null;
}

export interface HostingPlan {
  id: string;
  enhance_plan_id?: string | null;
  name: string;
  description?: string | null;
  features?: HostingPlanFeatures;
  service_type: string;
  price_monthly: number | string;
  trial_days?: number;
  /** False once this organization has already started a trial on the plan. */
  trial_eligible?: boolean;
  is_active?: boolean;
  is_reseller_plan?: boolean;
}

export function isUnconvertedHostingTrial(service: {
  status?: string;
  trial_ends_at?: string | null;
  trial_converted_at?: string | null;
  trialEndsAt?: string | null;
  trialConvertedAt?: string | null;
}): boolean {
  if (service.status && service.status !== "active") return false;
  const ends = service.trial_ends_at ?? service.trialEndsAt;
  const converted = service.trial_converted_at ?? service.trialConvertedAt;
  return Boolean(ends && !converted);
}

export function hostingTrialDaysLeft(trialEndsAt: string | null | undefined): number | null {
  if (!trialEndsAt) return null;
  const end = new Date(trialEndsAt).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
}

/**
 * An Enhance server group, surfaced to customers as a "region".
 * Mirrors the ServerGroup schema in repo-docs/enhance-oas3-api.yaml and the
 * objects returned by GET /api/hosting/regions (EnhanceService.getServerGroups).
 */
export interface HostingRegion {
  id: string;
  name: string;
  serverCount?: number;
  createdAt?: string;
}

export interface HostingBillingCycle {
  id: string;
  cycle_type: "initial" | "renewal" | "manual";
  period_start: string;
  period_end: string;
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed" | "refunded" | "cancelled";
  failure_reason?: string | null;
  payment_transaction_id?: string | null;
  invoice_id?: string | null;
  invoice_number?: string | null;
  refunded_amount: number;
  created_at: string;
}

export interface HostingBillingRefund {
  id: string;
  amount: number;
  currency: string;
  reason: string;
  status: string;
  original_transaction_id?: string | null;
  original_hosting_billing_cycle_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface HostingBillingSummary {
  subscriptionId: string;
  domain: string;
  planName?: string | null;
  renewalAmount: number;
  currency: string;
  status: string;
  paymentStatus: "current" | "due" | "past_due";
  nextBillingAt?: string | null;
  lastBilledAt?: string | null;
  latestFailureReason?: string | null;
  cycles: HostingBillingCycle[];
  refunds: HostingBillingRefund[];
}

export const vpsProductKeys = {
  all: ["vps-product"] as const,
  status: () => ["vps-product", "status"] as const,
};

export function useVpsProductStatus() {
  return useQuery({
    queryKey: vpsProductKeys.status(),
    queryFn: async () => {
      const res = await apiClient.get("/vps/status");
      return res as { enabled: boolean };
    },
    placeholderData: keepPreviousData,
  });
}

export const hostingKeys = {
  all: ["hosting"] as const,
  status: () => ["hosting", "status"] as const,
  plans: () => ["hosting", "plans"] as const,
  regions: () => ["hosting", "regions"] as const,
  stagingDomain: () => ["hosting", "staging-domain"] as const,
  nameservers: () => ["hosting", "nameservers"] as const,
  services: () => ["hosting", "services"] as const,
  service: (id: string) => ["hosting", "services", id] as const,
  billing: (id: string) => ["hosting", "services", id, "billing"] as const,
};

export function useHostingStatus() {
  return useQuery({
    queryKey: hostingKeys.status(),
    queryFn: async () => {
      const res = await apiClient.get("/hosting/status");
      return res as { enabled: boolean };
    },
    placeholderData: keepPreviousData,
  });
}

export function useHostingPlans() {
  return useQuery({
    queryKey: hostingKeys.plans(),
    queryFn: async () => {
      const res = await apiClient.get("/hosting/plans");
      return res as { plans: HostingPlan[] };
    },
  });
}

export function useHostingRegions() {
  return useQuery({
    queryKey: hostingKeys.regions(),
    queryFn: async () => {
      const res = await apiClient.get("/hosting/regions");
      return res as { regions: HostingRegion[] };
    },
  });
}

export function useHostingServices() {
  return useQuery({
    queryKey: hostingKeys.services(),
    queryFn: async () => {
      const res = await apiClient.get("/hosting/services");
      return res as { services: any[] };
    },
  });
}

export function useHostingService(id: string) {
  return useQuery({
    queryKey: hostingKeys.service(id),
    queryFn: async () => {
      const res = await apiClient.get(`/hosting/services/${id}`);
      return res as { service: any };
    },
    enabled: !!id,
  });
}

export function useHostingBilling(id: string) {
  return useQuery({
    queryKey: hostingKeys.billing(id),
    queryFn: async () => {
      const res = await apiClient.get(`/hosting/services/${id}/billing`);
      return res as { billing: HostingBillingSummary };
    },
    enabled: !!id,
  });
}

export function useHostingStagingDomain() {
  return useQuery({
    queryKey: hostingKeys.stagingDomain(),
    queryFn: async () => {
      const res = await apiClient.get("/hosting/staging-domain");
      return res as { stagingDomain: string | null };
    },
  });
}

export type HostingNameservers = {
  ips: string[];
  servers: { hostname: string; ips: string[] }[];
  nameservers: string[];
};

export function useHostingNameservers(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: hostingKeys.nameservers(),
    queryFn: async (): Promise<HostingNameservers> => {
      const res = (await apiClient.get("/hosting/nameservers")) as Partial<HostingNameservers>;
      return {
        ips: Array.isArray(res?.ips) ? res.ips : [],
        servers: Array.isArray(res?.servers) ? res.servers : [],
        nameservers: Array.isArray(res?.nameservers) ? res.nameservers : [],
      };
    },
    staleTime: 10 * 60 * 1000,
    enabled: options?.enabled ?? true,
  });
}
