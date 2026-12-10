/**
 * Dashboard — customer command center.
 * Presentation uses ReUI Frame / DataGrid / Item / Timeline widgets;
 * data loading and permission gates are unchanged.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { motion } from "framer-motion";
import {
  Server,
  Wallet,
  Plus,
  Globe,
  ShieldCheck,
  Container,
  HardDrive,
  Key,
  Network,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { useAuth } from "../contexts/AuthContext";
import { getMonthlySpendWithFallback } from "../lib/billingUtils";
import { apiClient } from "@/lib/api";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformServers, usePlatformStatus } from "@/hooks/usePlatform";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { Badge } from "@/components/reui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import { DashboardActivity } from "@/components/Dashboard/DashboardActivity";
import { DashboardCycleStrip } from "@/components/Dashboard/DashboardCycleStrip";
import { DashboardHosting } from "@/components/Dashboard/DashboardHosting";
import { DashboardNeedsAttention, type NeedsAttentionItem } from "@/components/Dashboard/DashboardNeedsAttention";
import { DashboardPayNowBanner, type PayNowReason } from "@/components/Dashboard/DashboardPayNowBanner";
import { DashboardQuickActions } from "@/components/Dashboard/DashboardQuickActions";
import { DashboardSkeleton } from "@/components/Dashboard/DashboardSkeleton";
import { DashboardVpsFleet } from "@/components/Dashboard/DashboardVpsFleet";
import { DashboardPlatform } from "@/components/Dashboard/DashboardPlatform";
import { DashboardWelcomeHero } from "@/components/Dashboard/DashboardWelcomeHero";
import { DashboardWorkspace } from "@/components/Dashboard/DashboardWorkspace";
import { useUserTickets } from "@/hooks/useSupportTickets";
import { isUnconvertedHostingTrial } from "@/hooks/useHosting";
import {
  LOW_WALLET_USD,
  cycleIsOverdue,
  daysUntil,
} from "@/lib/serviceRunway";
import {
  classifyHostingCard,
  dedupeHostingServices,
  hostingAttentionCopy,
} from "@/lib/hostingSubscriptionStatus";
import {
  fadeUpItem,
  paneEnter,
  staggerContainer,
} from "@/components/Dashboard/motion";
import type {
  ActivityItem,
  BillingStats,
  HostingServiceSummary,
  VpsMetrics,
  VPSStats,
} from "@/components/Dashboard/types";
import type { OrganizationResources } from "@/types/organizations";

type DashboardPermissions = OrganizationResources["permissions"];
type DashboardPermission = keyof DashboardPermissions;

interface OrganizationResourcesResponse {
  resources?: Array<Pick<OrganizationResources, "organization_id" | "permissions">>;
}

interface VpsListResponse {
  instances?: Array<{
    id: string;
    label?: string | null;
    status?: VPSStats["status"] | null;
    plan_name?: string | null;
    configuration?: {
      type?: string | null;
      region?: string | null;
    } | null;
    ip_address?: string | null;
    plan_pricing?: { hourly?: number | null; monthly?: number | null } | null;
  }>;
}

interface VpsDetailResponse {
  instance?: {
    metrics?: VpsMetrics | null;
    plan?: {
      specs?: {
        vcpus?: number | null;
        memory?: number | null;
      } | null;
    } | null;
    provider?: {
      specs?: {
        memory?: number | null;
      } | null;
    } | null;
  } | null;
}

interface WalletBalanceResponse {
  balance?: number | null;
}

interface PaymentsHistoryResponse {
  payments?: Array<{
    amount?: number | null;
    created_at?: string | null;
  }>;
}

interface HostingServicesResponse {
  services?: Array<{
    id: string;
    domain?: string | null;
    status?: string | null;
    plan_name?: string | null;
    plan?: {
      name?: string | null;
    } | null;
    next_billing_at?: string | null;
    price_monthly?: number | string | null;
    trial_ends_at?: string | null;
    trial_converted_at?: string | null;
    cancelled_at?: string | null;
    error_reason?: string | null;
    display_status?: string | null;
    status_label?: string | null;
    is_ended?: boolean;
    settings?: unknown;
    provisioning_error?: string | null;
  }>;
}

interface ActivityResponse {
  activities?: Array<{
    id: string;
    type?: ActivityItem["type"] | null;
    entity_type?: ActivityItem["type"] | null;
    message?: string | null;
    event_type?: string | null;
    timestamp?: string | null;
    created_at?: string | null;
    status?: ActivityItem["status"] | null;
  }>;
}

const hasDashboardPermission = (
  permissions: DashboardPermissions | null,
  permission: DashboardPermission,
) => permissions?.[permission] ?? true;

const mapVpsInstance = async (
  instance: NonNullable<VpsListResponse["instances"]>[number],
): Promise<VPSStats> => {
  let metrics: VpsMetrics | undefined;
  let cpu = 0;
  let cpuCount = 0;
  let allocatedMemory: number | null = null;

  try {
    const detailData = await apiClient.get<VpsDetailResponse>(`/vps/${instance.id}`);
    const metricsData = detailData.instance?.metrics;

    metrics = metricsData
      ? {
          cpu: metricsData.cpu ?? null,
          network: {
            inbound: metricsData.network?.inbound ?? null,
            outbound: metricsData.network?.outbound ?? null,
          },
          io: {
            read: metricsData.io?.read ?? null,
            swap: metricsData.io?.swap ?? null,
          },
        }
      : undefined;

    cpu = metricsData?.cpu?.summary?.last ?? 0;
    cpuCount = detailData.instance?.plan?.specs?.vcpus ?? 0;
    const memoryMb =
      detailData.instance?.plan?.specs?.memory ??
      detailData.instance?.provider?.specs?.memory ??
      null;
    allocatedMemory = typeof memoryMb === "number" && memoryMb > 0 ? memoryMb : null;
  } catch (error) {
    console.warn("Failed to fetch metrics for VPS", { instanceId: instance.id }, error);
  }

  return {
    id: instance.id,
    name: instance.label ?? "instance",
    status: instance.status ?? "provisioning",
    plan: instance.plan_name ?? instance.configuration?.type ?? "",
    location: instance.configuration?.region ?? "",
    cpu: Math.round(cpu * 100) / 100,
    cpuCount,
    memory: allocatedMemory,
    memoryPercent: null,
    storage: 0,
    ip: instance.ip_address ?? "",
    hourlyRate: Number(instance.plan_pricing?.hourly ?? 0),
    monthlyRate: Number(instance.plan_pricing?.monthly ?? 0),
    metrics,
  } satisfies VPSStats;
};

const parseHostingPriceMonthly = (value: number | string | null | undefined) => {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const mapHostingService = (
  service: NonNullable<HostingServicesResponse["services"]>[number],
): HostingServiceSummary => ({
  id: service.id,
  domain: service.domain ?? null,
  status: service.status ?? "unknown",
  planName: service.plan_name ?? service.plan?.name ?? null,
  nextBillingAt: service.next_billing_at ?? null,
  priceMonthly: parseHostingPriceMonthly(service.price_monthly),
  trialEndsAt: service.trial_ends_at ?? null,
  trialConvertedAt: service.trial_converted_at ?? null,
  cancelledAt: service.cancelled_at ?? null,
  errorReason: service.error_reason ?? null,
  displayStatus: service.display_status ?? null,
  statusLabel: service.status_label ?? null,
  isEnded: service.is_ended === true,
});

const mapActivity = (
  activity: NonNullable<ActivityResponse["activities"]>[number],
): ActivityItem => ({
  id: activity.id,
  type: activity.type ?? activity.entity_type ?? "activity",
  message: activity.message ?? `${activity.event_type}`,
  timestamp: activity.timestamp ?? activity.created_at ?? "",
  status: activity.status ?? "info",
});

const Dashboard: React.FC = () => {
  const [vpsInstances, setVpsInstances] = useState<VPSStats[]>([]);
  const [billing, setBilling] = useState<BillingStats | null>(null);
  const [currentPermissions, setCurrentPermissions] =
    useState<DashboardPermissions | null>(null);
  const { data: hostingStatus } = useHostingStatus();
  const hostingEnabled = hostingStatus?.enabled === true;
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;
  const { data: platformStatus } = usePlatformStatus();
  const platformEnabled = platformStatus?.enabled === true;
  const { data: platformServersData } = usePlatformServers();
  const platformServers = useMemo(
    () => (platformEnabled ? (platformServersData?.servers ?? []) : []),
    [platformEnabled, platformServersData?.servers],
  );
  const hostingEnabledRef = useRef(hostingEnabled);
  const vpsEnabledRef = useRef(vpsEnabled);

  useEffect(() => {
    if (hostingEnabled !== hostingEnabledRef.current) {
      hostingEnabledRef.current = hostingEnabled;
    }
  }, [hostingEnabled]);

  useEffect(() => {
    if (vpsEnabled !== vpsEnabledRef.current) {
      vpsEnabledRef.current = vpsEnabled;
    }
  }, [vpsEnabled]);

  const [hostingServices, setHostingServices] = useState<HostingServiceSummary[]>(
    [],
  );
  const [recentActivity, setRecentActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeDashboardTab, setActiveDashboardTab] = useState<"vps" | "hosting" | "platform">(
    "hosting",
  );
  const { user } = useAuth();
  const { data: ticketsData } = useUserTickets({ status: "active", limit: 8 });

  const loadDashboardData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    setLoading(true);

    const loadCurrentPermissions = async (): Promise<DashboardPermissions | null> => {
      try {
        const data = await apiClient.get<OrganizationResourcesResponse>(
          "/organizations/resources",
        );
        const currentResource =
          data.resources?.find(
            (resource) => resource.organization_id === user?.organizationId,
          ) ?? data.resources?.[0];
        const permissions = currentResource?.permissions ?? null;
        setCurrentPermissions(permissions);
        return permissions;
      } catch (error) {
        console.warn("Failed to load dashboard permissions", error);
        setCurrentPermissions(null);
        return null;
      }
    };

    const permissions = await loadCurrentPermissions();
    const canLoad = (permission: DashboardPermission) =>
      hasDashboardPermission(permissions, permission);

    const loadVps = async () => {
      if (!vpsEnabledRef.current || !canLoad("vps_view")) {
        setVpsInstances([]);
        return;
      }

      try {
        const vpsData = await apiClient.get<VpsListResponse>("/vps");
        const instances: VPSStats[] = await Promise.all(
          (vpsData.instances ?? []).map(mapVpsInstance),
        );
        setVpsInstances(instances);
      } catch (error) {
        console.warn("Failed to load VPS dashboard data", error);
        setVpsInstances([]);
      }
    };

    const loadBilling = async () => {
      if (!canLoad("billing_view")) {
        setBilling(null);
        return;
      }

      try {
        const walletData = await apiClient.get<WalletBalanceResponse>(
          "/payments/wallet/balance",
        );
        const paymentsData = await apiClient.get<PaymentsHistoryResponse>(
          "/payments/history?limit=1&status=completed",
        );

        const lastPaymentItem = (paymentsData.payments ?? [])[0];
        const monthlySpend = await getMonthlySpendWithFallback();

        setBilling({
          walletBalance: walletData.balance ?? 0,
          monthlySpend,
          lastPayment: {
            amount: lastPaymentItem?.amount ?? 0,
            date: lastPaymentItem?.created_at ?? "",
          },
        });
      } catch (error) {
        console.warn("Failed to load billing dashboard data", error);
        setBilling(null);
      }
    };

    const loadHosting = async () => {
      if (!hostingEnabledRef.current || !canLoad("hosting_view")) {
        setHostingServices([]);
        return;
      }

      try {
        const hostingData =
          await apiClient.get<HostingServicesResponse>("/hosting/services");
        const services = hostingData.services ?? [];
        setHostingServices(services.map(mapHostingService));
      } catch (error) {
        console.warn("Failed to load hosting services", error);
        setHostingServices([]);
      }
    };

    const loadActivity = async () => {
      try {
        const actData = await apiClient.get<ActivityResponse>(
          "/activity/recent?limit=10",
        );
        const activities = actData.activities ?? [];
        setRecentActivity(activities.map(mapActivity));
      } catch (error) {
        console.warn("Failed to load recent activity", error);
        setRecentActivity([]);
      }
    };

    try {
      await Promise.all([loadVps(), loadBilling(), loadHosting(), loadActivity()]);
    } catch (error) {
      console.error("Failed to load dashboard data:", error);
      toast.error("Failed to load dashboard data");
    } finally {
      setLoading(false);
    }
  }, [hostingEnabled, user, user?.organizationId, vpsEnabled]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const canAccess = useCallback(
    (permission: DashboardPermission) =>
      hasDashboardPermission(currentPermissions, permission),
    [currentPermissions],
  );
  const canViewVps = vpsEnabled && canAccess("vps_view");
  const canCreateVps = vpsEnabled && canAccess("vps_create");
  const canManageVps = vpsEnabled && canAccess("vps_manage");
  const canManageSshKeys = vpsEnabled && canAccess("ssh_keys_manage");
  const canViewBilling = canAccess("billing_view");
  const canManageBilling = canAccess("billing_manage");
  const canViewHosting = hostingEnabled && canAccess("hosting_view");
  const canManageHosting = hostingEnabled && canAccess("hosting_manage");
  const canViewPlatform = platformEnabled && canAccess("platform_view");
  const canManagePlatform = platformEnabled && canAccess("platform_manage");
  const canCreateTickets = canAccess("tickets_create");

  useEffect(() => {
    if (canViewVps && activeDashboardTab === "vps") return;
    if (canViewHosting && activeDashboardTab === "hosting") return;
    if (canViewPlatform && activeDashboardTab === "platform") return;
    if (canViewHosting) setActiveDashboardTab("hosting");
    else if (canViewVps) setActiveDashboardTab("vps");
    else if (canViewPlatform) setActiveDashboardTab("platform");
  }, [canViewVps, canViewHosting, canViewPlatform, activeDashboardTab]);

  const quickActions = useMemo(() => {
    const actions = [
      {
        title: "Launch a VPS",
        shortTitle: "Launch VPS",
        description: "Deploy a fresh instance in under a minute.",
        to: "/vps?create=1",
        icon: <Plus className="size-4" />,
        group: "create" as const,
        hidden: !canCreateVps,
      },
      {
        title: "Create Hosting",
        shortTitle: "New Hosting",
        description: "Launch an Enhance web hosting subscription.",
        to: "/hosting/store",
        icon: <Globe className="size-4" />,
        group: "create" as const,
        hidden: !canManageHosting,
        onNavigate: () => setActiveDashboardTab("hosting"),
      },
      {
        title: "New app server",
        shortTitle: "New App Server",
        description: "Create a dedicated Docker host, then install apps on it.",
        to: "/app-platform/new",
        icon: <Container className="size-4" />,
        group: "create" as const,
        hidden: !canManagePlatform,
        onNavigate: () => setActiveDashboardTab("platform"),
      },
      {
        title: "Top up wallet",
        shortTitle: "Wallet",
        description: "Add credits with card or crypto — BTC, ETH, USDC, USDT and more.",
        to: "/billing",
        icon: <Wallet className="size-4" />,
        group: "manage" as const,
        hidden: !canManageBilling,
      },
      {
        title: "Create support ticket",
        shortTitle: "Support",
        description: "Reach the platform team 24/7.",
        to: "/support?create=1",
        icon: <ShieldCheck className="size-4" />,
        group: "manage" as const,
        hidden: !canCreateTickets,
      },
      {
        title: "Add SSH key",
        shortTitle: "SSH Keys",
        description: "Register a public key for instance access.",
        to: "/ssh-keys?create=1",
        icon: <Key className="size-4" />,
        group: "manage" as const,
        hidden: !canManageSshKeys,
      },
      {
        title: "Create volume",
        shortTitle: "Volume",
        description: "Attach block storage to one of your instances.",
        to: "/volumes?create=1",
        icon: <HardDrive className="size-4" />,
        group: "manage" as const,
        hidden: !canManageVps,
      },
      {
        title: "Reserve an IP",
        shortTitle: "Reserve IP",
        description: "Hold a public IPv4 and assign it later.",
        to: "/reserved-ips?create=1",
        icon: <Network className="size-4" />,
        group: "manage" as const,
        hidden: !canManageVps,
      },
    ];

    return actions.filter((action) => !action.hidden);
  }, [
    canCreateTickets,
    canCreateVps,
    canManageBilling,
    canManageHosting,
    canManagePlatform,
    canManageSshKeys,
    canManageVps,
  ]);

  const heroStats = useMemo(() => {
    if (!vpsInstances.length) {
      return {
        running: 0,
        flagged: 0,
        averageCpu: null as number | null,
      };
    }

    const running = vpsInstances.filter((v) => v.status === "running").length;
    const flagged = vpsInstances.length - running;
    const cpuSamples = vpsInstances
      .map(
        (v) =>
          v.metrics?.cpu?.summary?.last ??
          v.metrics?.cpu?.summary?.average ??
          v.cpu ??
          null,
      )
      .filter((value): value is number => typeof value === "number");

    const averageCpu = cpuSamples.length
      ? Math.round(
          (cpuSamples.reduce((sum, value) => sum + value, 0) /
            cpuSamples.length) *
            10,
        ) / 10
      : null;

    return { running, flagged, averageCpu };
  }, [vpsInstances]);

  const visibleDashboardTabCount =
    (canViewVps ? 1 : 0) + (canViewHosting ? 1 : 0) + (canViewPlatform ? 1 : 0);
  const dashboardTabsListClassName = fullWidthTabsListClass(visibleDashboardTabCount);

  const uniqueHostingServices = useMemo(
    () => dedupeHostingServices(hostingServices),
    [hostingServices],
  );
  const endedHostingServices = useMemo(
    () => uniqueHostingServices.filter((service) => classifyHostingCard(service).isEnded),
    [uniqueHostingServices],
  );
  const listedHostingServices = useMemo(
    () => uniqueHostingServices.filter((service) => !classifyHostingCard(service).isEnded),
    [uniqueHostingServices],
  );
  const activeHostingServices = useMemo(
    () =>
      listedHostingServices.filter(
        (service) => classifyHostingCard(service).kind === "active",
      ),
    [listedHostingServices],
  );
  const activeHostingServiceCount = activeHostingServices.length;
  const livePlatformServers = useMemo(
    () => platformServers.filter((server) => server.status !== "destroyed"),
    [platformServers],
  );

  const hourlyBurn = useMemo(
    () =>
      vpsInstances
        .filter((instance) => instance.status === "running")
        .reduce((sum, instance) => sum + (instance.hourlyRate ?? 0), 0),
    [vpsInstances],
  );

  const payNowReasons = useMemo((): PayNowReason[] => {
    if (!canViewBilling) return [];
    const reasons: PayNowReason[] = [];
    const balance = billing?.walletBalance ?? 0;
    const hasBillableServices =
      hourlyBurn > 0 ||
      activeHostingServiceCount > 0 ||
      livePlatformServers.some((server) => !server.cancel_at_period_end);

    if (hasBillableServices && balance < LOW_WALLET_USD) {
      reasons.push({
        id: "low-wallet",
        title: balance <= 0 ? "Wallet is empty" : "Wallet is running low",
        description:
          hourlyBurn > 0
            ? `Balance is below $${LOW_WALLET_USD}. Hourly VPS billing pauses when the wallet cannot cover the next tick — add credit now.`
            : `Balance is below $${LOW_WALLET_USD}. Add credit so monthly renewals can charge the wallet.`,
      });
    }

    const overdueHosting = activeHostingServices.filter((service) => {
      const iso = isUnconvertedHostingTrial(service)
        ? service.trialEndsAt
        : service.nextBillingAt;
      return cycleIsOverdue(iso);
    });
    if (overdueHosting.length > 0) {
      reasons.push({
        id: "hosting-overdue",
        title:
          overdueHosting.length === 1
            ? "Hosting renewal is past due"
            : `${overdueHosting.length} hosting renewals are past due`,
        description:
          "A prepaid hosting cycle is overdue. Top up the wallet so billing can retry.",
      });
    }

    const overduePlatform = livePlatformServers.filter(
      (server) => !server.cancel_at_period_end && cycleIsOverdue(server.period_end),
    );
    if (overduePlatform.length > 0) {
      reasons.push({
        id: "platform-overdue",
        title:
          overduePlatform.length === 1
            ? "App Platform period is past due"
            : `${overduePlatform.length} App Platform periods are past due`,
        description:
          "A monthly App Platform period has ended. Add credit so the prepaid renewal can debit the wallet.",
      });
    }

    return reasons;
  }, [
    activeHostingServiceCount,
    activeHostingServices,
    billing?.walletBalance,
    canViewBilling,
    hourlyBurn,
    livePlatformServers,
  ]);

  const needsAttention = useMemo((): NeedsAttentionItem[] => {
    const items: NeedsAttentionItem[] = [];

    for (const instance of vpsInstances) {
      if (instance.status === "running") continue;
      items.push({
        id: `vps-${instance.id}`,
        title: instance.name,
        description:
          instance.status === "error"
            ? "This VPS is in an error state."
            : instance.status === "stopped"
              ? "This VPS is powered off."
              : `This VPS is ${instance.status.replace(/_/g, " ")}.`,
        to: `/vps/${instance.id}`,
        tone: instance.status === "error" ? "destructive" : "warning",
      });
    }

    for (const service of listedHostingServices) {
      const classified = classifyHostingCard(service);
      const attention = hostingAttentionCopy(service);
      if (attention) {
        items.push({
          id: `hosting-${service.id}`,
          title: service.domain ?? "Hosting service",
          description: attention,
          to: `/hosting/${service.id}`,
          tone: "destructive",
        });
      }
      const iso = isUnconvertedHostingTrial(service)
        ? service.trialEndsAt
        : service.nextBillingAt;
      const days = daysUntil(iso);
      if (classified.kind === "active" && days != null && days > 0 && days <= 3) {
        items.push({
          id: `hosting-renew-${service.id}`,
          title: service.domain ?? "Hosting service",
          description: isUnconvertedHostingTrial(service)
            ? "Trial ends soon."
            : "Renewal is due within 3 days.",
          to: `/hosting/${service.id}`,
        });
      }
    }

    for (const server of livePlatformServers) {
      if (server.status === "degraded" || server.agent_connected === false) {
        items.push({
          id: `platform-${server.id}`,
          title: server.label,
          description:
            server.agent_connected === false
              ? "The App Platform agent is offline."
              : "This app server is degraded.",
          to: `/app-platform/${server.id}/overview`,
          tone: "warning",
        });
      }
      if (server.cancel_at_period_end) {
        items.push({
          id: `platform-cancel-${server.id}`,
          title: server.label,
          description: "This app server is set to cancel at period end.",
          to: `/app-platform/${server.id}/overview`,
        });
      }
    }

    for (const ticket of ticketsData?.tickets ?? []) {
      items.push({
        id: `ticket-${ticket.id}`,
        title: ticket.subject,
        description: ticket.has_staff_reply
          ? "Support replied — this ticket is waiting on you."
          : `Ticket is ${ticket.status.replace(/_/g, " ")}.`,
        to: `/support/${ticket.id}`,
      });
    }

    return items;
  }, [
    listedHostingServices,
    livePlatformServers,
    ticketsData?.tickets,
    vpsInstances,
  ]);

  const reduced = usePrefersReducedMotion();

  if (loading) {
    return <DashboardSkeleton />;
  }

  // Keep the user's tab while they can still view it; otherwise fall back to
  // the first viewable tab in display order (hosting, vps, platform).
  const resolvedDashboardTab: "vps" | "hosting" | "platform" =
    (activeDashboardTab === "hosting" && canViewHosting) ||
    (activeDashboardTab === "vps" && canViewVps) ||
    (activeDashboardTab === "platform" && canViewPlatform)
      ? activeDashboardTab
      : canViewHosting
        ? "hosting"
        : canViewVps
          ? "vps"
          : "platform";

  const vpsFleetPane = (
    <DashboardVpsFleet
      instances={vpsInstances}
      canCreateVps={canCreateVps}
      flagged={heroStats.flagged}
      averageCpu={heroStats.averageCpu}
    />
  );

  return (
    <motion.div
      className="flex min-h-0 flex-1 flex-col gap-6"
      variants={staggerContainer(reduced)}
      initial="hidden"
      animate="show"
    >
      <h1 className="sr-only">Dashboard</h1>

      <DashboardWelcomeHero
        firstName={user?.firstName}
        walletBalance={canViewBilling ? (billing?.walletBalance ?? 0) : null}
        canViewBilling={canViewBilling}
        canManageBilling={canManageBilling}
        vpsCount={canViewVps ? vpsInstances.length : 0}
        hostingCount={canViewHosting ? activeHostingServiceCount : 0}
        platformCount={canViewPlatform ? livePlatformServers.length : 0}
        hourlyBurn={hourlyBurn}
      />

      <DashboardPayNowBanner
        reasons={payNowReasons}
        canManageBilling={canManageBilling}
      />

      <DashboardNeedsAttention items={needsAttention} />

      <DashboardQuickActions actions={quickActions} />

      <div className="flex min-h-0 flex-1 flex-col gap-6 lg:flex-row lg:items-stretch">
        {/* Left column: billing cycle strip, then product tabs workbench */}
        <div className="flex min-h-0 flex-1 flex-col gap-6 lg:min-w-0">
          {canViewBilling ? (
            <DashboardCycleStrip
              className="shrink-0"
              monthlySpend={billing?.monthlySpend ?? 0}
            />
          ) : null}
          {canViewHosting || canViewPlatform ? (
            <Tabs
              value={resolvedDashboardTab}
              onValueChange={(v) => setActiveDashboardTab(v as "vps" | "hosting" | "platform")}
              className="min-h-0 flex-1 gap-6"
            >
              <motion.div variants={fadeUpItem(reduced)}>
                <TabsList variant="raised" size="comfortable" className={dashboardTabsListClassName}>
                  {canViewHosting ? (
                    <TabsTrigger value="hosting" className="gap-2 px-3 py-1">
                      <Globe className="size-4" />
                      Hosting
                      <Badge
                        variant="outline"
                        size="sm"
                        className="border-foreground/15 bg-foreground/10 tabular-nums text-inherit"
                      >
                        {activeHostingServiceCount}
                      </Badge>
                    </TabsTrigger>
                  ) : null}
                  {canViewVps ? (
                    <TabsTrigger value="vps" className="gap-2 px-3 py-1">
                      <Server className="size-4" />
                      VPS
                      <Badge
                        variant="outline"
                        size="sm"
                        className="border-foreground/15 bg-foreground/10 tabular-nums text-inherit"
                      >
                        {vpsInstances.length}
                      </Badge>
                    </TabsTrigger>
                  ) : null}
                  {canViewPlatform ? (
                    <TabsTrigger value="platform" className="gap-2 px-3 py-1">
                      <Container className="size-4" />
                      App Platform
                      <Badge
                        variant="outline"
                        size="sm"
                        className="border-foreground/15 bg-foreground/10 tabular-nums text-inherit"
                      >
                        {platformServers.length}
                      </Badge>
                    </TabsTrigger>
                  ) : null}
                </TabsList>
              </motion.div>

              {canViewHosting ? (
                <TabsContent value="hosting" className="mt-0 flex min-h-0 flex-col">
                  <motion.div
                    key="hosting"
                    variants={paneEnter(reduced)}
                    initial="hidden"
                    animate="show"
                    className="flex min-h-0 flex-1 flex-col"
                  >
                    <DashboardHosting
                      services={listedHostingServices}
                      endedCount={endedHostingServices.length}
                      activeHostingServices={activeHostingServiceCount}
                      canViewBilling={canViewBilling}
                      canManageBilling={canManageBilling}
                      canManageHosting={canManageHosting}
                    />
                  </motion.div>
                </TabsContent>
              ) : null}

              {canViewVps ? (
                <TabsContent value="vps" className="mt-0 flex min-h-0 flex-col">
                  <motion.div
                    key="vps"
                    variants={paneEnter(reduced)}
                    initial="hidden"
                    animate="show"
                    className="flex min-h-0 flex-1 flex-col"
                  >
                    {vpsFleetPane}
                  </motion.div>
                </TabsContent>
              ) : null}

              {canViewPlatform ? (
                <TabsContent value="platform" className="mt-0 flex min-h-0 flex-col">
                  <motion.div
                    key="platform"
                    variants={paneEnter(reduced)}
                    initial="hidden"
                    animate="show"
                    className="flex min-h-0 flex-1 flex-col"
                  >
                    <DashboardPlatform
                      servers={platformServers}
                      canManagePlatform={canManagePlatform}
                    />
                  </motion.div>
                </TabsContent>
              ) : null}
            </Tabs>
          ) : canViewVps ? (
            <motion.div
              variants={paneEnter(reduced)}
              initial="hidden"
              animate="show"
              className="flex min-h-0 flex-1 flex-col"
            >
              {vpsFleetPane}
            </motion.div>
          ) : (
            <DashboardWorkspace />
          )}
        </div>

        {/* Right column: activity rail */}
        <aside className="flex w-full flex-col lg:w-[320px] lg:shrink-0 lg:self-stretch">
          <DashboardActivity activities={recentActivity} />
        </aside>
      </div>
    </motion.div>
  );
};

export default Dashboard;
