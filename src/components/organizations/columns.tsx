/**
 * Shared TanStack Table column definitions for organization resource data-grids.
 *
 * Each export is a factory function that returns a ColumnDef[] array.  Factory
 * functions are used (rather than static arrays) because the cell renderers
 * need runtime callbacks (navigation, badge helpers, etc.).
 */

import React from "react";
import {
  ArrowUpRight,
  Boxes,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe2,
  Key,
  Server,
  Ticket,
  Users,
} from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import type {
  OrganizationHostingSubscription,
  OrganizationPlatformServer,
  OrganizationSSHKey,
  OrganizationTicket,
  OrganizationVPS,
  OrganizationWithStats,
  OrganizationEgressServerCharge,
  EgressBillingHistoryRecord,
  OrganizationEgressCreditPurchase,
} from "@/types/organizations";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type BadgeVariant = React.ComponentProps<typeof Badge>["variant"];

export interface ColumnHelpers {
  formatTimestamp: (timestamp: string | undefined) => string;
  getStatusBadgeVariant: (status: string) => BadgeVariant;
  getProviderSyncedLabel: (providerType: string) => string;
}

// ---------------------------------------------------------------------------
// Organizations list
// ---------------------------------------------------------------------------

export function createOrganizationColumns(opts: {
  onRowClick: (org: OrganizationWithStats) => void;
  vpsEnabled: boolean;
  platformEnabled?: boolean;
}): ColumnDef<OrganizationWithStats>[] {
  return [
    {
      accessorKey: "name",
      header: "Organization",
      cell: ({ row }) => {
        const org = row.original;
        return (
          <div className="flex items-center gap-2">
            <span className="font-semibold">{org.name}</span>
            <Badge variant={getRoleBadgeVariant(org.member_role)}>
              {org.member_role}
            </Badge>
          </div>
        );
      },
    },
    ...(opts.vpsEnabled
      ? [
          {
            id: "vps_count",
            header: "VPS",
            cell: ({ row }) => (
              <span className="flex items-center gap-1 text-muted-foreground">
                <Server className="h-3 w-3" />
                {row.original.stats.vps_count}
              </span>
            ),
          } as ColumnDef<OrganizationWithStats>,
        ]
      : []),
    ...(opts.platformEnabled
      ? [
          {
            id: "platform_count",
            header: "App Platform",
            cell: ({ row }) => (
              <span className="flex items-center gap-1 text-muted-foreground">
                <Boxes className="h-3 w-3" />
                {row.original.stats.platform_count || 0}
              </span>
            ),
          } as ColumnDef<OrganizationWithStats>,
        ]
      : []),
    {
      id: "ticket_count",
      header: "Open tickets",
      cell: ({ row }) => (
        <span className="flex items-center gap-1 text-muted-foreground">
          <Ticket className="h-3 w-3" />
          {row.original.stats.ticket_count}
        </span>
      ),
    },
    {
      id: "member_count",
      header: "Members",
      cell: ({ row }) => (
        <span className="flex items-center gap-1 text-muted-foreground">
          <Users className="h-3 w-3" />
          {row.original.stats.member_count}
        </span>
      ),
    },
    {
      id: "joined",
      header: "Joined",
      cell: ({ row }) => {
        const ts = row.original.joined_at || row.original.created_at;
        return (
          <span className="flex items-center gap-1 text-muted-foreground">
            <Clock className="h-3 w-3" />
            {formatDate(ts)}
          </span>
        );
      },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Open</span>,
      cell: () => (
        <div className="flex justify-end">
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        </div>
      ),
      meta: { cellClassName: "text-right" },
    },
  ];
}

function getRoleBadgeVariant(role: string): BadgeVariant {
  switch (role.toLowerCase()) {
    case "owner":
      return "default";
    case "admin":
      return "secondary";
    default:
      return "outline";
  }
}

