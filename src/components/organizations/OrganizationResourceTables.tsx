/**
 * OrganizationResourceTables — Frame + dense DataGrid resource tabs.
 */

import React, { useMemo } from "react";
import { Globe2, Key, Lock, Server, Ticket, Boxes } from "lucide-react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import {
  DataGrid,
  DataGridContainer,
} from "@/components/data-grid/data-grid";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import {
  createVpsColumns,
  createSshKeyColumns,
  createTicketColumns,
  createHostingColumns,
  createPlatformColumns,
} from "@/components/organizations/columns";
import type { OrganizationResources } from "@/types/organizations";

type BadgeVariant = React.ComponentProps<typeof Badge>["variant"];

interface OrganizationResourceTablesProps {
  organizationId: string;
  isActiveOrganization: boolean;
  resources: OrganizationResources;
  formatTimestamp: (timestamp: string | undefined) => string;
  getProviderSyncedLabel: (providerType: string) => string;
  getStatusBadgeVariant: (status: string) => BadgeVariant;
  onCreateVps: () => void;
  onCreateHosting: () => void;
  onCreatePlatform: () => void;
  onOpenSshKeys: (keyId?: string) => void;
  onCreateTicket: () => void;
  onOpenVps: (vpsId: string) => void;
  onOpenHosting: (...args: [string]) => void;
  onOpenPlatform: (serverId: string) => void;
  onOpenTicket: (ticketId: string) => void;
  hostingEnabled?: boolean;
  platformEnabled?: boolean;
  vpsEnabled?: boolean;
}

const denseTableLayout = {
  dense: true,
  rowBorder: true,
  headerBackground: true,
  width: "auto" as const,
} as const;

const denseTableClassNames = {
  header: "text-muted-foreground font-mono text-xs uppercase tracking-wide",
  body: "text-sm",
} as const;

