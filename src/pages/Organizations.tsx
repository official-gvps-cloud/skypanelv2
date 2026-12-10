/**
 * Organizations Page — thin orchestrator.
 *
 * State management, data fetching, and navigation handlers live here.
 * All rendering is delegated to OrganizationsListView / OrganizationDetailView.
 *
 * Route: /organizations (list) and /organizations/:id (detail)
 */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/AuthContext";
import { apiClient } from "@/lib/api";
import { egressService } from "@/services/egressService";
import { paymentService, BillingSummary } from "@/services/paymentService";
import { Badge } from "@/components/reui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { OrganizationsListView } from "@/components/organizations/OrganizationsListView";
import { OrganizationDetailView } from "@/components/organizations/OrganizationDetailView";
import {
  OrganizationWithStats,
  OrganizationResources,
  OrganizationEgressOverview,
} from "@/types/organizations";
import type { Provider } from "@/types/provider";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ViewMode {
  type: "all" | "organization";
  organizationId?: string;
}

interface PaginationInfo {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

// ---------------------------------------------------------------------------
// Helpers (moved from the old monolith — reused by child components via props)
// ---------------------------------------------------------------------------

const getStatusBadgeVariant = (status: string): React.ComponentProps<typeof Badge>["variant"] => {
  switch (status.toLowerCase()) {
    case "running":
    case "open":
    case "billed":
      return "default";
    case "stopped":
    case "closed":
      return "secondary";
    case "provisioning":
    case "pending":
      return "outline";
    default:
      return "outline";
  }
};

const formatTimestamp = (timestamp: string | undefined): string => {
  if (!timestamp) return "—";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

const Organizations: React.FC = () => {
  const { data: hostingStatus } = useHostingStatus();
  const hostingEnabled = hostingStatus?.enabled === true;
  const { data: platformStatus } = usePlatformStatus();
  const platformEnabled = platformStatus?.enabled === true;
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;

  const [organizations, setOrganizations] = useState<OrganizationWithStats[]>([]);
  const [organizationResources, setOrganizationResources] = useState<OrganizationResources[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingResources, setLoadingResources] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>({ type: "all" });
  const [selectedOrgFilter, setSelectedOrgFilter] = useState<string>("all");
  const [resourceViewMode, setResourceViewMode] = useState<"grid" | "list">("grid");
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [pagination, setPagination] = useState<PaginationInfo>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 0,
  });
  const [providerNames, setProviderNames] = useState<Record<string, string>>({
    linode: "Provider",
  });