function formatDate(ts: string | undefined): string {
  if (!ts) return "—";
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return ts;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

// ---------------------------------------------------------------------------
// VPS instances
// ---------------------------------------------------------------------------

export function createVpsColumns(
  helpers: ColumnHelpers,
  onOpen: (vpsId: string) => void,
): ColumnDef<OrganizationVPS>[] {
  return [
    {
      accessorKey: "label",
      header: "Name",
      cell: ({ row }) => (
        <span className="font-medium">{row.original.label}</span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={helpers.getStatusBadgeVariant(row.original.status)}>
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "plan",
      header: "Plan",
      cell: ({ row }) =>
        row.original.plan_name || row.original.configuration.type,
    },
    {
      id: "region",
      header: "Region",
      cell: ({ row }) => row.original.configuration.region,
    },
    {
      accessorKey: "ip_address",
      header: "IP Address",
      cell: ({ row }) => row.original.ip_address || "—",
    },
    {
      accessorKey: "created_at",
      header: "Created",
      cell: ({ row }) => helpers.formatTimestamp(row.original.created_at),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Open</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <RowActionButton
            label={`Open VPS instance ${row.original.label}`}
            onClick={() => onOpen(row.original.id)}
          />
        </div>
      ),
      meta: { cellClassName: "text-right" },
    },
  ];
}

// ---------------------------------------------------------------------------
// Support tickets
// ---------------------------------------------------------------------------

export function createTicketColumns(
  helpers: ColumnHelpers,
  onOpen: (ticketId: string) => void,
): ColumnDef<OrganizationTicket>[] {
  return [
    {
      accessorKey: "subject",
      header: "Subject",
      cell: ({ row }) => (
        <span className="font-medium">{row.original.subject}</span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={helpers.getStatusBadgeVariant(row.original.status)}>
          {row.original.status}
        </Badge>
      ),
    },
    {
      accessorKey: "priority",
      header: "Priority",
      cell: ({ row }) => (
        <Badge variant="outline" className="capitalize">
          {row.original.priority}
        </Badge>
      ),
    },
    {
      accessorKey: "updated_at",
      header: "Updated",
      cell: ({ row }) => helpers.formatTimestamp(row.original.updated_at),
    },
    {
      accessorKey: "created_at",
      header: "Created",
      cell: ({ row }) => helpers.formatTimestamp(row.original.created_at),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Open</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <RowActionButton
            label={`Open support ticket ${row.original.subject}`}
            onClick={() => onOpen(row.original.id)}
          />
        </div>
      ),
      meta: { cellClassName: "text-right" },
    },
  ];
}

// ---------------------------------------------------------------------------
// SSH keys
// ---------------------------------------------------------------------------

export function createSshKeyColumns(
  helpers: ColumnHelpers,
  onOpen: (keyId?: string) => void,
): ColumnDef<OrganizationSSHKey>[] {
  return [
    {
      accessorKey: "name",
      header: "Name",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Key className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{row.original.name}</span>
        </div>
      ),
    },
    {
      accessorKey: "fingerprint",
      header: "Fingerprint",
      size: 450,
      cell: ({ row }) => (
        <span className="font-mono text-sm text-muted-foreground">
          {row.original.fingerprint}
        </span>
      ),
    },
    {
      id: "sync",
      header: "Sync Status",
      cell: ({ row }) => (
        <Badge variant={row.original.linode_key_id ? "secondary" : "outline"}>
          {row.original.linode_key_id
            ? helpers.getProviderSyncedLabel("linode")
            : "Pending sync"}
        </Badge>
      ),
    },
    {
      accessorKey: "created_at",
      header: "Added",
      cell: ({ row }) => (
        <span className="text-muted-foreground">
          {new Date(row.original.created_at).toLocaleDateString()}
        </span>
      ),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Open</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(row.original.id);
            }}
            title={`Open SSH key ${row.original.name}`}
          >
            <ExternalLink className="h-4 w-4" />
          </Button>
        </div>
      ),
      meta: { cellClassName: "text-right" },
    },
  ];
}

// ---------------------------------------------------------------------------
// Hosting subscriptions
// ---------------------------------------------------------------------------

export function createHostingColumns(
  helpers: ColumnHelpers,
  onOpen: (subscriptionId: string) => void,
): ColumnDef<OrganizationHostingSubscription>[] {
  return [
    {
      id: "domain",
      header: "Domain",
      accessorFn: (row) => row.domain || "Pending domain",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">
            {row.original.domain || "Pending domain"}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={helpers.getStatusBadgeVariant(row.original.status)}>
          {row.original.status}
        </Badge>
      ),
    },
    {
      accessorKey: "plan_name",
      header: "Plan",
      cell: ({ row }) => row.original.plan_name || "Hosting plan",
    },
    {
      id: "price_monthly",
      header: "Monthly",
      cell: ({ row }) =>
        row.original.price_monthly === null ||
        row.original.price_monthly === undefined
          ? "—"
          : `$${Number(row.original.price_monthly).toFixed(2)}`,
    },
    {
      accessorKey: "next_billing_at",
      header: "Next Billing",
      cell: ({ row }) =>
        helpers.formatTimestamp(row.original.next_billing_at || undefined),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Open</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <RowActionButton
            label={`Open hosting subscription ${row.original.domain || row.original.id}`}
            onClick={() => onOpen(row.original.id)}
          />
        </div>
      ),
      meta: { cellClassName: "text-right" },
    },
  ];
}

