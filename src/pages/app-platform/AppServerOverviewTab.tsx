import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Copy, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { GithubConnectCard } from "@/components/AppServers/GithubConnectCard";
import { PlatformProvisionTimeline } from "@/components/AppServers/PlatformProvisionTimeline";
import { PlatformChangePlanCard } from "@/components/AppServers/PlatformChangePlanCard";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";
import { PlatformServerStatus, platformCancelCopy } from "@/lib/platformStatus";
import { CycleRemaining } from "@/components/services/RemainingIndicator";
import { StatCard } from "@/components/shared/stat-card";
import { platformKeys, usePlatformServerIpv6, usePlatformServerMetrics } from "@/hooks/usePlatform";

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${value.toFixed(1)} ${units[i]}`;
}

function lastSeenCopy(lastHeartbeatAt?: string | null): string {
  if (!lastHeartbeatAt) return "never";
  const at = new Date(lastHeartbeatAt);
  if (Number.isNaN(at.getTime())) return "never";
  return `${formatDistanceToNow(at, { addSuffix: true })} (${at.toLocaleString()})`;
}

export default function AppServerOverviewTab({
  server,
  onChanged,
  crossOrgAdmin = false,
}: {
  server: any;
  onChanged: () => void;
  crossOrgAdmin?: boolean;
}) {
  const { data: metricsData } = usePlatformServerMetrics(server.id);
  const { data: ipv6Data } = usePlatformServerIpv6(server.id);
  const metrics = metricsData?.metrics || {};
  const ipv6 = ipv6Data?.ipv6 || server.ipv6;
  const qc = useQueryClient();
  const [reinstallOpen, setReinstallOpen] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);
  const reinstallBusy = reinstalling || server.status === "installing";
  const copy = (value: string) => {
    void navigator.clipboard.writeText(value);
    toast.success("Copied");
  };
  const reinstall = async () => {
    if (reinstallBusy) return;
    setReinstalling(true);
    try {
      const result = await apiClient.post(`/platform/servers/${server.id}/reinstall-agent`, {}) as { via?: string };
      toast.success(result.via === "ssh" ? "Agent reinstall started over SSH" : "Agent reinstall queued");
      setReinstallOpen(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: platformKeys.server(server.id) }),
        qc.invalidateQueries({ queryKey: platformKeys.servers() }),
      ]);
    } catch (error: any) {
      toast.error(error?.message || "Reinstall failed");
    } finally {
      setReinstalling(false);
    }
  };

  const next = [];
  if (!server.rdns_hostname) next.push("Wait for hostname after IPv4 is assigned.");
  if (!server.agent_enrolled_at) next.push("Wait for the agent to enroll (this page polls automatically).");
  const canInstall = server.status === "ready" && !server.stack_slug;
  if (canInstall) {
    next.push("Install an app onto this server.");
  }
  if (server.agent_error) next.push(String(server.agent_error).replace(/\bLinode\b/gi, "server"));

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
          <div className="text-xs text-muted-foreground">Platform hostname</div>
          <div className="flex items-center gap-2 font-mono text-sm">
            {server.rdns_hostname || "pending"}
            {server.rdns_hostname && (
              <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => copy(server.rdns_hostname)}>
                <Copy className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
          <div className="text-xs text-muted-foreground">IPv4</div>
          <div className="flex items-center gap-2 font-mono text-sm">
            {server.ipv4 || "pending"}
            {server.ipv4 && (
              <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => copy(server.ipv4)}>
                <Copy className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
          <div className="text-xs text-muted-foreground">IPv6</div>
          <div className="flex items-center gap-2 font-mono text-sm">
            {ipv6 || "not assigned"}
            {ipv6 && (
              <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => copy(ipv6)}>
                <Copy className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
          <div className="text-xs text-muted-foreground">Status</div>
          <PlatformServerStatus
            status={server.status}
            agentConnected={server.agent_connected}
          />
          {server.status === "stopped" && (
            <div className="mt-1 text-xs text-[var(--warning)]">
              Server is powered off. SSH, console, logs, deploys, and reinstall will fail until Power on.
            </div>
          )}
          {server.agent_connected === false && server.status !== "destroyed" && server.status !== "stopped" && (
            <div className="mt-1 space-y-2">
              <div className="text-xs text-[var(--warning)]">
                Agent is offline · last seen {lastSeenCopy(server.last_heartbeat_at)}
              </div>
              <p className="text-xs text-muted-foreground">
                The agent reports every 15 seconds. Offline means the live panel connection is down — the server itself may still be up.
              </p>
              {!crossOrgAdmin && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7"
                  disabled={reinstallBusy}
                  onClick={() => setReinstallOpen(true)}
                >
                  {reinstalling && <Loader2 className="mr-2 h-3 w-3 animate-spin" />}
                  {reinstalling ? "Reinstalling…" : "Reinstall agent"}
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
          <div className="text-xs text-muted-foreground">Period</div>
          <div className="mt-1 space-y-1 text-sm">
            {server.cancel_at_period_end
              ? platformCancelCopy(server.period_end)
              : (
                <>
                  <CycleRemaining iso={server.period_end} prefix="Period" />
                  {server.period_end
                    ? <div className="text-muted-foreground">{new Date(server.period_end).toLocaleString()}</div>
                    : null}
                </>
              )}
          </div>
        </div>
      </div>
      {!crossOrgAdmin && <PlatformChangePlanCard server={server} onChanged={onChanged} />}
      {server.stack_slug && (
        <div className="rounded-lg border-l-2 border-l-[var(--warning)] bg-card p-4 ring-1 ring-foreground/10">
          <div className="text-xs text-muted-foreground mb-1">Server stack</div>
          <div className="text-sm">
            This server is managed by <strong>{server.stack_slug}</strong>. Compose apps and templates cannot be created here — manage apps inside that panel. The SkyPanel agent stays connected for SSH, host logs, and cancel.
          </div>
          {server.ipv4 && (
            <a
              href={`http://${server.ipv4}${server.stack_slug === "caprover" ? ":3000" : ""}`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-xs text-primary underline-offset-4 hover:underline"
            >
              Open panel <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="CPU" value={metrics.cpuPercent != null ? `${metrics.cpuPercent}%` : "—"} context="host-level" />
        <StatCard title="Memory free" value={formatBytes(metrics.memFreeBytes)} context={metrics.memTotalBytes ? `of ${formatBytes(metrics.memTotalBytes)}` : undefined} />
        <StatCard title="Disk free" value={formatBytes(metrics.diskFreeBytes)} context={metrics.diskTotalBytes ? `of ${formatBytes(metrics.diskTotalBytes)}` : undefined} />
        <StatCard title="Containers" value={metrics.containersRunning != null ? `${metrics.containersRunning}/${metrics.containersTotal ?? 0}` : "—"} context="running / total" />
      </div>
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
        <div className="text-xs text-muted-foreground mb-3">Provision timeline</div>
        <PlatformProvisionTimeline server={server} />
      </div>
      {next.length > 0 && (
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
          <div className="text-xs text-muted-foreground mb-2">Next steps</div>
          <ul className="list-disc pl-5 text-sm space-y-1">
            {next.map((item) => <li key={item}>{item}</li>)}
          </ul>
          {canInstall && !crossOrgAdmin && (
            <Button asChild size="sm" className="mt-3">
              <Link to={`/app-platform/store?serverId=${server.id}`}>
                Install an app
              </Link>
            </Button>
          )}
        </div>
      )}
      {!crossOrgAdmin && <GithubConnectCard returnTo={`/app-platform/${server.id}/overview`} />}
      <ConfirmationDialog
        isOpen={reinstallOpen}
        onClose={() => {
          if (!reinstalling) setReinstallOpen(false);
        }}
        title="Reinstall the agent?"
        description="This reinstalls gvpscloud-agent on the server. If the agent is offline the panel will try SSH instead. Do not click twice — a reinstall is already in progress while the status is Installing agent."
        confirmText={reinstalling ? "Reinstalling…" : "Reinstall agent"}
        onConfirm={() => void reinstall()}
        isLoading={reinstalling}
      />
    </div>
  );
}
