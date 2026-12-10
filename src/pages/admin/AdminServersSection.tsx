import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ColumnDef, RowSelectionState } from "@tanstack/react-table";
import {
  Eye,
  MoreHorizontal,
  Play,
  PowerOff,
  RefreshCw,
  RotateCcw,
  ServerCog,
  Terminal,
} from "lucide-react";
const LazySSHTerminal = lazy(() =>
  import("@/components/VPS/SSHTerminal").then((m) => ({ default: m.SSHTerminal })),
);
import { AdminPage } from "@/components/admin/AdminPage";
import {
  DataTable,
  DataTableColumnHeader,
  createSelectColumn,
  type FilterSidebarValues,
} from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { formatRelativeTime } from "@/lib/utils";

type ServerAction = "boot" | "reboot" | "shutdown";
type BulkServerAction = "bulk-reboot" | "bulk-shutdown" | "bulk-delete";

interface BulkActionOutcome {
  id: string;
  label: string;
}

interface BulkActionFailure extends BulkActionOutcome {
  reason: string;
}

interface ServerActionLoading {
  serverId: string;
  action: ServerAction;
}

interface AdminServerInstance {
  id: string;
  plan_id: string;
  provider_instance_id: string;
  label: string;
  status: string;
  ip_address: string | null;
  configuration: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  owner_id?: string | null;
  owner_name?: string | null;
  owner_email?: string | null;
  plan_record_id?: string | null;
  plan_name?: string | null;
  plan_provider_plan_id?: string | null;
  plan_specifications?: Record<string, unknown> | null;
  provider_name?: string | null;
  region_label?: string | null;
  platform_server_id?: string | null;
}

const EMPTY_SERVERS: AdminServerInstance[] = [];

