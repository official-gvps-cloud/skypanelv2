import { useEffect, useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/shared/stat-card";
import { toast } from "@/lib/toast";
import { AppHealthBadge } from "@/lib/platformStatus";
import { usePlatformAppHealth, usePlatformServerMetrics } from "@/hooks/usePlatform";
import { apiClient } from "@/lib/api";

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

export default function AppOverviewTab({ app, domains }: { app: any; domains: any[] }) {
  const copy = (value: string) => {
    void navigator.clipboard.writeText(value);
    toast.success("Copied");
  };
  const { data: metricsData } = usePlatformServerMetrics(app.server_id);
  const metrics = metricsData?.metrics || {};
  const primary = domains.find((d) => d.is_primary);
  const openUrl = primary?.hostname ? `https://${primary.hostname}` : null;
  const { data: healthData } = usePlatformAppHealth(app.id);
  const [env, setEnv] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiClient.get(`/platform/apps/${app.id}/env`).then((res: any) => {
      if (!cancelled) setEnv(res.env || {});
    }).catch(() => {
      if (!cancelled) setEnv({});
    });
    return () => { cancelled = true; };
  }, [app.id]);

  const ownerEmail = env?.N8N_OWNER_EMAIL || env?.N8N_BASIC_AUTH_USER || "";
  const ownerPassword = env?.N8N_OWNER_PASSWORD || env?.N8N_BASIC_AUTH_PASSWORD || "";

  return (
    <div className="space-y-6">
      {ownerPassword && (
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-2">
          <div className="text-sm font-medium">Login</div>
          <p className="text-xs text-muted-foreground">
            This app is ready to sign in. Use these credentials — you do not need to run first-time setup.
          </p>
          <div className="grid gap-2 sm:grid-cols-2 text-sm">
            <div>
              <div className="text-xs text-muted-foreground">Email</div>
              <div className="flex items-center gap-1 font-mono">
                {ownerEmail || "admin@your-app-hostname"}
                {ownerEmail && (
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => copy(ownerEmail)}>
                    <Copy className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Password</div>
              <div className="flex items-center gap-1 font-mono">
                {ownerPassword}
                <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => copy(ownerPassword)}>
                  <Copy className="h-3 w-3" />
                </Button>
              </div>
            </div>
          </div>
          {openUrl && (
            <Button asChild size="sm">
              <a href={openUrl} target="_blank" rel="noreferrer">
                Open app
                <ExternalLink className="ml-1 h-3 w-3" />
              </a>
            </Button>
          )}
        </div>
      )}
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 flex items-center justify-between">
        <div className="text-xs text-muted-foreground">Container health</div>
        <AppHealthBadge health={healthData?.health} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard title="Kind" value={app.kind} context={app.web_service ? `service: ${app.web_service}` : "container"} />
        <StatCard title="Restart policy" value={app.restart_policy || "unless-stopped"} context="docker compose restart policy" />
        <StatCard
          title="Resource limits"
          value={
            app.resource_limits?.cpus || app.resource_limits?.memoryMb
              ? `${app.resource_limits?.cpus ? `${app.resource_limits.cpus} vCPU` : ""} ${app.resource_limits?.memoryMb ? `${app.resource_limits.memoryMb} MB` : ""}`.trim()
              : "Unlimited"
          }
          context="set in Settings"
        />
        <StatCard title="CPU" value={metrics.cpuPercent != null ? `${metrics.cpuPercent}%` : "—"} context="Host-level, last heartbeat" />
        <StatCard title="Memory free" value={formatBytes(metrics.memFreeBytes)} context="host-level" />
        <StatCard title="Disk free" value={formatBytes(metrics.diskFreeBytes)} context="host-level" />
      </div>
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10">
        <div className="text-xs text-muted-foreground mb-2">Primary hostname</div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-sm">
          {primary?.hostname || app.slug}
          {primary?.hostname && (
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => copy(primary.hostname)}>
              <Copy className="h-3 w-3" />
            </Button>
          )}
          {openUrl && (
            <Button asChild size="sm">
              <a href={openUrl} target="_blank" rel="noreferrer">
                Open app
                <ExternalLink className="ml-1 h-3 w-3" />
              </a>
            </Button>
          )}
        </div>
      </div>
      {app.kind === "git" && (
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 text-sm">
          <div className="text-xs text-muted-foreground mb-2">Source</div>
          <div className="font-mono text-xs">{app.git_repo}</div>
          <div className="text-muted-foreground">branch {app.git_branch || "main"}{app.dockerfile_path ? ` · ${app.dockerfile_path}` : ""}</div>
        </div>
      )}
      {app.kind === "image" && (
        <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 text-sm">
          <div className="text-xs text-muted-foreground mb-2">Image</div>
          <div className="font-mono text-xs">{app.image}</div>
        </div>
      )}
    </div>
  );
}
