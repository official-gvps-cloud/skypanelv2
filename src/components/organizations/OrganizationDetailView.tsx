/**
 * OrganizationDetailView — /organizations/:id switchable workspace shell.
 */

import React, { useEffect, useMemo } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  Shield,
  Boxes,
  StickyNote,
  ArrowUpDown,
  Settings,
} from "lucide-react";

import { Badge } from "@/components/reui/badge";
import { PageHero } from "@/components/layouts/PageHero";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Frame,
  FramePanel,
} from "@/components/shared/frame";
import TeamSettings from "@/components/settings/TeamSettings";
import { OrganizationResourceTables } from "@/components/organizations/OrganizationResourceTables";
import { OrganizationNotesSection } from "@/components/notes/OrganizationNotesSection";
import { OrganizationEgressSection } from "@/components/organizations/OrganizationEgressSection";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { cn } from "@/lib/utils";
import type { BillingSummary } from "@/services/paymentService";
import type {
  OrganizationEgressOverview,
  OrganizationResources,
  OrganizationWithStats,
} from "@/types/organizations";

export interface OrganizationDetailViewProps {
  organization: OrganizationWithStats;
  resources: OrganizationResources | null;
  loadingResources: boolean;
  isActiveOrganization: boolean;
  vpsEnabled: boolean;
  hostingEnabled: boolean;
  platformEnabled: boolean;

  formatTimestamp: (timestamp: string | undefined) => string;
  getProviderSyncedLabel: (providerType: string) => string;
  getStatusBadgeVariant: (
    status: string,
  ) => React.ComponentProps<typeof Badge>["variant"];

  onBackToAll: () => void;
  onSwitchOrganization: (orgId: string) => void;

  onCreateVps: () => void;
  onCreateHosting: () => void;
  onCreatePlatform: () => void;
  onOpenSshKeys: (keyId?: string) => void;
  onCreateTicket: () => void;
  onOpenVps: (vpsId: string) => void;
  onOpenHosting: (subscriptionId: string) => void;
  onOpenPlatform: (serverId: string) => void;
  onOpenTicket: (ticketId: string) => void;

  onOrganizationUpdated: () => void;

  egressOverview: OrganizationEgressOverview | null;
  egressLoading: boolean;
  egressMonth: string;
  setEgressMonth: (month: string) => void;
  onReloadEgress: () => void;
  egressCredits: {
    creditsGb: number;
    warning: boolean;
    purchaseHistory: any[];
  } | null;
  creditsLoading: boolean;
  billingSummary: BillingSummary | null;
}

function getRoleBadgeVariant(
  role: string,
): React.ComponentProps<typeof Badge>["variant"] {
  switch (role.toLowerCase()) {
    case "owner":
      return "default";
    case "admin":
      return "secondary";
    default:
      return "outline";
  }
}

function MetricCell({
  title,
  value,
  context,
}: {
  title: string;
  value: React.ReactNode;
  context: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2.5 px-4 py-3">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      <div className="space-y-2.5">
        <div className="text-2xl font-medium tracking-tight tabular-nums text-foreground">
          {value}
        </div>
        <Separator />
        <div className="text-xs text-muted-foreground">{context}</div>
      </div>
    </div>
  );
}