const formatDateTime = (value: string | null | undefined) => {
  if (!value) {
    return "—";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleString();
};

const formatStatusLabel = (status: string | null | undefined) => {
  if (!status) {
    return "Unknown";
  }
  return status
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const statusBadgeClass = (status: string | null | undefined) => {
  if (!status) {
    return "border-muted-foreground/20 bg-muted text-muted-foreground";
  }
  const normalized = status.toLowerCase();
  if (
    normalized === "running" ||
    normalized === "active" ||
    normalized === "provisioned"
  ) {
    return "border-emerald-500/20 bg-emerald-500/10 text-emerald-500";
  }
  if (
    normalized === "provisioning" ||
    normalized === "pending" ||
    normalized === "in progress"
  ) {
    return "border-blue-500/20 bg-blue-500/10 text-blue-500";
  }
  if (normalized === "error" || normalized === "failed") {
    return "border-red-500/20 bg-red-500/10 text-red-500";
  }
  if (normalized === "stopped" || normalized === "offline") {
    return "border-muted-foreground/20 bg-muted text-muted-foreground";
  }
  return "border-muted-foreground/20 bg-muted text-muted-foreground";
};

const getServerSpecSummary = (server: AdminServerInstance): string => {
  const specRecord =
    server.plan_specifications && typeof server.plan_specifications === "object"
      ? (server.plan_specifications as Record<string, unknown>)
      : null;

  const readNumber = (key: string) => {
    if (!specRecord) return undefined;
    const raw = specRecord[key];
    if (typeof raw === "number") return raw;
    if (typeof raw === "string") {
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
  };

  const specParts: string[] = [];
  const vcpus = readNumber("vcpus") ?? readNumber("cpu") ?? readNumber("cores");
  const memory = readNumber("memory") ?? readNumber("memory_mb") ?? readNumber("ram");
  const disk = readNumber("disk") ?? readNumber("storage");
  const transfer = readNumber("transfer") ?? readNumber("bandwidth");

  if (typeof vcpus !== "undefined") {
    specParts.push(`${vcpus} vCPU`);
  }
  if (typeof memory !== "undefined") {
    specParts.push(`${memory} MB RAM`);
  }
  if (typeof disk !== "undefined") {
    specParts.push(`${disk} GB Disk`);
  }
  if (typeof transfer !== "undefined") {
    specParts.push(`${transfer} TB Transfer`);
  }

  return specParts.length > 0 ? specParts.join(" • ") : "—";
};

export const AdminServersSection: React.FC = () => {
  const { user: currentAdmin } = useAuth();
  const navigate = useNavigate();

  const [servers, setServers] = useState<AdminServerInstance[]>(EMPTY_SERVERS);
  const [serversLoading, setServersLoading] = useState(false);
  const [filterValues, setFilterValues] = useState<FilterSidebarValues>({});
  const [serverActionLoading, setServerActionLoading] = useState<ServerActionLoading | null>(
    null,
  );
  const [sshModalOpen, setSshModalOpen] = useState(false);
  const [selectedSshServerId, setSelectedSshServerId] = useState<string | null>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [bulkActionPending, setBulkActionPending] = useState<BulkServerAction | null>(null);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);

  const fetchServers = useCallback(async () => {
    if (!currentAdmin) return;
    setServersLoading(true);
    try {
      const data = await apiClient.get<{ servers: any[] }>("/admin/servers");
      const rows: AdminServerInstance[] = Array.isArray(data.servers)
        ? data.servers.map((server: any) => ({
            ...server,
            configuration:
              server.configuration && typeof server.configuration === "object"
                ? server.configuration
                : null,
            plan_specifications:
              server.plan_specifications && typeof server.plan_specifications === "object"
                ? server.plan_specifications
                : null,
          }))
        : [];
      setServers(rows.length > 0 ? rows : EMPTY_SERVERS);
    } catch (e: any) {
      toast.errorDescribed("Failed to load servers", e.message || "Unknown error");
    } finally {
      setServersLoading(false);
    }
  }, [currentAdmin]);

  useEffect(() => {
    void fetchServers();
  }, [fetchServers]);

  const serverStatusFilters = useMemo(
    () => [
      {
        id: "status",
        label: "Status",
        options: Array.from(
          new Set(servers.map((server) => server.status).filter(Boolean)),
        )
          .sort()
          .map((status) => ({
            value: String(status),
            label: formatStatusLabel(status),
          })),
      },
    ],
    [servers],
  );

  const handleSshAction = (serverId: string) => {
    setSelectedSshServerId(serverId);
    setSshModalOpen(true);
  };

  const handleServerAction = async (serverId: string, action: ServerAction) => {
    if (!currentAdmin || serverActionLoading) return;
    setServerActionLoading({ serverId, action });
    try {
      const work = apiClient.post(`/admin/servers/${serverId}/${action}`);
      toast.promise(work, {
        loading: `Sending ${action} command…`,
        success: `Server ${action} command sent successfully`,
        error: (e: any) => e?.message || `Failed to ${action} server`,
      });
      await work;
      setTimeout(() => void fetchServers(), 2000);
    } catch (error: any) {
      console.error(`Failed to ${action} server:`, error);
    } finally {
      setServerActionLoading(null);
    }
  };

  const runBulkAction = async (action: BulkServerAction, serverIds: string[]) => {
    if (serverIds.length === 0) return;

    setBulkActionPending(action);
    try {
      const result = await apiClient.post<{
        succeeded?: BulkActionOutcome[];
        failed?: BulkActionFailure[];
        deleted?: BulkActionOutcome[];
        skipped?: BulkActionFailure[];
      }>(`/admin/servers/${action}`, { serverIds });

      const okList = result.succeeded ?? result.deleted ?? [];
      const failList = result.failed ?? result.skipped ?? [];
      const verb =
        action === "bulk-delete" ? "deleted" : action === "bulk-reboot" ? "rebooted" : "shut down";

      if (okList.length > 0) {
        toast.short(`${okList.length} server${okList.length === 1 ? "" : "s"} ${verb}`);
      }
      if (failList.length > 0) {
        toast.errorDescribed(
          `${failList.length} server${failList.length === 1 ? "" : "s"} failed`,
          failList.map((f) => `${f.label}: ${f.reason}`).join("; "),
        );
      }

      setRowSelection({});
      setPendingDeleteIds([]);
      void fetchServers();
    } catch (err: any) {
      toast.errorDescribed("Bulk action failed", err?.message || "Unknown error");
    } finally {
      setBulkActionPending(null);
      setBulkDeleteConfirmOpen(false);
    }
  };


  const columns = useMemo<ColumnDef<AdminServerInstance>[]>(
    () => [
      createSelectColumn<AdminServerInstance>(),
      {
        accessorKey: "label",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Server" />,
        cell: ({ row }) => (
          <div>
            <p className="max-w-[140px] truncate font-medium" title={row.original.label}>
              {row.original.label}
            </p>
            <p
              className="max-w-[140px] truncate text-xs text-muted-foreground"
              title={`#${row.original.provider_instance_id}`}
            >
              #{row.original.provider_instance_id}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => (
          <Badge variant="outline" className={statusBadgeClass(row.original.status)}>
            {formatStatusLabel(row.original.status)}
          </Badge>
        ),
      },
      {
        accessorKey: "ip_address",
        header: ({ column }) => <DataTableColumnHeader column={column} title="IP" />,
        cell: ({ row }) => (
          <span
            className="block max-w-[120px] truncate"
            title={row.original.ip_address || undefined}
          >
            {row.original.ip_address || "—"}
          </span>
        ),
      },
      {
        id: "owner",
        accessorFn: (row) => row.owner_email || row.owner_name || "",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
        cell: ({ row }) =>
          row.original.owner_email ? (
            <div>
              <p className="max-w-[140px] truncate" title={row.original.owner_name || "Unknown"}>
                {row.original.owner_name || "Unknown"}
              </p>
              <p
                className="max-w-[140px] truncate text-xs text-muted-foreground"
                title={row.original.owner_email}
              >
                {row.original.owner_email}
              </p>
            </div>
          ) : (
            "—"
          ),
      },
      {
        id: "plan",
        accessorFn: (row) => row.plan_name || row.plan_provider_plan_id || row.plan_id,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Plan" />,
        cell: ({ row }) => {
          const planName =
            row.original.plan_name || row.original.plan_provider_plan_id || row.original.plan_id;
          return (
            <div>
              <p className="max-w-[140px] truncate" title={planName}>
                {planName}
              </p>
              <p
                className="max-w-[140px] truncate text-xs text-muted-foreground"
                title={getServerSpecSummary(row.original)}
              >
                {getServerSpecSummary(row.original)}
              </p>
            </div>
          );
        },
      },
      {
        id: "region",
        accessorFn: (row) => row.region_label || "",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Region" />,
        cell: ({ row }) => {
          const configurationRecord =
            row.original.configuration && typeof row.original.configuration === "object"
              ? (row.original.configuration as Record<string, unknown>)
              : null;
          const regionValue = configurationRecord ? configurationRecord["region"] : undefined;
          const region = typeof regionValue === "string" ? regionValue : null;
          const regionLabelText = row.original.region_label || region || "—";
          const providerName = row.original.provider_name || "—";
          return (
            <div>
              <p className="max-w-[110px] truncate" title={regionLabelText}>
                {regionLabelText}
              </p>
              <p
                className="max-w-[110px] truncate text-xs text-muted-foreground"
                title={providerName}
              >
                {providerName}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "updated_at",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Updated" />,
        cell: ({ row }) => {
          const full = formatDateTime(row.original.updated_at);
          const rel = formatRelativeTime(row.original.updated_at);
          return (
            <span className="whitespace-nowrap" title={full}>
              {rel || full}
            </span>
          );
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const server = row.original;
          const normalizedStatus = (server.status ?? "").toLowerCase();
          const isDeleted = normalizedStatus === "deleted" || normalizedStatus === "destroyed";
          const canBoot = !isDeleted && normalizedStatus === "stopped";
          const canShutdown = !isDeleted && normalizedStatus === "running";
          const canReboot = !isDeleted && (normalizedStatus === "running" || normalizedStatus === "rebooting");
          const canSsh = !isDeleted && normalizedStatus === "running";
          const loadingForServer = serverActionLoading?.serverId === server.id;
          return (
            <div className="text-right" onClick={(event) => event.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0"
                    aria-label={`Actions for ${server.label}`}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                    <span className="sr-only">Open menu</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    onClick={() =>
                      navigate(
                        server.platform_server_id
                          ? `/app-platform/${server.platform_server_id}`
                          : `/vps/${server.id}`,
                      )
                    }
                  >
                    <Eye className="mr-2 h-4 w-4" />
                    View
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => handleSshAction(server.id)}
                    disabled={!canSsh}
                  >
                    <Terminal className="mr-2 h-4 w-4" />
                    SSH
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => handleServerAction(server.id, "boot")}
                    disabled={loadingForServer || !canBoot}
                  >
                    {loadingForServer && serverActionLoading?.action === "boot" ? (
                      <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="mr-2 h-4 w-4 text-emerald-500" />
                    )}
                    Boot
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => handleServerAction(server.id, "shutdown")}
                    disabled={loadingForServer || !canShutdown}
                  >
                    {loadingForServer && serverActionLoading?.action === "shutdown" ? (
                      <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <PowerOff className="mr-2 h-4 w-4 text-red-500" />
                    )}
                    Power off
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => handleServerAction(server.id, "reboot")}
                    disabled={loadingForServer || !canReboot}
                  >
                    {loadingForServer && serverActionLoading?.action === "reboot" ? (
                      <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="mr-2 h-4 w-4" />
                    )}
                    Reboot
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [serverActionLoading, navigate],
  );

  return (
    <AdminPage
      description="Monitor and manage all VPS instances provisioned through the platform"
      decoration={
        <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
          <ServerCog className="absolute right-10 top-10 h-32 w-32 rotate-12" />
        </div>
      }
    >
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle>Server List</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={columns}
            data={servers}
            isLoading={serversLoading}
            getRowId={(row) => row.id}
            rowSelection={rowSelection}
            onRowSelectionChange={setRowSelection}
            enableRowSelection={(row) => {
              const status = (row.original.status ?? "").toLowerCase();
              return status !== "deleted" && status !== "destroyed";
            }}
            searchPlaceholder="Search by label, IP, owner, or plan"
            getSearchText={(server) =>
              [
                server.label,
                server.ip_address,
                server.owner_email,
                server.owner_name,
                server.plan_name,
                server.provider_name,
                server.region_label,
              ]
                .filter(Boolean)
                .join(" ")
            }
            filters={serverStatusFilters}
            filterValues={filterValues}
            onFilterValuesChange={setFilterValues}
            bulkActions={[
              {
                id: "reboot",
                label: bulkActionPending === "bulk-reboot" ? "Rebooting…" : "Reboot selected",
                disabled: bulkActionPending !== null,
                onClick: (rows) => void runBulkAction("bulk-reboot", rows.map((row) => row.id)),
              },
              {
                id: "shutdown",
                label: bulkActionPending === "bulk-shutdown" ? "Powering off…" : "Power off selected",
                disabled: bulkActionPending !== null,
                onClick: (rows) => void runBulkAction("bulk-shutdown", rows.map((row) => row.id)),
              },
              {
                id: "delete",
                label: "Delete selected",
                variant: "destructive",
                disabled: bulkActionPending !== null,
                onClick: (rows) => {
                  setPendingDeleteIds(rows.map((row) => row.id));
                  setBulkDeleteConfirmOpen(true);
                },
              },
            ]}
            emptyState={<span className="text-sm text-muted-foreground">No servers match the current filters.</span>}
          />
        </CardContent>
      </Card>

      <Dialog open={sshModalOpen} onOpenChange={setSshModalOpen}>
        <DialogContent className="flex h-[80vh] max-h-[90dvh] w-full max-w-[90vw] sm:max-w-[90vw] flex-col gap-0 border-border bg-background p-0">
          <DialogHeader className="shrink-0 border-b border-border/20 bg-muted/10 px-4 py-2">
            <DialogTitle className="flex items-center gap-2 text-sm text-foreground">
              <Terminal className="h-4 w-4" />
              SSH Console {selectedSshServerId && <span className="opacity-50">:: {selectedSshServerId}</span>}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Browser-based SSH terminal for the selected VPS instance.
            </DialogDescription>
          </DialogHeader>
          <div className="relative flex-1 overflow-hidden bg-background">
            {selectedSshServerId && (
              <Suspense fallback={<div className="flex items-center justify-center h-full text-muted-foreground text-sm">Loading terminal…</div>}>
                <LazySSHTerminal instanceId={selectedSshServerId} fitContainer={true} />
              </Suspense>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={bulkDeleteConfirmOpen} onOpenChange={setBulkDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {pendingDeleteIds.length} server{pendingDeleteIds.length === 1 ? "" : "s"}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently terminates the selected VPS instance(s) at the provider and removes
              them from the platform. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkActionPending !== null}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void runBulkAction("bulk-delete", pendingDeleteIds);
              }}
              disabled={bulkActionPending !== null}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {bulkActionPending === "bulk-delete" ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminPage>
  );
};

export default AdminServersSection;