function ResourceEmpty({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-12 ring-1 ring-foreground/10">
      <EmptyHeader>
        <EmptyMedia>
          <IconStack aria-hidden className="h-20 w-18 text-primary">
            {icon}
          </IconStack>
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function ResourceFrame({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
      <FrameHeader className="bg-card">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              Inventory
            </p>
            <FrameTitle>{title}</FrameTitle>
            <FrameDescription>{description}</FrameDescription>
          </div>
          {action}
        </div>
      </FrameHeader>
      <FramePanel className="p-0 shadow-none sm:p-0">{children}</FramePanel>
    </Frame>
  );
}

const ResourceGrid: React.FC<{
  data: any[];
  columns: any[];
  onRowClick?: (row: any) => void;
  pageSize?: number;
}> = ({ data, columns, onRowClick, pageSize = 10 }) => {
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  const showPagination = data.length > pageSize;

  return (
    <div className="p-3 sm:p-4">
      <DataGrid
        table={table}
        recordCount={data.length}
        onRowClick={onRowClick}
        tableLayout={denseTableLayout}
        tableClassNames={denseTableClassNames}
        emptyMessage="No items found"
      >
        <DataGridContainer border={false}>
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGridContainer>
        {showPagination && <DataGridPagination sizes={[10, 20, 50]} />}
      </DataGrid>
    </div>
  );
};

export function OrganizationResourceTables({
  isActiveOrganization,
  resources,
  formatTimestamp,
  getProviderSyncedLabel,
  getStatusBadgeVariant,
  onCreateVps,
  onCreateHosting,
  onCreatePlatform,
  onOpenSshKeys,
  onCreateTicket,
  onOpenVps,
  onOpenHosting,
  onOpenPlatform,
  onOpenTicket,
  hostingEnabled = true,
  platformEnabled = false,
  vpsEnabled = true,
}: OrganizationResourceTablesProps) {
  const helpers = useMemo(
    () => ({ formatTimestamp, getStatusBadgeVariant, getProviderSyncedLabel }),
    [formatTimestamp, getStatusBadgeVariant, getProviderSyncedLabel],
  );

  const createLabel = isActiveOrganization ? "Create" : "Switch & Create";
  const openLabel = isActiveOrganization ? "Open" : "Switch & Open";

  const vpsColumns = useMemo(
    () => createVpsColumns(helpers, onOpenVps),
    [helpers, onOpenVps],
  );
  const sshKeyColumns = useMemo(
    () => createSshKeyColumns(helpers, onOpenSshKeys),
    [helpers, onOpenSshKeys],
  );
  const ticketColumns = useMemo(
    () => createTicketColumns(helpers, onOpenTicket),
    [helpers, onOpenTicket],
  );
  const hostingColumns = useMemo(
    () => createHostingColumns(helpers, onOpenHosting),
    [helpers, onOpenHosting],
  );
  const platformColumns = useMemo(
    () => createPlatformColumns(helpers, onOpenPlatform),
    [helpers, onOpenPlatform],
  );

  return (
    <Tabs defaultValue={vpsEnabled ? "vps" : "tickets"} activationMode="manual">
      <TabsList variant="raised" size="comfortable" className="mb-4 h-auto w-full flex-wrap justify-start">
        {vpsEnabled && (
          <TabsTrigger value="vps">
            <Server className="mr-1.5 size-4" />
            VPS ({resources.vps_instances.length})
          </TabsTrigger>
        )}
        {vpsEnabled && (
          <TabsTrigger value="sshKeys">
            <Key className="mr-1.5 size-4" />
            SSH ({resources.ssh_keys.length})
          </TabsTrigger>
        )}
        <TabsTrigger value="tickets">
          <Ticket className="mr-1.5 size-4" />
          Tickets ({resources.tickets.length})
        </TabsTrigger>
        {hostingEnabled && (
          <TabsTrigger value="hosting">
            <Globe2 className="mr-1.5 size-4" />
            Hosting ({resources.hosting_subscriptions.length})
          </TabsTrigger>
        )}
        {platformEnabled && (
          <TabsTrigger value="platform">
            <Boxes className="mr-1.5 size-4" />
            App Platform ({(resources.platform_servers || []).length})
          </TabsTrigger>
        )}
      </TabsList>

      {vpsEnabled && (
        <TabsContent value="vps">
          <ResourceFrame
            title="VPS Instances"
            description={`${resources.vps_instances.length} servers in this organization`}
            action={
              resources.permissions.vps_create ? (
                <Button type="button" variant="outline" size="sm" onClick={onCreateVps}>
                  {createLabel}
                </Button>
              ) : undefined
            }
          >
            {!resources.permissions.vps_view ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Lock className="size-5 text-primary" />}
                  title="Permission required"
                  description="You do not have permission to view VPS instances"
                />
              </div>
            ) : resources.vps_instances.length === 0 ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Server className="size-5 text-primary" />}
                  title="No VPS instances"
                  description="Create a VPS to get started in this organization."
                />
              </div>
            ) : (
              <ResourceGrid
                data={resources.vps_instances}
                columns={vpsColumns}
                onRowClick={(vps) => onOpenVps(vps.id)}
              />
            )}
          </ResourceFrame>
        </TabsContent>
      )}

      {hostingEnabled && (
        <TabsContent value="hosting">
          <ResourceFrame
            title="Web Hosting"
            description={`${resources.hosting_subscriptions.length} Enhance subscriptions`}
            action={
              resources.permissions.hosting_manage ? (
                <Button type="button" variant="outline" size="sm" onClick={onCreateHosting}>
                  {createLabel}
                </Button>
              ) : undefined
            }
          >
            {!resources.permissions.hosting_view ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Lock className="size-5 text-primary" />}
                  title="Permission required"
                  description="You do not have permission to view web hosting"
                />
              </div>
            ) : resources.hosting_subscriptions.length === 0 ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Globe2 className="size-5 text-primary" />}
                  title="No hosting subscriptions"
                  description="Create a hosting subscription for this organization."
                />
              </div>
            ) : (
              <ResourceGrid
                data={resources.hosting_subscriptions}
                columns={hostingColumns}
                onRowClick={(sub) => onOpenHosting(sub.id)}
              />
            )}
          </ResourceFrame>
        </TabsContent>
      )}

      {platformEnabled && (
        <TabsContent value="platform">
          <ResourceFrame
            title="App Platform"
            description={`${(resources.platform_servers || []).length} servers`}
            action={
              resources.permissions.platform_manage ? (
                <Button type="button" variant="outline" size="sm" onClick={onCreatePlatform}>
                  {createLabel}
                </Button>
              ) : undefined
            }
          >
            {!resources.permissions.platform_view ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Lock className="size-5 text-primary" />}
                  title="Permission required"
                  description="You do not have permission to view App Platform"
                />
              </div>
            ) : (resources.platform_servers || []).length === 0 ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Boxes className="size-5 text-primary" />}
                  title="No App Platform servers"
                  description="Create an App Platform server for this organization."
                />
              </div>
            ) : (
              <ResourceGrid
                data={resources.platform_servers || []}
                columns={platformColumns}
                onRowClick={(server) => onOpenPlatform(server.id)}
              />
            )}
          </ResourceFrame>
        </TabsContent>
      )}

      {vpsEnabled && (
        <TabsContent value="sshKeys">
          <ResourceFrame
            title="SSH Keys"
            description={`${resources.ssh_keys.length} keys available`}
            action={
              resources.permissions.ssh_keys_view ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenSshKeys()}
                >
                  {openLabel}
                </Button>
              ) : undefined
            }
          >
            {!resources.permissions.ssh_keys_view ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Lock className="size-5 text-primary" />}
                  title="Permission required"
                  description="You do not have permission to view SSH keys"
                />
              </div>
            ) : resources.ssh_keys.length === 0 ? (
              <div className="p-4">
                <ResourceEmpty
                  icon={<Key className="size-5 text-primary" />}
                  title="No SSH keys"
                  description="Add organization SSH keys from the SSH Keys page."
                />
              </div>
            ) : (
              <ResourceGrid data={resources.ssh_keys} columns={sshKeyColumns} />
            )}
          </ResourceFrame>
        </TabsContent>
      )}

      <TabsContent value="tickets">
        <ResourceFrame
          title="Support Tickets"
          description={`${resources.tickets.length} tickets associated with this organization`}
          action={
            resources.permissions.tickets_create ? (
              <Button type="button" variant="outline" size="sm" onClick={onCreateTicket}>
                {createLabel}
              </Button>
            ) : undefined
          }
        >
          {!resources.permissions.tickets_view ? (
            <div className="p-4">
              <ResourceEmpty
                icon={<Lock className="size-5 text-primary" />}
                title="Permission required"
                description="You do not have permission to view tickets"
              />
            </div>
          ) : resources.tickets.length === 0 ? (
            <div className="p-4">
              <ResourceEmpty
                icon={<Ticket className="size-5 text-primary" />}
                title="No support tickets"
                description="Create a ticket when you need help from the team."
              />
            </div>
          ) : (
            <ResourceGrid
              data={resources.tickets}
              columns={ticketColumns}
              onRowClick={(ticket) => onOpenTicket(ticket.id)}
            />
          )}
        </ResourceFrame>
      </TabsContent>
    </Tabs>
  );
}
