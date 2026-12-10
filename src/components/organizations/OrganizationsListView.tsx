/**
 * OrganizationsListView — /organizations command surface.
 *
 * Active context band → Frame KPIs → Filters toolbar → expandable memberships
 * DataGrid → Fleet (cross-org resources) panel.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Building2,
  ChevronDownIcon,
  ChevronRight,
  ChevronUpIcon,
  FunnelXIcon,
  Globe2,
  Grid3x3,
  Key,
  List,
  ListFilterIcon,
  RefreshCw,
  SearchIcon,
  Server,
  Ticket,
  Boxes,
} from "lucide-react";
import {
  type ColumnDef,
  type ExpandedState,
  getCoreRowModel,
  getExpandedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { Badge } from "@/components/reui/badge";
import {
  createFilter,
  Filters,
  type Filter,
  type FilterFieldConfig,
} from "@/components/reui/filters";
import { Button } from "@/components/ui/button";
import { PageHero } from "@/components/layouts/PageHero";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import { Skeleton } from "@/components/ui/skeleton";
import Pagination from "@/components/ui/Pagination";
import {
  DataGrid,
  DataGridContainer,
} from "@/components/data-grid/data-grid";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import { ActiveContextBand } from "@/components/organizations/ActiveContextBand";
import { OrgListKpis } from "@/components/organizations/OrgListKpis";
import {
  createOrganizationColumns,
  createVpsColumns,
  createTicketColumns,
  createSshKeyColumns,
  createHostingColumns,
  createPlatformColumns,
} from "@/components/organizations/columns";
import type {
  OrganizationResources,
  OrganizationWithStats,
} from "@/types/organizations";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface TotalStats {
  organizations: number;
  vpsInstances: number;
  tickets: number;
  sshKeys: number;
  hosting: number;
  platform: number;
  members: number;
}

interface PaginationInfo {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface OrganizationsListViewProps {
  organizations: OrganizationWithStats[];
  organizationResources: OrganizationResources[];
  filteredOrganizations: OrganizationWithStats[];
  filteredResources: OrganizationResources[];
  loading: boolean;
  loadingResources: boolean;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  selectedOrgFilter: string;
  setSelectedOrgFilter: (orgId: string) => void;
  totalStats: TotalStats;
  vpsEnabled: boolean;
  hostingEnabled: boolean;
  platformEnabled?: boolean;
  pagination: PaginationInfo;
  onPageChange: (page: number) => void;
  onItemsPerPageChange: (limit: number) => void;
  resourceViewMode: "grid" | "list";
  setResourceViewMode: (mode: "grid" | "list") => void;
  formatTimestamp: (timestamp: string | undefined) => string;
  getStatusBadgeVariant: (
    status: string,
  ) => React.ComponentProps<typeof Badge>["variant"];
  getProviderSyncedLabel: (providerType: string) => string;
  onOrganizationClick: (orgId: string) => void;
  onRefreshOrganizations: () => void;
  onRefreshResources: () => void;
  onOpenOrganizationVPS: (orgId: string, vpsId: string) => void;
  onOpenOrganizationTicket: (orgId: string, ticketId: string) => void;
  onOpenOrganizationSSHKeys: (orgId: string, keyId?: string) => void;
  onOpenOrganizationHosting: (orgId: string, subscriptionId: string) => void;
  onOpenOrganizationPlatform?: (orgId: string, serverId: string) => void;
  onCreateOrganizationVPS: (orgId: string) => void;
  onCreateOrganizationHosting: (orgId: string) => void;
  onCreateOrganizationPlatform?: (orgId: string) => void;
  onCreateOrganizationTicket: (orgId: string) => void;
  activeOrganizationId?: string | null;
  onSwitchOrganization: (orgId: string) => void;
}

const denseTableLayout = {
  dense: true,
  rowBorder: true,
  headerBackground: true,
  width: "auto" as const,
};

const denseTableClassNames = {
  header: "text-muted-foreground font-mono text-xs uppercase tracking-wide",
  body: "text-sm",
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export const OrganizationsListView: React.FC<OrganizationsListViewProps> = (
  props,
) => {
  const helpers = useMemo(
    () => ({
      formatTimestamp: props.formatTimestamp,
      getStatusBadgeVariant: props.getStatusBadgeVariant,
      getProviderSyncedLabel: props.getProviderSyncedLabel,
    }),
    [
      props.formatTimestamp,
      props.getStatusBadgeVariant,
      props.getProviderSyncedLabel,
    ],
  );

  return (
    <>
      <PageHero
        description="Manage your organization memberships and view resources across all your teams in one place."
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Building2 className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />

      <ActiveContextBand
        organizations={props.organizations}
        activeOrganizationId={props.activeOrganizationId}
        onOrganizationClick={props.onOrganizationClick}
        onSwitchOrganization={props.onSwitchOrganization}
      />

      <OrgListKpis
        stats={props.totalStats}
        vpsEnabled={props.vpsEnabled}
        hostingEnabled={props.hostingEnabled}
        platformEnabled={props.platformEnabled}
        loading={props.loading}
      />

      <OrganizationsToolbar
        organizations={props.organizations}
        searchTerm={props.searchTerm}
        setSearchTerm={props.setSearchTerm}
        selectedOrgFilter={props.selectedOrgFilter}
        setSelectedOrgFilter={props.setSelectedOrgFilter}
        onRefresh={props.onRefreshOrganizations}
      />

      <OrganizationsDataGrid
        organizations={props.filteredOrganizations}
        organizationResources={props.organizationResources}
        loading={props.loading}
        vpsEnabled={props.vpsEnabled}
        hostingEnabled={props.hostingEnabled}
        platformEnabled={props.platformEnabled}
        searchTerm={props.searchTerm}
        pagination={props.pagination}
        onPageChange={props.onPageChange}
        onItemsPerPageChange={props.onItemsPerPageChange}
        onRowClick={props.onOrganizationClick}
        onOpenOrganizationVPS={props.onOpenOrganizationVPS}
        onOpenOrganizationTicket={props.onOpenOrganizationTicket}
        onOpenOrganizationSSHKeys={props.onOpenOrganizationSSHKeys}
        onOpenOrganizationHosting={props.onOpenOrganizationHosting}
        onOpenOrganizationPlatform={props.onOpenOrganizationPlatform}
        onCreateOrganizationVPS={props.onCreateOrganizationVPS}
        onCreateOrganizationHosting={props.onCreateOrganizationHosting}
        onCreateOrganizationPlatform={props.onCreateOrganizationPlatform}
        onCreateOrganizationTicket={props.onCreateOrganizationTicket}
      />

      <CrossOrgResourcesSection
        organizationResources={props.filteredResources}
        allOrganizations={props.organizations}
        loading={props.loadingResources}
        vpsEnabled={props.vpsEnabled}
        hostingEnabled={props.hostingEnabled}
        platformEnabled={props.platformEnabled}
        selectedOrgFilter={props.selectedOrgFilter}
        setSelectedOrgFilter={props.setSelectedOrgFilter}
        resourceViewMode={props.resourceViewMode}
        setResourceViewMode={props.setResourceViewMode}
        onRefresh={props.onRefreshResources}
        helpers={helpers}
        onOpenOrganizationVPS={props.onOpenOrganizationVPS}
        onOpenOrganizationTicket={props.onOpenOrganizationTicket}
        onOpenOrganizationSSHKeys={props.onOpenOrganizationSSHKeys}
        onOpenOrganizationHosting={props.onOpenOrganizationHosting}
        onOpenOrganizationPlatform={props.onOpenOrganizationPlatform}
        onCreateOrganizationVPS={props.onCreateOrganizationVPS}
        onCreateOrganizationHosting={props.onCreateOrganizationHosting}
        onCreateOrganizationPlatform={props.onCreateOrganizationPlatform}
        onCreateOrganizationTicket={props.onCreateOrganizationTicket}
      />
    </>
  );
};

// ---------------------------------------------------------------------------
// Filters toolbar (c-filters-7 composition)
// ---------------------------------------------------------------------------

function OrganizationsToolbar({
  organizations,
  searchTerm,
  setSearchTerm,
  selectedOrgFilter,
  setSelectedOrgFilter,
  onRefresh,
}: {
  organizations: OrganizationWithStats[];
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  selectedOrgFilter: string;
  setSelectedOrgFilter: (orgId: string) => void;
  onRefresh: () => void;
}) {
  const filtersFromState = useCallback((): Filter[] => {
    const next: Filter[] = [];
    if (searchTerm.trim()) {
      next.push(createFilter("q", "contains", [searchTerm]));
    }
    if (selectedOrgFilter !== "all") {
      next.push(createFilter("org", "is", [selectedOrgFilter]));
    }
    return next;
  }, [searchTerm, selectedOrgFilter]);

  const [filters, setFilters] = useState<Filter[]>(() => filtersFromState());

  useEffect(() => {
    setFilters(filtersFromState());
  }, [filtersFromState]);

  const fields: FilterFieldConfig[] = useMemo(
    () => [
      {
        key: "q",
        label: "Search",
        icon: <SearchIcon className="size-3.5" />,
        type: "text",
        className: "w-52",
        placeholder: "Organization name",
        operators: [
          { value: "contains", label: "contains" },
          { value: "is", label: "is exactly" },
        ],
      },
      {
        key: "org",
        label: "Fleet org",
        icon: <Building2 className="size-3.5" />,
        type: "select",
        searchable: true,
        className: "w-[180px]",
        operators: [{ value: "is", label: "is" }],
        options: organizations.map((org) => ({
          value: org.id,
          label: org.name,
        })),
      },
    ],
    [organizations],
  );

  const applyFilters = (next: Filter[]) => {
    setFilters(next);
    const search = next.find((f) => f.field === "q");
    const org = next.find((f) => f.field === "org");
    setSearchTerm(
      typeof search?.values[0] === "string" ? search.values[0] : "",
    );
    setSelectedOrgFilter(
      typeof org?.values[0] === "string" && org.values[0]
        ? org.values[0]
        : "all",
    );
  };

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <Filters
          filters={filters}
          fields={fields}
          onChange={applyFilters}
          size="sm"
          allowMultiple={false}
          trigger={
            <Button variant="outline" size="sm" className="gap-1.5" aria-label="Add filter">
              <ListFilterIcon className="size-3.5" />
              Filter
            </Button>
          }
        />
        {filters.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-muted-foreground"
            onClick={() => applyFilters([])}
          >
            <FunnelXIcon className="size-3.5" />
            Clear
          </Button>
        )}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
        <RefreshCw className="mr-2 size-3.5" />
        Refresh
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Memberships DataGrid (expandable)
// ---------------------------------------------------------------------------

const OrganizationsDataGrid: React.FC<{
  organizations: OrganizationWithStats[];
  organizationResources: OrganizationResources[];
  loading: boolean;
  vpsEnabled: boolean;
  hostingEnabled: boolean;
  platformEnabled?: boolean;
  searchTerm: string;
  pagination: PaginationInfo;
  onPageChange: (page: number) => void;
  onItemsPerPageChange: (limit: number) => void;
  onRowClick: (orgId: string) => void;
  onOpenOrganizationVPS: (orgId: string, vpsId: string) => void;
  onOpenOrganizationTicket: (orgId: string, ticketId: string) => void;
  onOpenOrganizationSSHKeys: (orgId: string, keyId?: string) => void;
  onOpenOrganizationHosting: (orgId: string, subscriptionId: string) => void;
  onOpenOrganizationPlatform?: (orgId: string, serverId: string) => void;
  onCreateOrganizationVPS: (orgId: string) => void;
  onCreateOrganizationHosting: (orgId: string) => void;
  onCreateOrganizationPlatform?: (orgId: string) => void;
  onCreateOrganizationTicket: (orgId: string) => void;
}> = ({
  organizations,
  organizationResources,
  loading,
  vpsEnabled,
  hostingEnabled,
  platformEnabled,
  searchTerm,
  pagination,
  onPageChange,
  onItemsPerPageChange,
  onRowClick,
  onOpenOrganizationVPS,
  onOpenOrganizationTicket,
  onOpenOrganizationSSHKeys,
  onOpenOrganizationHosting,
  onOpenOrganizationPlatform,
  onCreateOrganizationVPS,
  onCreateOrganizationHosting,
  onCreateOrganizationPlatform,
  onCreateOrganizationTicket,
}) => {
  const [expanded, setExpanded] = useState<ExpandedState>({});

  const resourcesByOrg = useMemo(() => {
    const map = new Map<string, OrganizationResources>();
    organizationResources.forEach((r) => map.set(r.organization_id, r));
    return map;
  }, [organizationResources]);

  const columns = useMemo<ColumnDef<OrganizationWithStats>[]>(() => {
    const base = createOrganizationColumns({
      onRowClick: (org) => onRowClick(org.id),
      vpsEnabled,
      platformEnabled,
    });

    const expandCol: ColumnDef<OrganizationWithStats> = {
      id: "expand",
      header: () => null,
      size: 36,
      enableSorting: false,
      enableHiding: false,
      cell: ({ row }) =>
        row.getCanExpand() ? (
          <Button
            size="icon-xs"
            variant="ghost"
            className="size-6 text-muted-foreground hover:bg-transparent"
            onClick={(e) => {
              e.stopPropagation();
              row.getToggleExpandedHandler()();
            }}
            aria-label={
              row.getIsExpanded()
                ? `Collapse fleet for ${row.original.name}`
                : `Expand fleet for ${row.original.name}`
            }
          >
            {row.getIsExpanded() ? (
              <ChevronUpIcon className="size-4" aria-hidden />
            ) : (
              <ChevronDownIcon className="size-4" aria-hidden />
            )}
          </Button>
        ) : null,
      meta: {
        className: "w-9 min-w-[36px]",
        expandedContent: (org: OrganizationWithStats) => {
          const resources = resourcesByOrg.get(org.id);
          return (
            <OrgExpansionPanel
              org={org}
              resources={resources}
              vpsEnabled={vpsEnabled}
              hostingEnabled={hostingEnabled}
              platformEnabled={platformEnabled}
              onOpenDetails={() => onRowClick(org.id)}
              onCreateVps={() => onCreateOrganizationVPS(org.id)}
              onCreateTicket={() => onCreateOrganizationTicket(org.id)}
              onCreateHosting={() => onCreateOrganizationHosting(org.id)}
              onCreatePlatform={() => onCreateOrganizationPlatform?.(org.id)}
              onOpenSsh={() => onOpenOrganizationSSHKeys(org.id)}
              onOpenVps={(id) => onOpenOrganizationVPS(org.id, id)}
              onOpenTicket={(id) => onOpenOrganizationTicket(org.id, id)}
              onOpenHosting={(id) => onOpenOrganizationHosting(org.id, id)}
              onOpenPlatform={(id) => onOpenOrganizationPlatform?.(org.id, id)}
            />
          );
        },
      },
    };

    return [expandCol, ...base];
  }, [
    vpsEnabled,
    hostingEnabled,
    platformEnabled,
    onRowClick,
    resourcesByOrg,
    onCreateOrganizationVPS,
    onCreateOrganizationTicket,
    onCreateOrganizationHosting,
    onCreateOrganizationPlatform,
    onOpenOrganizationSSHKeys,
    onOpenOrganizationVPS,
    onOpenOrganizationTicket,
    onOpenOrganizationHosting,
    onOpenOrganizationPlatform,
  ]);

  const table = useReactTable({
    data: organizations,
    columns,
    state: { globalFilter: searchTerm, expanded },
    onExpandedChange: setExpanded,
    onGlobalFilterChange: () => undefined,
    getRowCanExpand: () => true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
  });

  const isEmpty = !loading && organizations.length === 0;

  return (
    <Frame
      stacked
      dense
      className="w-full border-l-2 border-l-primary/40"
    >
      <FrameHeader className="bg-card">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              Memberships
            </p>
            <FrameTitle>Your Organizations</FrameTitle>
            <FrameDescription>
              {searchTerm
                ? `${organizations.length} matching on this page`
                : `Page ${pagination.page} of ${pagination.totalPages || 1}`}
            </FrameDescription>
          </div>
        </div>
      </FrameHeader>

      <FramePanel className="p-0 shadow-none">
        {isEmpty ? (
          <Empty className="border-0 border-solid border-l-0 bg-transparent py-14 ring-0">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden className="h-24 w-22 text-primary">
                  <Building2 className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>No organizations found</EmptyTitle>
              <EmptyDescription>
                {searchTerm
                  ? "Try a different search, or clear filters to see all memberships."
                  : "You are not a member of any organizations yet."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <DataGrid
            table={table}
            recordCount={pagination.total}
            isLoading={loading}
            onRowClick={(org) => onRowClick(org.id)}
            tableLayout={denseTableLayout}
            tableClassNames={denseTableClassNames}
            emptyMessage="No organizations found"
          >
            <DataGridContainer border={false}>
              <DataGridScrollArea>
                <DataGridTable />
              </DataGridScrollArea>
            </DataGridContainer>
          </DataGrid>
        )}

        {!searchTerm && pagination.total > 0 && (
          <div className="border-t border-border/60 px-3 py-2">
            <Pagination
              currentPage={pagination.page}
              totalItems={pagination.total}
              itemsPerPage={pagination.limit}
              onPageChange={onPageChange}
              onItemsPerPageChange={onItemsPerPageChange}
              showItemsPerPage={true}
              itemsPerPageOptions={[10, 20, 50]}
            />
          </div>
        )}
      </FramePanel>
    </Frame>
  );
};

// ---------------------------------------------------------------------------
// Expandable row content
// ---------------------------------------------------------------------------

function OrgExpansionPanel({
  org,
  resources,
  vpsEnabled,
  hostingEnabled,
  platformEnabled,
  onOpenDetails,
  onCreateVps,
  onCreateTicket,
  onCreateHosting,
  onCreatePlatform,
  onOpenSsh,
  onOpenVps,
  onOpenTicket,
  onOpenHosting,
  onOpenPlatform,
}: {
  org: OrganizationWithStats;
  resources?: OrganizationResources;
  vpsEnabled: boolean;
  hostingEnabled: boolean;
  platformEnabled?: boolean;
  onOpenDetails: () => void;
  onCreateVps: () => void;
  onCreateTicket: () => void;
  onCreateHosting: () => void;
  onCreatePlatform?: () => void;
  onOpenSsh: () => void;
  onOpenVps: (id: string) => void;
  onOpenTicket: (id: string) => void;
  onOpenHosting: (id: string) => void;
  onOpenPlatform?: (id: string) => void;
}) {
  const vpsCount = resources?.vps_instances.length ?? org.stats.vps_count;
  const ticketCount = resources?.tickets.length ?? org.stats.ticket_count;
  const sshCount = resources?.ssh_keys.length ?? org.stats.ssh_key_count;
  const hostingCount =
    resources?.hosting_subscriptions.length ?? org.stats.hosting_count ?? 0;
  const platformCount =
    resources?.platform_servers?.length ?? org.stats.platform_count ?? 0;

  return (
    <div className="space-y-3 bg-muted/20 px-4 py-3 transition-colors duration-200">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {vpsEnabled && (
          <span className="inline-flex items-center gap-1">
            <Server className="size-3" />
            {vpsCount} VPS
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <Ticket className="size-3" />
          {ticketCount} open tickets
        </span>
        {vpsEnabled && (
          <span className="inline-flex items-center gap-1">
            <Key className="size-3" />
            {sshCount} SSH
          </span>
        )}
        {hostingEnabled && (
          <span className="inline-flex items-center gap-1">
            <Globe2 className="size-3" />
            {hostingCount} hosting
          </span>
        )}
        {platformEnabled && (
          <span className="inline-flex items-center gap-1">
            <Boxes className="size-3" />
            {platformCount} App Platform
          </span>
        )}
        <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-muted-foreground/80">
          fleet preview
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onOpenDetails}>
          Open workspace
          <ChevronRight className="ml-1 size-3.5" />
        </Button>
        {vpsEnabled && resources?.permissions.vps_create && (
          <Button type="button" size="sm" variant="outline" onClick={onCreateVps}>
            Create VPS
          </Button>
        )}
        {resources?.permissions.tickets_create && (
          <Button type="button" size="sm" variant="outline" onClick={onCreateTicket}>
            Create ticket
          </Button>
        )}
        {vpsEnabled && resources?.permissions.ssh_keys_view && (
          <Button type="button" size="sm" variant="outline" onClick={onOpenSsh}>
            Open SSH Keys
          </Button>
        )}
        {hostingEnabled && resources?.permissions.hosting_manage && (
          <Button type="button" size="sm" variant="outline" onClick={onCreateHosting}>
            Create hosting
          </Button>
        )}
        {platformEnabled && resources?.permissions.platform_manage && onCreatePlatform && (
          <Button type="button" size="sm" variant="outline" onClick={onCreatePlatform}>
            Create App Platform
          </Button>
        )}
      </div>

      {resources && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {vpsEnabled &&
            resources.permissions.vps_view &&
            resources.vps_instances.slice(0, 3).map((vps) => (
              <button
                key={vps.id}
                type="button"
                onClick={() => onOpenVps(vps.id)}
                className="rounded-md border border-border/60 bg-card px-2.5 py-2 text-left text-xs transition-colors hover:border-primary/40"
              >
                <span className="block truncate font-medium">{vps.label}</span>
                <span className="text-muted-foreground">{vps.status}</span>
              </button>
            ))}
          {resources.permissions.tickets_view &&
            resources.tickets.slice(0, 3).map((ticket) => (
              <button
                key={ticket.id}
                type="button"
                onClick={() => onOpenTicket(ticket.id)}
                className="rounded-md border border-border/60 bg-card px-2.5 py-2 text-left text-xs transition-colors hover:border-primary/40"
              >
                <span className="block truncate font-medium">{ticket.subject}</span>
                <span className="text-muted-foreground">{ticket.status}</span>
              </button>
            ))}
          {hostingEnabled &&
            resources.permissions.hosting_view &&
            resources.hosting_subscriptions.slice(0, 3).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => onOpenHosting(sub.id)}
                className="rounded-md border border-border/60 bg-card px-2.5 py-2 text-left text-xs transition-colors hover:border-primary/40"
              >
                <span className="block truncate font-medium">
                  {sub.domain || sub.id}
                </span>
                <span className="text-muted-foreground">{sub.status}</span>
              </button>
            ))}
          {platformEnabled &&
            resources.permissions.platform_view &&
            onOpenPlatform &&
            (resources.platform_servers || []).slice(0, 3).map((server) => (
              <button
                key={server.id}
                type="button"
                onClick={() => onOpenPlatform(server.id)}
                className="rounded-md border border-border/60 bg-card px-2.5 py-2 text-left text-xs transition-colors hover:border-primary/40"
              >
                <span className="block truncate font-medium">{server.label}</span>
                <span className="text-muted-foreground">{server.status}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fleet panel (cross-org resources)
// ---------------------------------------------------------------------------

interface CrossOrgResourcesProps {
  organizationResources: OrganizationResources[];
  allOrganizations: OrganizationWithStats[];
  loading: boolean;
  vpsEnabled: boolean;
  hostingEnabled: boolean;
  platformEnabled?: boolean;
  selectedOrgFilter: string;
  setSelectedOrgFilter: (orgId: string) => void;
  resourceViewMode: "grid" | "list";
  setResourceViewMode: (mode: "grid" | "list") => void;
  onRefresh: () => void;
  helpers: {
    formatTimestamp: (timestamp: string | undefined) => string;
    getStatusBadgeVariant: (
      status: string,
    ) => React.ComponentProps<typeof Badge>["variant"];
    getProviderSyncedLabel: (providerType: string) => string;
  };
  onOpenOrganizationVPS: (orgId: string, vpsId: string) => void;
  onOpenOrganizationTicket: (orgId: string, ticketId: string) => void;
  onOpenOrganizationSSHKeys: (orgId: string, keyId?: string) => void;
  onOpenOrganizationHosting: (orgId: string, subscriptionId: string) => void;
  onOpenOrganizationPlatform?: (orgId: string, serverId: string) => void;
  onCreateOrganizationVPS: (orgId: string) => void;
  onCreateOrganizationHosting: (orgId: string) => void;
  onCreateOrganizationPlatform?: (orgId: string) => void;
  onCreateOrganizationTicket: (orgId: string) => void;
}

const CrossOrgResourcesSection: React.FC<CrossOrgResourcesProps> = ({
  organizationResources,
  loading,
  vpsEnabled,
  hostingEnabled,
  platformEnabled,
  selectedOrgFilter,
  resourceViewMode,
  setResourceViewMode,
  onRefresh,
  helpers,
  onOpenOrganizationVPS,
  onOpenOrganizationTicket,
  onOpenOrganizationSSHKeys,
  onOpenOrganizationHosting,
  onOpenOrganizationPlatform,
  onCreateOrganizationVPS,
  onCreateOrganizationHosting,
  onCreateOrganizationPlatform,
  onCreateOrganizationTicket,
}) => {
  const subtitle = [
    vpsEnabled && "VPS",
    vpsEnabled && "SSH keys",
    hostingEnabled && "hosting",
    platformEnabled && "App Platform",
    "tickets",
  ]
    .filter(Boolean)
    .join(", ") + " across your memberships";

  return (
    <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
      <FrameHeader className="bg-card">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              Fleet
            </p>
            <FrameTitle>Cross-Organization Resources</FrameTitle>
            <FrameDescription>{subtitle}</FrameDescription>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-md border border-border/70 p-0.5">
              <Button
                variant={resourceViewMode === "grid" ? "default" : "ghost"}
                size="sm"
                className="h-7 px-2"
                onClick={() => setResourceViewMode("grid")}
                aria-label="Grid view"
              >
                <Grid3x3 className="size-3.5" />
              </Button>
              <Button
                variant={resourceViewMode === "list" ? "default" : "ghost"}
                size="sm"
                className="h-7 px-2"
                onClick={() => setResourceViewMode("list")}
                aria-label="List view"
              >
                <List className="size-3.5" />
              </Button>
            </div>
            <Button variant="outline" size="sm" onClick={onRefresh}>
              <RefreshCw className="mr-2 size-3.5" />
              Refresh
            </Button>
          </div>
        </div>
      </FrameHeader>

      <FramePanel className="space-y-6 p-4 shadow-none sm:p-5">
        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : organizationResources.length === 0 ? (
          <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-14 ring-1 ring-foreground/10">
            <EmptyHeader>
              <EmptyMedia>
                <IconStack aria-hidden className="h-24 w-22 text-primary">
                  <Server className="size-5 text-primary" />
                </IconStack>
              </EmptyMedia>
              <EmptyTitle>No resources found</EmptyTitle>
              <EmptyDescription>
                {selectedOrgFilter !== "all"
                  ? "This organization has no resources yet"
                  : subtitle}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div
            className={cn(
              "space-y-4",
              resourceViewMode === "grid" && "lg:space-y-6",
            )}
          >
            {organizationResources.map((resourceGroup) => (
              <OrgResourceCard
                key={resourceGroup.organization_id}
                resourceGroup={resourceGroup}
                vpsEnabled={vpsEnabled}
                hostingEnabled={hostingEnabled}
                platformEnabled={platformEnabled}
                resourceViewMode={resourceViewMode}
                helpers={helpers}
                onOpenOrganizationVPS={onOpenOrganizationVPS}
                onOpenOrganizationTicket={onOpenOrganizationTicket}
                onOpenOrganizationSSHKeys={onOpenOrganizationSSHKeys}
                onOpenOrganizationHosting={onOpenOrganizationHosting}
                onOpenOrganizationPlatform={onOpenOrganizationPlatform}
                onCreateOrganizationVPS={onCreateOrganizationVPS}
                onCreateOrganizationHosting={onCreateOrganizationHosting}
                onCreateOrganizationPlatform={onCreateOrganizationPlatform}
                onCreateOrganizationTicket={onCreateOrganizationTicket}
              />
            ))}
          </div>
        )}
      </FramePanel>
    </Frame>
  );
};

// ---------------------------------------------------------------------------
// Per-org fleet card
// ---------------------------------------------------------------------------

const OrgResourceCard: React.FC<{
  resourceGroup: OrganizationResources;
  vpsEnabled: boolean;
  hostingEnabled: boolean;
  platformEnabled?: boolean;
  resourceViewMode: "grid" | "list";
  helpers: CrossOrgResourcesProps["helpers"];
  onOpenOrganizationVPS: (orgId: string, vpsId: string) => void;
  onOpenOrganizationTicket: (orgId: string, ticketId: string) => void;
  onOpenOrganizationSSHKeys: (orgId: string, keyId?: string) => void;
  onOpenOrganizationHosting: (orgId: string, subscriptionId: string) => void;
  onOpenOrganizationPlatform?: (orgId: string, serverId: string) => void;
  onCreateOrganizationVPS: (orgId: string) => void;
  onCreateOrganizationHosting: (orgId: string) => void;
  onCreateOrganizationPlatform?: (orgId: string) => void;
  onCreateOrganizationTicket: (orgId: string) => void;
}> = ({
  resourceGroup,
  vpsEnabled,
  hostingEnabled,
  platformEnabled,
  resourceViewMode,
  helpers,
  onOpenOrganizationVPS,
  onOpenOrganizationTicket,
  onOpenOrganizationSSHKeys,
  onOpenOrganizationHosting,
  onOpenOrganizationPlatform,
  onCreateOrganizationVPS,
  onCreateOrganizationHosting,
  onCreateOrganizationPlatform,
  onCreateOrganizationTicket,
}) => {
  const orgId = resourceGroup.organization_id;
  const platformServers = resourceGroup.platform_servers || [];
  const hasAny =
    (vpsEnabled &&
      resourceGroup.permissions.vps_view &&
      resourceGroup.vps_instances.length > 0) ||
    (resourceGroup.permissions.tickets_view &&
      resourceGroup.tickets.length > 0) ||
    (vpsEnabled &&
      resourceGroup.permissions.ssh_keys_view &&
      resourceGroup.ssh_keys.length > 0) ||
    (hostingEnabled &&
      resourceGroup.permissions.hosting_view &&
      resourceGroup.hosting_subscriptions.length > 0) ||
    (platformEnabled &&
      resourceGroup.permissions.platform_view &&
      platformServers.length > 0);

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <div className="flex items-center justify-between border-b border-border/60 bg-muted/30 px-4 py-3 sm:px-5">
        <div>
          <h3 className="text-sm font-semibold">
            {resourceGroup.organization_name}
          </h3>
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
            {vpsEnabled && (
              <span className="flex items-center gap-1">
                <Server className="h-3 w-3" />
                {resourceGroup.vps_instances.length} VPS
              </span>
            )}
            <span className="flex items-center gap-1">
              <Ticket className="h-3 w-3" />
              {resourceGroup.tickets.length} tickets
            </span>
            {vpsEnabled && (
              <span className="flex items-center gap-1">
                <Key className="h-3 w-3" />
                {resourceGroup.ssh_keys.length} SSH keys
              </span>
            )}
            {hostingEnabled && (
              <span className="flex items-center gap-1">
                <Globe2 className="h-3 w-3" />
                {resourceGroup.hosting_subscriptions.length} hosting
              </span>
            )}
            {platformEnabled && (
              <span className="flex items-center gap-1">
                <Boxes className="h-3 w-3" />
                {platformServers.length} App Platform
              </span>
            )}
          </div>
        </div>
        <Link to={`/organizations/${orgId}`}>
          <Button variant="outline" size="sm">
            View details
            <ChevronRight className="ml-2 h-4 w-4" />
          </Button>
        </Link>
      </div>

      <div className="space-y-6 p-4 sm:p-5">
        {!hasAny && (
          <p className="py-4 text-center text-sm text-muted-foreground">
            No resources in this organization yet.
          </p>
        )}

        {vpsEnabled &&
          resourceGroup.permissions.vps_view &&
          resourceGroup.vps_instances.length > 0 && (
            <ResourceGridSection
              title="VPS Instances"
              showCreate={resourceGroup.permissions.vps_create}
              createLabel="Create VPS"
              onCreate={() => onCreateOrganizationVPS(orgId)}
            >
              <MiniDataGrid
                data={resourceGroup.vps_instances}
                columns={createVpsColumns(helpers, (vpsId) =>
                  onOpenOrganizationVPS(orgId, vpsId),
                )}
                onRowClick={(vps) => onOpenOrganizationVPS(orgId, vps.id)}
                dense={resourceViewMode === "list"}
              />
            </ResourceGridSection>
          )}

        {resourceGroup.permissions.tickets_view &&
          resourceGroup.tickets.length > 0 && (
            <ResourceGridSection
              title="Support Tickets"
              showCreate={resourceGroup.permissions.tickets_create}
              createLabel="Create ticket"
              onCreate={() => onCreateOrganizationTicket(orgId)}
            >
              <MiniDataGrid
                data={resourceGroup.tickets}
                columns={createTicketColumns(helpers, (ticketId) =>
                  onOpenOrganizationTicket(orgId, ticketId),
                )}
                onRowClick={(ticket) =>
                  onOpenOrganizationTicket(orgId, ticket.id)
                }
                dense={resourceViewMode === "list"}
              />
            </ResourceGridSection>
          )}

        {vpsEnabled &&
          resourceGroup.permissions.ssh_keys_view &&
          resourceGroup.ssh_keys.length > 0 && (
            <ResourceGridSection
              title="Organization SSH Keys"
              showOpen
              openLabel="Open SSH Keys"
              onOpen={() => onOpenOrganizationSSHKeys(orgId)}
            >
              <MiniDataGrid
                data={resourceGroup.ssh_keys}
                columns={createSshKeyColumns(helpers, (keyId) =>
                  onOpenOrganizationSSHKeys(orgId, keyId),
                )}
                dense={resourceViewMode === "list"}
              />
            </ResourceGridSection>
          )}

        {hostingEnabled &&
          resourceGroup.permissions.hosting_view &&
          resourceGroup.hosting_subscriptions.length > 0 && (
            <ResourceGridSection
              title="Web Hosting"
              showCreate={resourceGroup.permissions.hosting_manage}
              createLabel="Create Hosting"
              onCreate={() => onCreateOrganizationHosting(orgId)}
            >
              <MiniDataGrid
                data={resourceGroup.hosting_subscriptions}
                columns={createHostingColumns(helpers, (subId) =>
                  onOpenOrganizationHosting(orgId, subId),
                )}
                onRowClick={(sub) => onOpenOrganizationHosting(orgId, sub.id)}
                dense={resourceViewMode === "list"}
              />
            </ResourceGridSection>
          )}

        {platformEnabled &&
          resourceGroup.permissions.platform_view &&
          platformServers.length > 0 && (
            <ResourceGridSection
              title="App Platform"
              showCreate={Boolean(
                resourceGroup.permissions.platform_manage && onCreateOrganizationPlatform,
              )}
              createLabel="Create server"
              onCreate={() => onCreateOrganizationPlatform?.(orgId)}
            >
              <MiniDataGrid
                data={platformServers}
                columns={createPlatformColumns(helpers, (serverId) =>
                  onOpenOrganizationPlatform?.(orgId, serverId),
                )}
                onRowClick={(server) =>
                  onOpenOrganizationPlatform?.(orgId, server.id)
                }
                dense={resourceViewMode === "list"}
              />
            </ResourceGridSection>
          )}
      </div>
    </div>
  );
};

const ResourceGridSection: React.FC<{
  title: string;
  showCreate?: boolean;
  createLabel?: string;
  onCreate?: () => void;
  showOpen?: boolean;
  openLabel?: string;
  onOpen?: () => void;
  children: React.ReactNode;
}> = ({
  title,
  showCreate,
  createLabel,
  onCreate,
  showOpen,
  openLabel,
  onOpen,
  children,
}) => (
  <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <h4 className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
        {title}
      </h4>
      {showCreate && onCreate && (
        <Button type="button" variant="outline" size="sm" onClick={onCreate}>
          {createLabel}
        </Button>
      )}
      {showOpen && onOpen && (
        <Button type="button" variant="outline" size="sm" onClick={onOpen}>
          {openLabel}
        </Button>
      )}
    </div>
    {children}
  </div>
);

const MiniDataGrid: React.FC<{
  data: any[];
  columns: any[];
  onRowClick?: (row: any) => void;
  dense?: boolean;
}> = ({ data, columns, onRowClick, dense }) => {
  const pageSize = dense ? 8 : 5;
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  const showPagination = data.length > pageSize;

  return (
    <DataGrid
      table={table}
      recordCount={data.length}
      onRowClick={onRowClick}
      tableLayout={denseTableLayout}
      tableClassNames={denseTableClassNames}
      emptyMessage="No items"
    >
      <DataGridContainer>
        <DataGridScrollArea>
          <DataGridTable />
        </DataGridScrollArea>
      </DataGridContainer>
      {showPagination && (
        <DataGridPagination sizes={[pageSize, pageSize * 2, 24]} />
      )}
    </DataGrid>
  );
};