export function createPlatformColumns(
  helpers: ColumnHelpers,
  onOpen: (serverId: string) => void,
): ColumnDef<OrganizationPlatformServer>[] {
  return [
    {
      accessorKey: "label",
      header: "Name",
      cell: ({ row }) => <span className="font-medium">{row.original.label}</span>,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={helpers.getStatusBadgeVariant(row.original.status)}>
          {row.original.status}
        </Badge>
      ),
    },
    {
      accessorKey: "plan_name",
      header: "Plan",
      cell: ({ row }) => row.original.plan_name || "App Platform",
    },
    {
      accessorKey: "region",
      header: "Region",
      cell: ({ row }) => row.original.region || "—",
    },
    {
      id: "hostname",
      header: "Hostname",
      cell: ({ row }) => row.original.rdns_hostname || row.original.ipv4 || "—",
    },
    {
      accessorKey: "created_at",
      header: "Created",
      cell: ({ row }) => helpers.formatTimestamp(row.original.created_at),
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Open</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <RowActionButton
            label={`Open App Platform server ${row.original.label}`}
            onClick={() => onOpen(row.original.id)}
          />
        </div>
      ),
      meta: { cellClassName: "text-right" },
    },
  ];
}

// ---------------------------------------------------------------------------
// Egress server charges
// ---------------------------------------------------------------------------

export function createEgressServerColumns(
  getStatusBadgeVariant: (status: string) => BadgeVariant,
): ColumnDef<OrganizationEgressServerCharge>[] {
  return [
    {
      accessorKey: "label",
      header: "Server",
      cell: ({ row }) => <span className="font-medium">{row.original.label}</span>,
    },
    {
      accessorKey: "measuredUsageGb",
      header: "Usage (GB)",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          {row.original.measuredUsageGb.toFixed(4)}
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "allocatedBillableGb",
      header: "Billable (GB)",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          {row.original.allocatedBillableGb.toFixed(4)}
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "unitPricePerGb",
      header: "Rate",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          ${row.original.unitPricePerGb.toFixed(6)}/GB
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          ${row.original.amount.toFixed(6)}
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={getStatusBadgeVariant(row.original.status)}>
          {row.original.status}
        </Badge>
      ),
    },
  ];
}

// ---------------------------------------------------------------------------
// Egress billing cycles
// ---------------------------------------------------------------------------

export function createEgressCycleColumns(
  getStatusBadgeVariant: (status: string) => BadgeVariant,
): ColumnDef<EgressBillingHistoryRecord>[] {
  return [
    {
      accessorKey: "billingMonth",
      header: "Month",
      cell: ({ row }) => (
        <span className="font-mono">{row.original.billingMonth.slice(0, 7)}</span>
      ),
    },
    {
      id: "pool",
      header: "Pool",
      cell: ({ row }) =>
        row.original.poolScope === "global"
          ? "Global"
          : row.original.regionId || "Region",
    },
    {
      accessorKey: "totalMeasuredUsageGb",
      header: "Usage (GB)",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          {row.original.totalMeasuredUsageGb.toFixed(4)}
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "allocatedBillableGb",
      header: "Billable (GB)",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          {row.original.allocatedBillableGb.toFixed(4)}
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "totalAmount",
      header: "Amount",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          ${row.original.totalAmount.toFixed(6)}
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant={getStatusBadgeVariant(row.original.status)}>
          {row.original.status}
        </Badge>
      ),
    },
  ];
}

// ---------------------------------------------------------------------------
// Egress credit purchases
// ---------------------------------------------------------------------------

export function createCreditPurchaseColumns(): ColumnDef<OrganizationEgressCreditPurchase>[] {
  return [
    {
      accessorKey: "createdAt",
      header: "Date",
      cell: ({ row }) => (
        <span>{new Date(row.original.createdAt).toLocaleDateString()}</span>
      ),
    },
    {
      accessorKey: "packId",
      header: "Pack",
      cell: ({ row }) => row.original.packId,
    },
    {
      accessorKey: "creditsGb",
      header: "Credits",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          {row.original.creditsGb.toFixed(2)} GB
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
    {
      accessorKey: "amountPaid",
      header: "Amount",
      cell: ({ row }) => (
        <span className="font-mono text-right">
          ${row.original.amountPaid.toFixed(6)}
        </span>
      ),
      meta: { cellClassName: "text-right" },
    },
  ];
}

// ---------------------------------------------------------------------------
// Shared small components
// ---------------------------------------------------------------------------

const RowActionButton: React.FC<{ label: string; onClick: () => void }> = ({
  label,
  onClick,
}) => (
  <Button
    type="button"
    variant="ghost"
    size="sm"
    className="h-8 w-8 p-0"
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
  >
    <span className="sr-only">{label}</span>
    <ArrowUpRight className="h-4 w-4" />
  </Button>
);
