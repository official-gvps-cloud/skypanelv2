/**
 * AdminLinodeAccountSection — "Linode Account" (upstream reseller read-through).
 *
 * Read-through admin view over Linode's account-billing/maintenance/users/
 * capacity API surface (api/routes/admin/linode.ts). Lets admins verify the
 * real upstream Linode cost against the customer-facing rate (base cost +
 * admin markup), see upcoming host maintenance affecting customer VPS
 * uptime, see which staff/API clients can touch the shared reseller Linode
 * account, and spot region/plan capacity constraints.
 *
 * Not customer wallet billing — that lives under /admin/billing.
 *
 * Self-contained: fetches its own data via TanStack Query + apiClient, no
 * props required — mount as `<AdminLinodeAccountSection />` inside a new
 * `<SectionPanel section="linode-account" activeSection={activeTab}>` in
 * Admin.tsx (see nav-entry spec reported to the coordinator).
 *
 * Entirely read-only — nothing here mutates Linode or local state, so
 * nothing calls logActivity() (per AGENTS.md, that's only for mutations).
 */

import { useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  Receipt,
  Wrench,
  Users,
  Gauge,
  Activity,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";

import { apiClient } from "@/lib/api";
import { AdminPage } from "@/components/admin/AdminPage";
import { StatsGrid } from "@/components/layouts/StatsGrid";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import Pagination from "@/components/ui/Pagination";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { formatCurrency, formatBillingDate } from "@/lib/formatters";

const MONO_HEADER =
  "text-muted-foreground font-mono text-xs uppercase tracking-wide";
const MONO_BODY = "font-mono text-sm";
const GRID_LAYOUT = {
  dense: true,
  rowBorder: true,
  headerBackground: true,
  headerSticky: true,
  width: "auto" as const,
};
const EMPTY_LINODE_ROWS: never[] = [];

/** Plain uppercase column label — none of these grids wire server-side sort. */
function col(text: string) {
  return () => (
    <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
      {text}
    </span>
  );
}

function emptyState(title: string, description: string) {
  return (
    <Empty className="bg-transparent py-10">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

// ---------------------------------------------------------------------------
// Types — mirror the shapes returned by api/routes/admin/linode.ts, which in
// turn mirror api/services/linodeService.ts's new account-billing methods.
// ---------------------------------------------------------------------------

interface LinodePage<T> {
  data: T[];
  page: number;
  pages: number;
  results: number;
}

interface LinodeInvoice {
  id: number;
  label: string;
  date: string;
  total: number;
  subtotal: number;
  tax: number;
  billing_source: "akamai" | "linode";
}

interface LinodeInvoiceTaxSummary {
  name: string;
  tax: number;
}

interface LinodeInvoiceDetail extends LinodeInvoice {
  tax_summary?: LinodeInvoiceTaxSummary[];
}

interface LinodeInvoiceItem {
  label: string;
  type: string;
  amount: number;
  quantity: number | null;
  unit_price: string | null;
  tax: number;
  total: number;
  from: string | null;
  to: string | null;
  region: string | null;
}

interface LinodePayment {
  id: number;
  date: string;
  usd: number;
}

interface LinodeMaintenanceEntity {
  id: number;
  label: string;
  type: string;
  url: string;
}

type LinodeMaintenanceStatus =
  | "pending"
  | "scheduled"
  | "started"
  | "in-progress"
  | "completed"
  | "canceled";

interface LinodeMaintenanceRow {
  entity: LinodeMaintenanceEntity;
  reason: string;
  status: LinodeMaintenanceStatus;
  type: string;
  when: string;
  start_time?: string | null;
  complete_time?: string | null;
  not_before?: string | null;
  source?: "platform" | "user";
  skypanel_instance: {
    id: string;
    label: string;
    organization_id: string;
    organization_name: string | null;
  } | null;
}

interface LinodeAccountUser {
  username: string;
  email: string;
  restricted: boolean;
  tfa_enabled: boolean;
  ssh_keys: string[];
  last_login: { login_datetime: string; status: string } | null;
}

interface LinodeOAuthClient {
  id: string;
  label: string;
  public: boolean;
  redirect_uri: string;
  status: string;
}

interface LinodeRegionAvailability {
  region: string;
  plan: string;
  available: boolean;
}

interface LinodeAccountAvailability {
  region: string;
  available: string[];
  unavailable: string[];
}

interface LinodeCapacityResponse {
  constrainedPlans: LinodeRegionAvailability[];
  accountAvailability: LinodeAccountAvailability[];
  summary: {
    totalRegionPlanCombos: number;
    constrainedCombos: number;
    regionsWithServiceGaps: number;
  };
}

// ---------------------------------------------------------------------------
// Query keys + generic paged-list hook
// ---------------------------------------------------------------------------

const keys = {
  all: ["admin", "linode-account"] as const,
  invoices: (page: number, pageSize: number) =>
    [...keys.all, "invoices", page, pageSize] as const,
  invoice: (id: number) => [...keys.all, "invoice", id] as const,
  invoiceItems: (id: number) => [...keys.all, "invoice-items", id] as const,
  payments: (page: number, pageSize: number) =>
    [...keys.all, "payments", page, pageSize] as const,
  maintenance: (page: number, pageSize: number) =>
    [...keys.all, "maintenance", page, pageSize] as const,
  users: (page: number, pageSize: number) =>
    [...keys.all, "users", page, pageSize] as const,
  userGrants: (username: string) => [...keys.all, "user-grants", username] as const,
  oauthClients: (page: number, pageSize: number) =>
    [...keys.all, "oauth-clients", page, pageSize] as const,
  capacity: () => [...keys.all, "capacity"] as const,
  monitorChannels: () => [...keys.all, "monitor-channels"] as const,
  monitorDefinitions: () => [...keys.all, "monitor-definitions"] as const,
  monitorDashboards: () => [...keys.all, "monitor-dashboards"] as const,
};

function usePagedLinode<T>(
  queryKey: readonly unknown[],
  endpoint: string,
  page: number,
  pageSize: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey,
    queryFn: () =>
      apiClient.get<LinodePage<T>>(
        `/admin/linode/${endpoint}?page=${page}&pageSize=${pageSize}`,
      ),
    placeholderData: keepPreviousData,
    enabled,
    staleTime: 30_000,
  });
}

// ---------------------------------------------------------------------------
// Shared list-card: DataGrid + server-side pagination, used by every tab.
// ---------------------------------------------------------------------------

function LinodeListCard<T extends object>({
  title,
  description,
  columns,
  rows,
  totalResults,
  page,
  pageSize,
  onPageChange,
  isLoading,
  isFetching,
  onRefresh,
  onRowClick,
  emptyTitle,
  emptyDescription,
  getRowId,
}: {
  title: string;
  description?: string;
  columns: ColumnDef<T>[];
  rows: T[];
  totalResults: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  isLoading: boolean;
  isFetching: boolean;
  onRefresh: () => void;
  onRowClick?: (row: T) => void;
  emptyTitle: string;
  emptyDescription: string;
  getRowId?: (row: T) => string;
}) {
  const tableData = useMemo(
    () => (rows.length > 0 ? rows : (EMPTY_LINODE_ROWS as T[])),
    [rows],
  );
  const table = useReactTable({
    data: tableData,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId,
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="text-sm font-semibold">{title}</CardTitle>
          {description && (
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={isFetching}>
          <RefreshCw className={isFetching ? "size-4 animate-spin" : "size-4"} />
          Refresh
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <DataGrid
          table={table}
          recordCount={totalResults}
          isLoading={isLoading}
          onRowClick={onRowClick}
          emptyMessage={emptyState(emptyTitle, emptyDescription)}
          tableLayout={GRID_LAYOUT}
          tableClassNames={{ header: MONO_HEADER, body: MONO_BODY }}
        >
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGrid>
        {totalResults > 0 && (
          <Pagination
            currentPage={page}
            totalItems={totalResults}
            itemsPerPage={pageSize}
            onPageChange={onPageChange}
            onItemsPerPageChange={() => onPageChange(1)}
          />
        )}
      </CardContent>
    </Card>
  );
}

function statusBadgeVariant(status: LinodeMaintenanceStatus) {
  switch (status) {
    case "completed":
      return "success" as const;
    case "canceled":
      return "secondary" as const;
    case "started":
    case "in-progress":
      return "info" as const;
    default:
      return "warning" as const;
  }
}

// ---------------------------------------------------------------------------
// Billing tab — invoices (+ detail dialog), payments
// ---------------------------------------------------------------------------

function BillingTab({ active }: { active: boolean }) {
  const [invoicePage, setInvoicePage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null);
  const pageSize = 25;

  const invoices = usePagedLinode<LinodeInvoice>(
    keys.invoices(invoicePage, pageSize),
    "account/invoices",
    invoicePage,
    pageSize,
    active,
  );

  const payments = usePagedLinode<LinodePayment>(
    keys.payments(paymentPage, pageSize),
    "account/payments",
    paymentPage,
    pageSize,
    active,
  );

  const invoiceDetail = useQuery({
    queryKey: selectedInvoiceId ? keys.invoice(selectedInvoiceId) : keys.invoice(-1),
    queryFn: () =>
      apiClient.get<LinodeInvoiceDetail>(`/admin/linode/account/invoices/${selectedInvoiceId}`),
    enabled: selectedInvoiceId !== null,
  });

  const invoiceItems = useQuery({
    queryKey: selectedInvoiceId ? keys.invoiceItems(selectedInvoiceId) : keys.invoiceItems(-1),
    queryFn: () =>
      apiClient.get<LinodePage<LinodeInvoiceItem>>(
        `/admin/linode/account/invoices/${selectedInvoiceId}/items?pageSize=100`,
      ),
    enabled: selectedInvoiceId !== null,
  });

  const invoiceColumns: ColumnDef<LinodeInvoice>[] = [
    { accessorKey: "id", id: "id", header: col("Invoice #"), cell: ({ row }) => <span>#{row.original.id}</span> },
    { accessorKey: "label", id: "label", header: col("Label") },
    {
      accessorKey: "date",
      id: "date",
      header: col("Date"),
      cell: ({ row }) => <span className="text-muted-foreground">{formatBillingDate(row.original.date)}</span>,
    },
    {
      accessorKey: "subtotal",
      id: "subtotal",
      header: col("Subtotal"),
      cell: ({ row }) => <span className="tabular-nums">{formatCurrency(row.original.subtotal)}</span>,
    },
    {
      accessorKey: "tax",
      id: "tax",
      header: col("Tax"),
      cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{formatCurrency(row.original.tax)}</span>,
    },
    {
      accessorKey: "total",
      id: "total",
      header: col("Total"),
      cell: ({ row }) => <span className="tabular-nums font-medium text-foreground">{formatCurrency(row.original.total)}</span>,
    },
    {
      accessorKey: "billing_source",
      id: "billing_source",
      header: col("Source"),
      cell: ({ row }) => <Badge variant="outline">{row.original.billing_source}</Badge>,
    },
  ];

  const paymentColumns: ColumnDef<LinodePayment>[] = [
    { accessorKey: "id", id: "id", header: col("Payment #"), cell: ({ row }) => <span>#{row.original.id}</span> },
    {
      accessorKey: "date",
      id: "date",
      header: col("Date"),
      cell: ({ row }) => <span className="text-muted-foreground">{formatBillingDate(row.original.date)}</span>,
    },
    {
      accessorKey: "usd",
      id: "usd",
      header: col("Amount"),
      cell: ({ row }) => <span className="tabular-nums font-medium text-foreground">{formatCurrency(row.original.usd)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <LinodeListCard
        title="Invoices"
        description="Real upstream Linode invoices — compare against customer-facing rates to verify margin."
        columns={invoiceColumns}
        rows={invoices.data?.data ?? []}
        totalResults={invoices.data?.results ?? 0}
        page={invoicePage}
        pageSize={pageSize}
        onPageChange={setInvoicePage}
        isLoading={invoices.isLoading}
        isFetching={invoices.isFetching}
        onRefresh={() => invoices.refetch()}
        onRowClick={(row) => setSelectedInvoiceId(row.id)}
        emptyTitle="No invoices"
        emptyDescription="Linode account invoices will appear here once billing activity exists."
        getRowId={(r) => String(r.id)}
      />

      <LinodeListCard
        title="Payments"
        description="Payments made against the reseller Linode account."
        columns={paymentColumns}
        rows={payments.data?.data ?? []}
        totalResults={payments.data?.results ?? 0}
        page={paymentPage}
        pageSize={pageSize}
        onPageChange={setPaymentPage}
        isLoading={payments.isLoading}
        isFetching={payments.isFetching}
        onRefresh={() => payments.refetch()}
        emptyTitle="No payments"
        emptyDescription="Payments made toward the Linode account will appear here."
        getRowId={(r) => String(r.id)}
      />

      <Dialog open={selectedInvoiceId !== null} onOpenChange={(open) => !open && setSelectedInvoiceId(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Invoice #{selectedInvoiceId}</DialogTitle>
            <DialogDescription>
              {invoiceDetail.data?.label} — {formatBillingDate(invoiceDetail.data?.date)}
            </DialogDescription>
          </DialogHeader>

          {invoiceDetail.isLoading || invoiceItems.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-sm">
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Subtotal</p>
                  <p className="tabular-nums">{formatCurrency(invoiceDetail.data?.subtotal)}</p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Tax</p>
                  <p className="tabular-nums">{formatCurrency(invoiceDetail.data?.tax)}</p>
                </div>
                <div>
                  <p className="text-xs uppercase text-muted-foreground">Total</p>
                  <p className="tabular-nums font-medium">{formatCurrency(invoiceDetail.data?.total)}</p>
                </div>
              </div>

              <div className="max-h-80 overflow-auto rounded-md border border-border">
                <table className="w-full min-w-[600px] text-xs">
                  <thead className="sticky top-0 bg-muted">
                    <tr className="text-left text-muted-foreground">
                      <th className="p-2 font-medium">Label</th>
                      <th className="p-2 font-medium">From</th>
                      <th className="p-2 font-medium">To</th>
                      <th className="p-2 font-medium">Qty</th>
                      <th className="p-2 text-right font-medium">Unit Price</th>
                      <th className="p-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(invoiceItems.data?.data ?? []).map((item, i) => (
                      <tr key={i} className="border-t border-border">
                        <td className="p-2">
                          {item.label}
                          {item.region && <span className="ml-1 text-muted-foreground">({item.region})</span>}
                        </td>
                        <td className="p-2 whitespace-nowrap text-muted-foreground">{formatBillingDate(item.from)}</td>
                        <td className="p-2 whitespace-nowrap text-muted-foreground">{formatBillingDate(item.to)}</td>
                        <td className="p-2 tabular-nums">{item.quantity ?? "—"}</td>
                        <td className="p-2 text-right tabular-nums">{item.unit_price ?? "—"}</td>
                        <td className="p-2 text-right tabular-nums font-medium">{formatCurrency(item.total)}</td>
                      </tr>
                    ))}
                    {(invoiceItems.data?.data ?? []).length === 0 && (
                      <tr>
                        <td colSpan={6} className="p-4 text-center text-muted-foreground">
                          No line items
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Maintenance tab — upcoming host migrations/maintenance
// ---------------------------------------------------------------------------

function MaintenanceTab({ active }: { active: boolean }) {
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const maintenance = usePagedLinode<LinodeMaintenanceRow>(
    keys.maintenance(page, pageSize),
    "account/maintenance",
    page,
    pageSize,
    active,
  );

  const columns: ColumnDef<LinodeMaintenanceRow>[] = [
    {
      accessorKey: "status",
      id: "status",
      header: col("Status"),
      cell: ({ row }) => (
        <Badge variant={statusBadgeVariant(row.original.status)}>{row.original.status}</Badge>
      ),
    },
    { accessorKey: "type", id: "type", header: col("Type") },
    {
      accessorKey: "when",
      id: "when",
      header: col("Scheduled For"),
      cell: ({ row }) => <span className="text-muted-foreground">{formatBillingDate(row.original.when)}</span>,
    },
    {
      id: "entity",
      header: col("Affected Instance"),
      cell: ({ row }) => {
        const inst = row.original.skypanel_instance;
        const entity = row.original.entity;
        if (inst) {
          return (
            <span>
              {inst.label}
              <span className="ml-1 text-muted-foreground">
                ({inst.organization_name ?? "unassigned"}) · provider #{entity?.id}
              </span>
            </span>
          );
        }
        return (
          <span className="text-muted-foreground">
            {entity?.label ?? "—"} ({entity?.type ?? "unknown"} #{entity?.id ?? "?"})
          </span>
        );
      },
    },
    {
      accessorKey: "reason",
      id: "reason",
      header: col("Reason"),
      cell: ({ row }) => <span className="text-muted-foreground">{row.original.reason || "—"}</span>,
      meta: { autoSize: true },
    },
  ];

  return (
    <LinodeListCard
      title="Upcoming Maintenance"
      description="Scheduled and in-progress host maintenance/migrations from Linode, cross-referenced against known customer instances."
      columns={columns}
      rows={maintenance.data?.data ?? []}
      totalResults={maintenance.data?.results ?? 0}
      page={page}
      pageSize={pageSize}
      onPageChange={setPage}
      isLoading={maintenance.isLoading}
      isFetching={maintenance.isFetching}
      onRefresh={() => maintenance.refetch()}
      emptyTitle="No maintenance scheduled"
      emptyDescription="Linode has no pending or active maintenance on this account's instances."
      getRowId={(r) => `${r.entity?.type}-${r.entity?.id}-${r.when}`}
    />
  );
}

// ---------------------------------------------------------------------------
// Users & Access tab — account users (+ grants) and OAuth clients
// ---------------------------------------------------------------------------

function UsersAccessTab({ active }: { active: boolean }) {
  const [userPage, setUserPage] = useState(1);
  const [clientPage, setClientPage] = useState(1);
  const [grantsUsername, setGrantsUsername] = useState<string | null>(null);
  const pageSize = 25;

  const users = usePagedLinode<LinodeAccountUser>(
    keys.users(userPage, pageSize),
    "account/users",
    userPage,
    pageSize,
    active,
  );

  const oauthClients = usePagedLinode<LinodeOAuthClient>(
    keys.oauthClients(clientPage, pageSize),
    "account/oauth-clients",
    clientPage,
    pageSize,
    active,
  );

  const grants = useQuery({
    queryKey: grantsUsername ? keys.userGrants(grantsUsername) : keys.userGrants("__none__"),
    queryFn: () => apiClient.get<Record<string, unknown>>(`/admin/linode/account/users/${grantsUsername}/grants`),
    enabled: grantsUsername !== null,
  });

  const userColumns: ColumnDef<LinodeAccountUser>[] = [
    { accessorKey: "username", id: "username", header: col("Username") },
    { accessorKey: "email", id: "email", header: col("Email") },
    {
      accessorKey: "restricted",
      id: "restricted",
      header: col("Access"),
      cell: ({ row }) =>
        row.original.restricted ? (
          <Badge variant="warning">Restricted</Badge>
        ) : (
          <Badge variant="destructive">Full account access</Badge>
        ),
    },
    {
      accessorKey: "tfa_enabled",
      id: "tfa_enabled",
      header: col("2FA"),
      cell: ({ row }) => (
        <Badge variant={row.original.tfa_enabled ? "success" : "destructive"}>
          {row.original.tfa_enabled ? "Enabled" : "Disabled"}
        </Badge>
      ),
    },
    {
      accessorKey: "last_login",
      id: "last_login",
      header: col("Last Login"),
      cell: ({ row }) =>
        row.original.last_login ? (
          <span className="text-muted-foreground">
            {formatBillingDate(row.original.last_login.login_datetime)} ({row.original.last_login.status})
          </span>
        ) : (
          <span className="text-muted-foreground">Never</span>
        ),
    },
    {
      id: "grants",
      header: col("Grants"),
      cell: ({ row }) =>
        row.original.restricted ? (
          <Button
            variant="outline"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              setGrantsUsername(row.original.username);
            }}
          >
            <ShieldAlert className="size-3.5" />
            View grants
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Unrestricted</span>
        ),
    },
  ];

  const clientColumns: ColumnDef<LinodeOAuthClient>[] = [
    { accessorKey: "label", id: "label", header: col("Label") },
    { accessorKey: "id", id: "id", header: col("Client ID") },
    {
      accessorKey: "public",
      id: "public",
      header: col("Type"),
      cell: ({ row }) => <Badge variant="outline">{row.original.public ? "Public" : "Confidential"}</Badge>,
    },
    { accessorKey: "redirect_uri", id: "redirect_uri", header: col("Redirect URI") },
    {
      accessorKey: "status",
      id: "status",
      header: col("Status"),
      cell: ({ row }) => (
        <Badge variant={row.original.status === "active" ? "success" : "secondary"}>{row.original.status}</Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <LinodeListCard
        title="Account Users"
        description="Staff logins on the shared reseller Linode account — who can touch it, and how much access they have."
        columns={userColumns}
        rows={users.data?.data ?? []}
        totalResults={users.data?.results ?? 0}
        page={userPage}
        pageSize={pageSize}
        onPageChange={setUserPage}
        isLoading={users.isLoading}
        isFetching={users.isFetching}
        onRefresh={() => users.refetch()}
        emptyTitle="No account users"
        emptyDescription="Linode account users will appear here."
        getRowId={(r) => r.username}
      />

      <LinodeListCard
        title="OAuth Clients"
        description="Third-party/API OAuth clients registered against this Linode account."
        columns={clientColumns}
        rows={oauthClients.data?.data ?? []}
        totalResults={oauthClients.data?.results ?? 0}
        page={clientPage}
        pageSize={pageSize}
        onPageChange={setClientPage}
        isLoading={oauthClients.isLoading}
        isFetching={oauthClients.isFetching}
        onRefresh={() => oauthClients.refetch()}
        emptyTitle="No OAuth clients"
        emptyDescription="OAuth clients registered against this account will appear here."
        getRowId={(r) => r.id}
      />

      <Dialog open={grantsUsername !== null} onOpenChange={(open) => !open && setGrantsUsername(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Grants — {grantsUsername}</DialogTitle>
            <DialogDescription>
              Raw grants payload from Linode. Read-only — write access to grants is out of scope for v1.
            </DialogDescription>
          </DialogHeader>
          {grants.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (
            <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs">
              {JSON.stringify(grants.data ?? {}, null, 2)}
            </pre>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Capacity tab — region/plan-type availability constraints
// ---------------------------------------------------------------------------

function CapacityTab({ active }: { active: boolean }) {
  const capacity = useQuery({
    queryKey: keys.capacity(),
    queryFn: () => apiClient.get<LinodeCapacityResponse>("/admin/linode/capacity"),
    enabled: active,
    staleTime: 60_000,
  });

  const data = capacity.data;
  const gapRegions = (data?.accountAvailability ?? []).filter((a) => a.unavailable.length > 0);

  return (
    <div className="space-y-6">
      <StatsGrid
        stats={[
          {
            label: "Region × Plan Combos",
            value: data?.summary.totalRegionPlanCombos ?? 0,
            description: "Tracked by Linode's capacity API",
            icon: <Gauge className="h-6 w-6" />,
          },
          {
            label: "Constrained Combos",
            value: data?.summary.constrainedCombos ?? 0,
            description: "Currently unavailable to deploy",
            icon: <ShieldAlert className="h-6 w-6" />,
          },
          {
            label: "Regions With Service Gaps",
            value: data?.summary.regionsWithServiceGaps ?? 0,
            description: "Account-level service restrictions",
            icon: <Activity className="h-6 w-6" />,
          },
        ]}
        columns={3}
      />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <CardTitle className="text-sm font-semibold">Constrained Region / Plan Combinations</CardTitle>
          <Button variant="outline" size="sm" onClick={() => capacity.refetch()} disabled={capacity.isFetching}>
            <RefreshCw className={capacity.isFetching ? "size-4 animate-spin" : "size-4"} />
            Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {capacity.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : (data?.constrainedPlans ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No region/plan-type availability constraints reported.</p>
          ) : (
            <div className="max-h-80 overflow-auto rounded-md border border-border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted">
                  <tr className="text-left text-muted-foreground">
                    <th className="p-2 font-medium">Region</th>
                    <th className="p-2 font-medium">Plan</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.constrainedPlans ?? []).map((row, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="p-2">{row.region}</td>
                      <td className="p-2 font-mono">{row.plan}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">Account Service Gaps by Region</CardTitle>
        </CardHeader>
        <CardContent>
          {capacity.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : gapRegions.length === 0 ? (
            <p className="text-sm text-muted-foreground">No account-level service restrictions reported.</p>
          ) : (
            <div className="space-y-3">
              {gapRegions.map((region) => (
                <div key={region.region} className="rounded-lg border border-border p-3">
                  <p className="text-sm font-medium">{region.region}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {region.unavailable.map((svc) => (
                      <Badge key={svc} variant="destructive-light">
                        {svc}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Monitoring tab — stretch item, minimal read-only lists
// ---------------------------------------------------------------------------

function MonitoringTab({ active }: { active: boolean }) {
  const channels = useQuery({
    queryKey: keys.monitorChannels(),
    queryFn: () => apiClient.get<{ data: Record<string, any>[] }>("/admin/linode/monitor/alert-channels"),
    enabled: active,
    staleTime: 60_000,
  });
  const definitions = useQuery({
    queryKey: keys.monitorDefinitions(),
    queryFn: () => apiClient.get<{ data: Record<string, any>[] }>("/admin/linode/monitor/alert-definitions"),
    enabled: active,
    staleTime: 60_000,
  });
  const dashboards = useQuery({
    queryKey: keys.monitorDashboards(),
    queryFn: () => apiClient.get<{ data: Record<string, any>[] }>("/admin/linode/monitor/dashboards"),
    enabled: active,
    staleTime: 60_000,
  });

  const renderList = (
    title: string,
    q: typeof channels,
    render: (item: Record<string, any>) => React.ReactNode,
  ) => (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {q.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (q.data?.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">None configured.</p>
        ) : (
          <ul className="space-y-2">
            {(q.data?.data ?? []).map((item, i) => (
              <li key={item.id ?? i} className="rounded-md border border-border p-2 text-sm">
                {render(item)}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        Stretch item — Cloud Pulse monitoring/alerting configured on the reseller Linode account. Read-only.
      </p>
      {renderList("Alert Channels", channels, (item) => (
        <span>
          {item.label ?? item.id} <span className="text-muted-foreground">({item.type ?? item.channel_type ?? "channel"})</span>
        </span>
      ))}
      {renderList("Alert Definitions", definitions, (item) => (
        <span>
          {item.label ?? item.id} <span className="text-muted-foreground">({item.status ?? "unknown"})</span>
        </span>
      ))}
      {renderList("Dashboards", dashboards, (item) => <span>{item.label ?? item.id}</span>)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main section
// ---------------------------------------------------------------------------

export function AdminLinodeAccountSection() {
  const [tab, setTab] = useState("billing");

  return (
    <AdminPage description="Upstream reseller Linode account: invoices, payments, upcoming maintenance, staff/API access, and capacity signals. Customer wallets live under Billing.">
      <Tabs value={tab} onValueChange={setTab} className="space-y-6">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(5)}>
          <TabsTrigger value="billing">
            <Receipt className="mr-1.5 size-4" />
            Billing
          </TabsTrigger>
          <TabsTrigger value="maintenance">
            <Wrench className="mr-1.5 size-4" />
            Maintenance
          </TabsTrigger>
          <TabsTrigger value="users">
            <Users className="mr-1.5 size-4" />
            Users &amp; Access
          </TabsTrigger>
          <TabsTrigger value="capacity">
            <Gauge className="mr-1.5 size-4" />
            Capacity
          </TabsTrigger>
          <TabsTrigger value="monitoring">
            <Activity className="mr-1.5 size-4" />
            Monitoring
          </TabsTrigger>
        </TabsList>

        <TabsContent value="billing">
          <BillingTab active={tab === "billing"} />
        </TabsContent>
        <TabsContent value="maintenance">
          <MaintenanceTab active={tab === "maintenance"} />
        </TabsContent>
        <TabsContent value="users">
          <UsersAccessTab active={tab === "users"} />
        </TabsContent>
        <TabsContent value="capacity">
          <CapacityTab active={tab === "capacity"} />
        </TabsContent>
        <TabsContent value="monitoring">
          <MonitoringTab active={tab === "monitoring"} />
        </TabsContent>
      </Tabs>
    </AdminPage>
  );
}

export default AdminLinodeAccountSection;
