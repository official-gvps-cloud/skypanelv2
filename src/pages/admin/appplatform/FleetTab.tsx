import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridPagination } from "@/components/data-grid/data-grid-pagination";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { Frame, FrameFooter, FrameHeader, FramePanel, FrameTitle } from "@/components/shared/frame";
import { Badge } from "@/components/reui/badge";
import { PlatformServerStatus, PlatformCancelNotice } from "@/lib/platformStatus";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";

const EMPTY_SERVERS: any[] = [];
const EMPTY_JOBS: any[] = [];

export function FleetTab() {
  const qc = useQueryClient();
  const { data: serversData } = useQuery({
    queryKey: ["admin", "app-platform", "servers"],
    queryFn: async () => await apiClient.get("/admin/app-platform/servers") as { servers: any[] },
    refetchInterval: 15_000,
  });
  const servers = serversData?.servers?.length ? serversData.servers : EMPTY_SERVERS;
  const [search, setSearch] = useState("");
  const [drawerServer, setDrawerServer] = useState<any>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [reinstallOpen, setReinstallOpen] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);
  const { data: drawerJobs } = useQuery({
    queryKey: ["admin", "app-platform", "jobs", drawerServer?.id || ""],
    queryFn: async () => await apiClient.get(`/admin/app-platform/servers/${drawerServer.id}/jobs`) as { jobs: any[] },
    enabled: Boolean(drawerServer?.id),
    refetchInterval: 10_000,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return servers;
    return servers.filter((s) =>
      `${s.label} ${s.organization_name || ""} ${s.ipv4 || ""} ${s.status}`.toLowerCase().includes(q));
  }, [servers, search]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin", "app-platform"] });

  const op = async (id: string, action: string, label: string) => {
    try {
      const result = await apiClient.post(`/admin/app-platform/servers/${id}/${action}`, {}) as { via?: string };
      toast.success(action === "reinstall-agent" && result.via === "ssh" ? "Agent reinstall started over SSH" : `${label} queued`);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || `${label} failed`);
    }
  };

  const liveDrawer = servers.find((s) => s.id === drawerServer?.id) || drawerServer;
  const reinstallBusy = reinstalling || liveDrawer?.status === "installing";

  const reinstallAgent = async () => {
    if (!liveDrawer?.id || reinstallBusy) return;
    setReinstalling(true);
    try {
      const result = await apiClient.post(`/admin/app-platform/servers/${liveDrawer.id}/reinstall-agent`, {}) as { via?: string };
      toast.success(result.via === "ssh" ? "Agent reinstall started over SSH" : "Agent reinstall queued");
      setReinstallOpen(false);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Reinstall failed");
    } finally {
      setReinstalling(false);
    }
  };

  const queuedCount = (drawerJobs?.jobs?.length ? drawerJobs.jobs : EMPTY_JOBS).filter((j: any) => j.status === "queued").length;

  const clearQueued = async () => {
    if (!drawerServer?.id) return;
    setClearing(true);
    try {
      const res = await apiClient.post(`/admin/app-platform/servers/${drawerServer.id}/jobs/clear-queued`, {}) as {
        cancelled?: number;
      };
      const cancelled = res.cancelled ?? 0;
      toast.success(cancelled === 1 ? "Cleared 1 queued job" : `Cleared ${cancelled} queued jobs`);
      setConfirmClear(false);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to clear queued jobs");
    } finally {
      setClearing(false);
    }
  };

  const destroyNow = async (id: string) => {
    if (!confirm("Destroy this server now? This deletes the Linode immediately with no refund.")) return;
    try {
      await apiClient.post(`/admin/app-platform/servers/${id}/destroy-now`, {});
      toast.success("Server destroyed");
      setDrawerServer(null);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Destroy failed");
    }
  };

  const columns = useMemo<ColumnDef<any>[]>(() => [
    {
      accessorKey: "label",
      header: ({ column }) => <DataGridColumnHeader title="Server" column={column} />,
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.label}</div>
          <div className="text-xs text-muted-foreground">{row.original.organization_name}</div>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
      cell: ({ row }) => (
        <div className="space-y-1">
          <PlatformServerStatus
            status={row.original.status}
            agentConnected={row.original.agent_connected}
          />
          {row.original.cancel_at_period_end && row.original.status !== "destroyed" ? (
            <PlatformCancelNotice periodEnd={row.original.period_end} />
          ) : null}
        </div>
      ),
    },
    {
      accessorKey: "deploy_type",
      header: ({ column }) => <DataGridColumnHeader title="Type" column={column} />,
      cell: ({ row }) => <Badge variant="secondary">{row.original.deploy_type}{row.original.stack_slug ? ` · ${row.original.stack_slug}` : ""}</Badge>,
    },
    {
      accessorKey: "ipv4",
      header: ({ column }) => <DataGridColumnHeader title="IPv4" column={column} />,
      cell: ({ row }) => row.original.ipv4 || <span className="text-muted-foreground">pending</span>,
    },
    {
      accessorKey: "agent_error",
      header: () => "Error",
      cell: ({ row }) => <span className="font-mono text-xs text-destructive">{row.original.agent_error || ""}</span>,
    },
  ], []);

  const table = useReactTable({
    data: filtered,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getRowId: (row) => row.id,
    initialState: { pagination: { pageSize: 20 } },
  });

  return (
    <div className="space-y-4">
      <Input className="max-w-sm" placeholder="Search label, org, IP, status" value={search} onChange={(e) => setSearch(e.target.value)} />
      <DataGrid
        table={table}
        recordCount={filtered.length}
        onRowClick={(row) => setDrawerServer(row)}
        tableLayout={{ dense: true, rowBorder: true, headerBackground: true, headerSticky: true, width: "auto" as const }}
        tableClassNames={{ header: "text-muted-foreground text-xs uppercase tracking-wide", body: "text-sm" }}
      >
        <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
          <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
            <FrameTitle>Fleet</FrameTitle>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 tabular-nums">{servers.length}</Badge>
          </FrameHeader>
          <FramePanel className="p-0 shadow-none">
            <DataGridScrollArea><DataGridTable /></DataGridScrollArea>
          </FramePanel>
          <FrameFooter className="py-3 px-4 border-t border-border">
            <DataGridPagination sizes={[20, 50, 100]} />
          </FrameFooter>
        </Frame>
      </DataGrid>

      {liveDrawer && (
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
          <div className="flex justify-between">
            <div>
              <div className="font-medium">{liveDrawer.label} · {liveDrawer.organization_name}</div>
              <div className="text-xs font-mono text-muted-foreground">{liveDrawer.id}</div>
            </div>
            <Button size="sm" variant="outline" onClick={() => setDrawerServer(null)}>Close</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Agent {liveDrawer.agent_connected ? "connected" : "offline"} · Heartbeat {liveDrawer.last_heartbeat_at || "never"} · enrolled {liveDrawer.agent_enrolled_at || "no"} · rDNS {liveDrawer.rdns_hostname || "pending"} · period {liveDrawer.period_end || "—"}{liveDrawer.cancel_at_period_end ? " · cancels at period end · no refund" : ""} · agent {liveDrawer.agent_version || "unknown"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={liveDrawer.status === "destroyed"} onClick={() => void op(liveDrawer.id, "health-check", "Health check")}>Health check</Button>
            <Button size="sm" variant="outline" disabled={liveDrawer.status === "destroyed"} onClick={() => void op(liveDrawer.id, "prune", "Prune")}>Prune</Button>
            <Button
              size="sm"
              variant="outline"
              disabled={liveDrawer.status === "destroyed" || reinstallBusy}
              onClick={() => setReinstallOpen(true)}
            >
              {reinstalling ? "Reinstalling…" : liveDrawer.status === "installing" ? "Installing agent…" : "Reinstall agent"}
            </Button>
            {liveDrawer.status === "suspended" || liveDrawer.status === "stopped" ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void op(liveDrawer.id, "resume", liveDrawer.status === "stopped" ? "Power on" : "Resume")}
              >
                {liveDrawer.status === "stopped" ? "Power on" : "Resume"}
              </Button>
            ) : (
              <Button size="sm" variant="outline" disabled={liveDrawer.status === "destroyed"} onClick={() => void op(liveDrawer.id, "suspend", "Suspend")}>Suspend</Button>
            )}
            <Button size="sm" variant="outline" disabled={liveDrawer.status === "destroyed"} onClick={() => void op(liveDrawer.id, "cancel", "Cancel at period end")}>Cancel at period end</Button>
            <Button size="sm" variant="destructive" disabled={liveDrawer.status === "destroyed"} onClick={() => void destroyNow(liveDrawer.id)}>Destroy now</Button>
            <Button size="sm" variant="destructive" disabled={!queuedCount || clearing} onClick={() => setConfirmClear(true)}>
              Clear queued{queuedCount ? ` (${queuedCount})` : ""}
            </Button>
          </div>
          <div className="divide-y text-xs font-mono max-h-64 overflow-auto">
            {(drawerJobs?.jobs?.length ? drawerJobs.jobs : EMPTY_JOBS).map((j: any) => (
              <div key={j.id} className="py-1">{j.created_at} · {j.action} · {j.status} {j.error_message || ""}</div>
            ))}
          </div>
        </div>
      )}
      <ConfirmationDialog
        isOpen={reinstallOpen}
        onClose={() => {
          if (!reinstalling) setReinstallOpen(false);
        }}
        title="Reinstall the agent?"
        description="This reinstalls gvpscloud-agent. If the socket is down the panel will try SSH. Do not start a second reinstall while status is Installing agent."
        confirmText={reinstalling ? "Reinstalling…" : "Reinstall agent"}
        onConfirm={() => void reinstallAgent()}
        isLoading={reinstalling}
      />
      <ConfirmationDialog
        isOpen={confirmClear}
        onClose={() => {
          if (!clearing) setConfirmClear(false);
        }}
        title="Clear queued jobs on this server?"
        description="Only waiting jobs on this server are cancelled. Jobs already running on the agent keep going. Related queued deployments are cancelled so apps do not stay stuck deploying."
        confirmText={clearing ? "Clearing..." : "Clear queued"}
        variant="destructive"
        onConfirm={() => void clearQueued()}
        isLoading={clearing}
      />
    </div>
  );
}