  // Egress state
  const [egressOverview, setEgressOverview] = useState<OrganizationEgressOverview | null>(null);
  const [egressLoading, setEgressLoading] = useState(false);
  const [egressMonth, setEgressMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [egressCredits, setEgressCredits] = useState<{
    creditsGb: number;
    warning: boolean;
    purchaseHistory: any[];
  } | null>(null);
  const [creditsLoading, setCreditsLoading] = useState(false);
  const [billingSummary, setBillingSummary] = useState<BillingSummary | null>(null);

  const { user, switchOrganization } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  // -------------------------------------------------------------------------
  // View mode sync with route param
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (id) {
      setViewMode({ type: "organization", organizationId: id });
    } else {
      setViewMode({ type: "all" });
    }
  }, [id]);

  // -------------------------------------------------------------------------
  // Data loading
  // -------------------------------------------------------------------------

  const loadOrganizations = useCallback(
    async (page = currentPage, limit = itemsPerPage) => {
      if (!user) return;
      setLoading(true);
      try {
        const data = await apiClient.get<{
          organizations: OrganizationWithStats[];
          pagination: PaginationInfo;
        }>(`/organizations?page=${page}&limit=${limit}`);
        setOrganizations(data.organizations || []);
        setPagination(data.pagination);
      } catch (error: any) {
        console.error("Failed to load organizations:", error);
        toast.errorDescribed("Failed to load organizations", error.message || "Unknown error");
      } finally {
        setLoading(false);
      }
    },
    [user, currentPage, itemsPerPage],
  );

  const loadOrganizationResources = useCallback(async () => {
    if (!user) return;
    setLoadingResources(true);
    try {
      const data = await apiClient.get<{ resources: OrganizationResources[] }>(
        "/organizations/resources",
      );
      setOrganizationResources(data.resources || []);
    } catch (error: any) {
      console.error("Failed to load organization resources:", error);
      toast.errorDescribed("Failed to load resources", error.message || "Unknown error");
    } finally {
      setLoadingResources(false);
    }
  }, [user]);

  const loadEgressOverview = useCallback(
    async (organizationId: string) => {
      if (!user) return;
      setEgressLoading(true);
      try {
        const data = await apiClient.get<{ overview: OrganizationEgressOverview }>(
          `/organizations/${organizationId}/egress?month=${egressMonth}`,
        );
        setEgressOverview(data.overview || null);
      } catch (error: any) {
        console.error("Failed to load egress overview:", error);
        toast.errorDescribed("Failed to load egress overview", error.message || "Unknown error");
      } finally {
        setEgressLoading(false);
      }
    },
    [user, egressMonth],
  );

  const loadEgressCredits = useCallback(async (organizationId: string) => {
    setCreditsLoading(true);
    try {
      const result = await egressService.getOrganizationEgressCredits(organizationId, 20);
      if (result.success && result.data) {
        setEgressCredits({
          creditsGb: result.data.creditsGb,
          warning: result.data.warning,
          purchaseHistory: result.data.purchaseHistory,
        });
      }
    } catch (error: any) {
      console.error("Failed to load egress credits:", error);
      toast.errorDescribed("Failed to load egress credits", error.message || "Unknown error");
    } finally {
      setCreditsLoading(false);
    }
  }, []);

  const loadBillingSummary = useCallback(async () => {
    if (!user) return;
    try {
      const result = await paymentService.getBillingSummary();
      if (result.success && result.summary) {
        setBillingSummary(result.summary);
      }
    } catch (error: any) {
      console.error("Failed to load billing summary:", error);
    }
  }, [user]);

  // -------------------------------------------------------------------------
  // Effects
  // -------------------------------------------------------------------------

  useEffect(() => {
    loadOrganizations(currentPage, itemsPerPage);
  }, [currentPage, itemsPerPage, loadOrganizations]);

  useEffect(() => {
    loadOrganizationResources();
  }, [loadOrganizationResources]);

  useEffect(() => {
    if (!user || !vpsEnabled) return;
    let cancelled = false;
    const fetchProviders = async () => {
      try {
        const data = await apiClient.get<{ providers: Provider[] }>("/vps/providers");
        if (cancelled) return;
        const names =
          data.providers?.reduce<Record<string, string>>((acc, provider) => {
            if (provider.type) acc[provider.type] = provider.name;
            return acc;
          }, {}) ?? {};
        if (Object.keys(names).length > 0) {
          setProviderNames((prev) => ({ ...prev, ...names }));
        }
      } catch (error) {
        console.error("Failed to load provider names:", error);
      }
    };
    fetchProviders();
    return () => {
      cancelled = true;
    };
  }, [user, vpsEnabled]);

  // -------------------------------------------------------------------------
  // Derived state
  // -------------------------------------------------------------------------

  const filteredOrganizations = useMemo(() => {
    if (!searchTerm) return organizations;
    return organizations.filter((org) =>
      org.name.toLowerCase().includes(searchTerm.toLowerCase()),
    );
  }, [organizations, searchTerm]);

  const filteredResources = useMemo(() => {
    if (selectedOrgFilter === "all") return organizationResources;
    return organizationResources.filter((r) => r.organization_id === selectedOrgFilter);
  }, [organizationResources, selectedOrgFilter]);

  const selectedOrganization = useMemo(() => {
    if (viewMode.type === "organization" && viewMode.organizationId) {
      return organizations.find((org) => org.id === viewMode.organizationId);
    }
    return null;
  }, [viewMode, organizations]);

  const selectedOrganizationResources = useMemo(() => {
    if (selectedOrganization) {
      return (
        organizationResources.find((r) => r.organization_id === selectedOrganization.id) || null
      );
    }
    return null;
  }, [selectedOrganization, organizationResources]);

  const totalStats = useMemo(
    () => ({
      organizations: pagination.total || organizations.length,
      vpsInstances: organizations.reduce((sum, org) => sum + org.stats.vps_count, 0),
      tickets: organizations.reduce((sum, org) => sum + org.stats.ticket_count, 0),
      sshKeys: organizations.reduce((sum, org) => sum + org.stats.ssh_key_count, 0),
      hosting: hostingEnabled
        ? organizations.reduce((sum, org) => sum + (org.stats.hosting_count || 0), 0)
        : 0,
      platform: platformEnabled
        ? organizations.reduce((sum, org) => sum + (org.stats.platform_count || 0), 0)
        : 0,
      members: organizations.reduce((sum, org) => sum + org.stats.member_count, 0),
    }),
    [organizations, pagination.total, hostingEnabled, platformEnabled],
  );

  // -------------------------------------------------------------------------
  // Egress data loading for detail view
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (selectedOrganization?.id) {
      if (vpsEnabled) {
        loadEgressOverview(selectedOrganization.id);
        loadEgressCredits(selectedOrganization.id);
      }
      loadBillingSummary();
    }
  }, [selectedOrganization?.id, vpsEnabled, loadEgressOverview, loadEgressCredits, loadBillingSummary]);

  // -------------------------------------------------------------------------
  // Navigation handlers
  // -------------------------------------------------------------------------

  const handleOrganizationClick = (orgId: string) => navigate(`/organizations/${orgId}`);
  const handleBackToAll = () => navigate("/organizations");

  const handleSwitchOrganization = async (orgId: string) => {
    try {
      await switchOrganization(orgId);
      toast.short("Switched organization context");
    } catch (error: any) {
      console.error("Failed to switch organization:", error);
      toast.errorDescribed("Failed to switch organization context", error.message || "Unknown error");
    }
  };

  const handleOpenOrganizationResource = async (
    orgId: string,
    destination: string,
    resourceName: string,
  ) => {
    try {
      if (user?.organizationId !== orgId) {
        await switchOrganization(orgId);
        toast.short("Switched organization context");
      }
      navigate(destination);
    } catch (error: any) {
      console.error("Failed to open organization resource", { resourceName }, error);
      toast.errorDescribed(`Failed to open organization ${resourceName}`, error.message || "Unknown error");
    }
  };

  const handleOpenOrganizationSSHKeys = async (orgId: string, keyId?: string) => {
    await handleOpenOrganizationResource(
      orgId,
      keyId ? `/ssh-keys?keyId=${keyId}` : "/ssh-keys",
      keyId ? "SSH key" : "SSH keys",
    );
  };

  const handleOpenOrganizationVPS = async (orgId: string, vpsId: string) => {
    await handleOpenOrganizationResource(orgId, `/vps/${vpsId}`, "VPS instance");
  };

  const handleOpenOrganizationTicket = async (orgId: string, ticketId: string) => {
    await handleOpenOrganizationResource(orgId, `/support?ticketId=${ticketId}`, "support ticket");
  };

  const handleOpenOrganizationHosting = async (orgId: string, subscriptionId: string) => {
    await handleOpenOrganizationResource(orgId, `/hosting/${subscriptionId}`, "hosting subscription");
  };

  const handleCreateOrganizationVPS = async (orgId: string) => {
    await handleOpenOrganizationResource(orgId, "/vps?create=1", "VPS creation");
  };

  const handleCreateOrganizationHosting = async (orgId: string) => {
    await handleOpenOrganizationResource(orgId, "/hosting/store", "hosting creation");
  };

  const handleOpenOrganizationPlatform = async (orgId: string, serverId: string) => {
    await handleOpenOrganizationResource(orgId, `/app-platform/${serverId}/overview`, "App Platform server");
  };

  const handleCreateOrganizationPlatform = async (orgId: string) => {
    await handleOpenOrganizationResource(orgId, "/app-platform/new", "App Platform creation");
  };

  const handleCreateOrganizationTicket = async (orgId: string) => {
    await handleOpenOrganizationResource(orgId, "/support?create=1", "support ticket creation");
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleItemsPerPageChange = (newLimit: number) => {
    setItemsPerPage(newLimit);
    setCurrentPage(1);
  };

  const handleOrganizationUpdated = useCallback(async () => {
    await Promise.all([
      loadOrganizations(currentPage, itemsPerPage),
      loadOrganizationResources(),
    ]);
  }, [currentPage, itemsPerPage, loadOrganizations, loadOrganizationResources]);

  const getProviderSyncedLabel = useCallback(
    (providerType: string) => {
      const normalizedType = providerType || "provider";
      const name =
        providerNames[normalizedType] ||
        normalizedType
          .replace(/[_-]+/g, " ")
          .replace(/\b\w/g, (char) => char.toUpperCase());
      return `${name} synced`;
    },
    [providerNames],
  );

  // -------------------------------------------------------------------------
  // Loading state (first load only)
  // -------------------------------------------------------------------------

  if (loading && currentPage === 1 && viewMode.type === "all") {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-20 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {viewMode.type === "all" ? (
        <OrganizationsListView
          organizations={organizations}
          organizationResources={organizationResources}
          filteredOrganizations={filteredOrganizations}
          filteredResources={filteredResources}
          loading={loading}
          loadingResources={loadingResources}
          searchTerm={searchTerm}
          setSearchTerm={setSearchTerm}
          selectedOrgFilter={selectedOrgFilter}
          setSelectedOrgFilter={setSelectedOrgFilter}
          totalStats={totalStats}
          vpsEnabled={vpsEnabled}
          hostingEnabled={hostingEnabled}
          platformEnabled={platformEnabled}
          pagination={pagination}
          onPageChange={handlePageChange}
          onItemsPerPageChange={handleItemsPerPageChange}
          resourceViewMode={resourceViewMode}
          setResourceViewMode={setResourceViewMode}
          formatTimestamp={formatTimestamp}
          getStatusBadgeVariant={getStatusBadgeVariant}
          getProviderSyncedLabel={getProviderSyncedLabel}
          onOrganizationClick={handleOrganizationClick}
          onRefreshOrganizations={() => {
            loadOrganizations(currentPage, itemsPerPage);
            loadOrganizationResources();
          }}
          onRefreshResources={loadOrganizationResources}
          onOpenOrganizationVPS={handleOpenOrganizationVPS}
          onOpenOrganizationTicket={handleOpenOrganizationTicket}
          onOpenOrganizationSSHKeys={handleOpenOrganizationSSHKeys}
          onOpenOrganizationHosting={handleOpenOrganizationHosting}
          onOpenOrganizationPlatform={handleOpenOrganizationPlatform}
          onCreateOrganizationVPS={handleCreateOrganizationVPS}
          onCreateOrganizationHosting={handleCreateOrganizationHosting}
          onCreateOrganizationPlatform={handleCreateOrganizationPlatform}
          onCreateOrganizationTicket={handleCreateOrganizationTicket}
          activeOrganizationId={user?.organizationId}
          onSwitchOrganization={handleSwitchOrganization}
        />
      ) : selectedOrganization ? (
        <OrganizationDetailView
          organization={selectedOrganization}
          resources={selectedOrganizationResources}
          loadingResources={loadingResources}
          isActiveOrganization={user?.organizationId === selectedOrganization.id}
          vpsEnabled={vpsEnabled}
          hostingEnabled={hostingEnabled}
          platformEnabled={platformEnabled}
          formatTimestamp={formatTimestamp}
          getProviderSyncedLabel={getProviderSyncedLabel}
          getStatusBadgeVariant={getStatusBadgeVariant}
          onBackToAll={handleBackToAll}
          onSwitchOrganization={handleSwitchOrganization}
          onCreateVps={() => handleCreateOrganizationVPS(selectedOrganization.id)}
          onCreateHosting={() => handleCreateOrganizationHosting(selectedOrganization.id)}
          onCreatePlatform={() => handleCreateOrganizationPlatform(selectedOrganization.id)}
          onOpenSshKeys={(keyId) => handleOpenOrganizationSSHKeys(selectedOrganization.id, keyId)}
          onCreateTicket={() => handleCreateOrganizationTicket(selectedOrganization.id)}
          onOpenVps={(vpsId) => handleOpenOrganizationVPS(selectedOrganization.id, vpsId)}
          onOpenHosting={(subscriptionId) =>
            handleOpenOrganizationHosting(selectedOrganization.id, subscriptionId)
          }
          onOpenPlatform={(serverId) =>
            handleOpenOrganizationPlatform(selectedOrganization.id, serverId)
          }
          onOpenTicket={(ticketId) => handleOpenOrganizationTicket(selectedOrganization.id, ticketId)}
          onOrganizationUpdated={handleOrganizationUpdated}
          egressOverview={egressOverview}
          egressLoading={egressLoading}
          egressMonth={egressMonth}
          setEgressMonth={setEgressMonth}
          onReloadEgress={() => loadEgressOverview(selectedOrganization.id)}
          egressCredits={egressCredits}
          creditsLoading={creditsLoading}
          billingSummary={billingSummary}
        />
      ) : null}
    </div>
  );
};

export default Organizations;