export const OrganizationDetailView: React.FC<OrganizationDetailViewProps> = ({
  organization,
  resources,
  loadingResources,
  isActiveOrganization,
  vpsEnabled,
  hostingEnabled,
  platformEnabled,
  formatTimestamp,
  getProviderSyncedLabel,
  getStatusBadgeVariant,
  onBackToAll,
  onSwitchOrganization,
  onCreateVps,
  onCreateHosting,
  onCreatePlatform,
  onOpenSshKeys,
  onCreateTicket,
  onOpenVps,
  onOpenHosting,
  onOpenPlatform,
  onOpenTicket,
  onOrganizationUpdated,
  egressOverview,
  egressLoading,
  egressMonth,
  setEgressMonth,
  onReloadEgress,
  egressCredits,
  creditsLoading,
  billingSummary,
}) => {
  const { setDynamicOverride, removeDynamicOverride } = useBreadcrumb();

  useEffect(() => {
    const path = `/organizations/${organization.id}`;
    setDynamicOverride(path, organization.name);
    return () => removeDynamicOverride(path);
  }, [
    organization.id,
    organization.name,
    setDynamicOverride,
    removeDynamicOverride,
  ]);

  const resourceCount = useMemo(() => {
    if (!resources) return 0;
    return (
      (vpsEnabled ? resources.vps_instances.length : 0) +
      resources.tickets.length +
      (vpsEnabled ? resources.ssh_keys.length : 0) +
      (hostingEnabled ? resources.hosting_subscriptions.length : 0) +
      (platformEnabled ? (resources.platform_servers || []).length : 0)
    );
  }, [resources, vpsEnabled, hostingEnabled, platformEnabled]);

  const kpiCells = useMemo(() => {
    const cells: Array<{ title: string; value: string; context: string }> = [
      {
        title: "Members",
        value: String(organization.stats.member_count),
        context: "In this organization",
      },
      {
        title: "Open tickets",
        value: String(organization.stats.ticket_count),
        context: "Open and in progress",
      },
    ];
    if (vpsEnabled) {
      cells.push({
        title: "VPS",
        value: String(organization.stats.vps_count),
        context: "Instances",
      });
      cells.push({
        title: "SSH keys",
        value: String(organization.stats.ssh_key_count),
        context: "Shared keys",
      });
    }
    if (hostingEnabled) {
      cells.push({
        title: "Hosting",
        value: String(organization.stats.hosting_count || 0),
        context: "Subscriptions",
      });
    }
    if (platformEnabled) {
      cells.push({
        title: "App Platform",
        value: String(organization.stats.platform_count || 0),
        context: "Servers",
      });
    }
    if (vpsEnabled && egressOverview) {
      cells.push({
        title: "Egress credits",
        value: `${(egressCredits?.creditsGb ?? 0).toFixed(2)} GB`,
        context: `Used ${(egressOverview.projectedTotals.totalMeasuredUsageGb ?? 0).toFixed(2)} GB`,
      });
    }
    return cells;
  }, [organization, vpsEnabled, hostingEnabled, platformEnabled, egressOverview, egressCredits]);

  return (
    <>
      <button
        type="button"
        onClick={onBackToAll}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden />
        All organizations
      </button>

      <PageHero
        description={
          organization.description ||
          (vpsEnabled
            ? "Manage this organization's resources, SSH keys, and team members"
            : "Manage this organization's resources and team members")
        }
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={getRoleBadgeVariant(organization.member_role)}>
              <Shield className="mr-1 h-3 w-3" />
              {organization.member_role}
            </Badge>
            {isActiveOrganization && (
              <Badge variant="success-light" className="font-normal">
                <CheckCircle2 className="mr-1 size-3" />
                Active context
              </Badge>
            )}
          </div>
        }
        cta={
          isActiveOrganization
            ? {
                label: "Active",
                icon: CheckCircle2,
                disabled: true,
              }
            : {
                label: "Switch to Organization",
                onClick: () => onSwitchOrganization(organization.id),
              }
        }
      />

      <Frame className="w-full border-l-2 border-l-primary/40" dense>
        <FramePanel className="p-0 shadow-none">
          <div
            className={cn(
              "grid divide-y divide-border sm:divide-y-0 sm:divide-x",
              kpiCells.length <= 3 && "sm:grid-cols-3",
              kpiCells.length === 4 && "sm:grid-cols-2 lg:grid-cols-4",
              kpiCells.length === 5 && "sm:grid-cols-2 lg:grid-cols-5",
              kpiCells.length >= 6 && "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6",
            )}
          >
            {kpiCells.map((cell) => (
              <MetricCell
                key={cell.title}
                title={cell.title}
                value={cell.value}
                context={cell.context}
              />
            ))}
          </div>
        </FramePanel>
      </Frame>

      <Tabs defaultValue="resources" className="w-full">
        <TabsList variant="raised" size="comfortable" className="mb-4 h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="resources">
            <Boxes className="mr-1.5 size-4" />
            Resources ({resourceCount})
          </TabsTrigger>
          <TabsTrigger value="notes">
            <StickyNote className="mr-1.5 size-4" />
            Notes
          </TabsTrigger>
          {vpsEnabled && (
            <TabsTrigger value="egress">
              <ArrowUpDown className="mr-1.5 size-4" />
              Egress
            </TabsTrigger>
          )}
          <TabsTrigger value="settings">
            <Settings className="mr-1.5 size-4" />
            Team Settings
          </TabsTrigger>
        </TabsList>

        <TabsContent value="resources" className="space-y-6">
          {loadingResources ? (
            <div className="space-y-4">
              <Skeleton className="h-10 w-full max-w-md" />
              <Skeleton className="h-48 w-full" />
            </div>
          ) : resources ? (
            <OrganizationResourceTables
              organizationId={organization.id}
              isActiveOrganization={isActiveOrganization}
              resources={resources}
              formatTimestamp={formatTimestamp}
              getProviderSyncedLabel={getProviderSyncedLabel}
              getStatusBadgeVariant={getStatusBadgeVariant}
              onCreateVps={onCreateVps}
              onCreateHosting={onCreateHosting}
              onCreatePlatform={onCreatePlatform}
              onOpenSshKeys={onOpenSshKeys}
              onCreateTicket={onCreateTicket}
              onOpenVps={onOpenVps}
              onOpenHosting={onOpenHosting}
              onOpenPlatform={onOpenPlatform}
              onOpenTicket={onOpenTicket}
              hostingEnabled={hostingEnabled}
              platformEnabled={platformEnabled}
              vpsEnabled={vpsEnabled}
            />
          ) : (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No resources available for this organization
            </div>
          )}
        </TabsContent>

        <TabsContent value="notes" className="space-y-6">
          <OrganizationNotesSection
            organizationId={organization.id}
            organizationName={organization.name}
          />
        </TabsContent>

        {vpsEnabled && (
          <TabsContent value="egress" className="space-y-6">
            <OrganizationEgressSection
              organizationId={organization.id}
              organizationName={organization.name}
              memberCount={organization.stats.member_count}
              egressOverview={egressOverview}
              egressLoading={egressLoading}
              egressMonth={egressMonth}
              setEgressMonth={setEgressMonth}
              onReloadEgress={onReloadEgress}
              egressCredits={egressCredits}
              creditsLoading={creditsLoading}
              billingSummary={billingSummary}
              resources={resources}
            />
          </TabsContent>
        )}

        <TabsContent value="settings">
          <TeamSettings
            organizationId={organization.id}
            organizationName={organization.name}
            onOrganizationUpdated={onOrganizationUpdated}
          />
        </TabsContent>
      </Tabs>
    </>
  );
};
