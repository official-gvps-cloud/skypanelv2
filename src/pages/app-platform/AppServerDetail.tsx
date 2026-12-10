import { useEffect, useRef } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { PLATFORM_TABS } from "@/lib/platformTabs";
import { usePlatformServer } from "@/hooks/usePlatform";
import { PlatformServerStatus, PlatformCancelNotice } from "@/lib/platformStatus";
import { toast } from "@/lib/toast";
import { useAuth } from "@/contexts/AuthContext";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { AppServerPowerControls } from "@/components/AppServers/AppServerPowerControls";
import { PlatformProvisionTimeline } from "@/components/AppServers/PlatformProvisionTimeline";
import AppServerOverviewTab from "./AppServerOverviewTab";
import AppServerAppsTab from "./AppServerAppsTab";
import AppServerDeploysTab from "./AppServerDeploysTab";
import AppServerDomainsTab from "./AppServerDomainsTab";
import AppServerLogsTab from "./AppServerLogsTab";
import AppServerSshTab from "./AppServerSshTab";
import AppServerSettingsTab from "./AppServerSettingsTab";
import AppServerFirewallsTab from "./AppServerFirewallsTab";
import AppServerVolumesTab from "./AppServerVolumesTab";
import AppServerImagesTab from "./AppServerImagesTab";
import AppServerBackupsTab from "./AppServerBackupsTab";

export default function AppServerDetail() {
  const { id, tab = "overview" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data, refetch, isError, isFetched } = usePlatformServer(id);
  const server = data?.server;
  const active = PLATFORM_TABS.some((t) => t.id === tab) ? tab : "overview";
  const { setDynamicOverride, removeDynamicOverride, setWorkspaceBanner } = useBreadcrumb();
  const prevStatusRef = useRef<string | undefined>(undefined);
  const seenInitialStatusRef = useRef(false);

  // Admins viewing another organization's server get the read-only view: the
  // API only grants them GET access cross-org, and the billing / GitHub /
  // power surfaces would otherwise act on the admin's own org while looking
  // at a customer's page. Unknown org context (no stored org id) fails open
  // to the normal view — mutations would surface errors, never wrong-org data.
  const activeOrgId = sessionStorage.getItem("skypanel_org_id");
  const crossOrgAdmin =
    user?.role === "admin" &&
    Boolean(activeOrgId) &&
    Boolean(server?.organization_id) &&
    String(server.organization_id) !== activeOrgId;

  useEffect(() => {
    const invalidTab =
      !PLATFORM_TABS.some((t) => t.id === tab) || (crossOrgAdmin && tab === "settings");
    if (id && tab && invalidTab) {
      navigate(`/app-platform/${id}/overview`, { replace: true });
    }
  }, [id, tab, navigate, crossOrgAdmin]);

  useEffect(() => {
    seenInitialStatusRef.current = false;
    prevStatusRef.current = undefined;
  }, [id]);

  useEffect(() => {
    const status = server?.status as string | undefined;
    if (!status) return;
    if (!seenInitialStatusRef.current) {
      seenInitialStatusRef.current = true;
      prevStatusRef.current = status;
      return;
    }
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if ((prev === "installing" || prev === "provisioning") && status === "ready") {
      toast.success("Agent is ready", {
        id: id ? `platform-server-ready-${id}` : undefined,
      });
    }
    if ((prev === "booting" || prev === "rebooting") && status === "ready") {
      toast.success("Server is back up", {
        id: id ? `platform-server-back-${id}` : undefined,
      });
    }
    if (prev === "stopped" && status === "booting") {
      toast.success("Server powered on", {
        id: id ? `platform-server-boot-${id}` : undefined,
      });
    }
    if (prev === "migrating" && (status === "ready" || status === "stopped")) {
      toast.success("Plan change complete", {
        id: id ? `platform-server-resized-${id}` : undefined,
      });
    }
  }, [server?.status, id]);

  useEffect(() => {
    if (!id || !server?.label) return;
    const path = `/app-platform/${id}`;
    setDynamicOverride(path, server.label);
    return () => removeDynamicOverride(path);
  }, [id, server?.label, setDynamicOverride, removeDynamicOverride]);

  // Pending cancellation lives in the workspace header banner so the status
  // badge keeps showing the real server status (Ready, Installing agent, …).
  useEffect(() => {
    if (server?.cancel_at_period_end && server.status !== "destroyed") {
      setWorkspaceBanner(<PlatformCancelNotice periodEnd={server.period_end} />);
    } else {
      setWorkspaceBanner(null);
    }
    return () => setWorkspaceBanner(null);
  }, [
    server?.cancel_at_period_end,
    server?.period_end,
    server?.status,
    setWorkspaceBanner,
  ]);

  if (!id) return null;
  if (isError || (isFetched && !server)) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Server not found.</p>
        <Link to="/app-platform" className="text-sm text-primary hover:underline">← Back to App Servers</Link>
      </div>
    );
  }
  if (!server) return <p className="text-sm text-muted-foreground">Loading server…</p>;

  // Provisioning gate: until the agent is installed, the server has no tabs,
  // power controls, or workload UI to show — only the progress timeline. The
  // query polls every 3s while transitioning, so this view advances itself.
  const provisioning = server.status === "provisioning" || server.status === "installing";
  if (provisioning) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">{server.label}</h2>
            <p className="text-xs font-mono text-muted-foreground">
              {server.rdns_hostname || "hostname pending"} · {server.deploy_type} · {server.ipv4 || "no ipv4 yet"}
              {server.ipv6 ? ` · ${server.ipv6}` : ""}
            </p>
          </div>
          <PlatformServerStatus
            status={server.status}
            agentConnected={server.agent_connected}
          />
        </div>
        <div className="rounded-lg mx-auto max-w-xl border-l-2 border-l-primary/40 bg-card p-6 ring-1 ring-foreground/10 space-y-4">
          <div>
            <div className="text-sm font-medium">
              {server.status === "provisioning" ? "Creating your server" : "Installing the agent"}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {server.status === "provisioning"
                ? "Booting the server and running first-boot setup (Docker, Caddy, agent)."
                : "The agent is enrolling with the panel. This usually takes a few minutes — this page updates automatically."}
            </p>
          </div>
          <PlatformProvisionTimeline server={server} />
          {server.agent_error ? (
            <p className="text-xs text-[var(--warning)]">
              {String(server.agent_error).replace(/\bLinode\b/gi, "server")}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            You can leave this page — nothing needs your attention until the agent is ready.
          </p>
        </div>
      </div>
    );
  }

  // Power transitions (boot / reboot): full-screen progress card mirroring the
  // provisioning view, so clients see the server is coming back — same UX the
  // /vps/:uuid page gives during `rebooting`. Finalized by the agent
  // reconnecting (3s polling here picks that up automatically).
  if (server.status === "booting" || server.status === "rebooting") {
    const booting = server.status === "booting";
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">{server.label}</h2>
            <p className="text-xs font-mono text-muted-foreground">
              {server.rdns_hostname || "hostname pending"} · {server.deploy_type} · {server.ipv4 || "no ipv4 yet"}
              {server.ipv6 ? ` · ${server.ipv6}` : ""}
            </p>
          </div>
          <PlatformServerStatus
            status={server.status}
            agentConnected={server.agent_connected}
          />
        </div>
        <div className="rounded-lg mx-auto max-w-xl border-l-2 border-l-primary/40 bg-card p-6 ring-1 ring-foreground/10 space-y-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            {booting ? "Booting your server" : "Rebooting your server"}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {booting
              ? "The host is starting up. Apps and SSH come back once it finishes booting — this page updates automatically."
              : "Apps will bounce and go offline briefly. The agent reconnects when the server is back — this page updates automatically."}
          </p>
          <p className="text-xs text-muted-foreground">
            {booting
              ? "Powering on usually takes one to two minutes."
              : "A reboot usually takes one to two minutes."}
          </p>
          {server.agent_error ? (
            <p className="text-xs text-[var(--warning)]">
              {String(server.agent_error).replace(/\bLinode\b/gi, "server")}
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            You can leave this page — nothing needs your attention until the server is back.
          </p>
        </div>
      </div>
    );
  }

  // Plan change (Linode resize): the page locks fully — same pattern as the
  // boot view — because every tab action (deploys, SSH, reinstall, volumes,
  // backups, cancel) is unsafe while the underlying server is being migrated.
  // Finalized by runPlatformResizeCompletionPoll; the 3s transition polling
  // here picks that up automatically.
  if (server.status === "migrating") {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">{server.label}</h2>
            <p className="text-xs font-mono text-muted-foreground">
              {server.rdns_hostname || "hostname pending"} · {server.deploy_type} · {server.ipv4 || "no ipv4 yet"}
              {server.ipv6 ? ` · ${server.ipv6}` : ""}
            </p>
          </div>
          <PlatformServerStatus
            status={server.status}
            agentConnected={server.agent_connected}
          />
        </div>
        <div className="rounded-lg mx-auto max-w-xl border-l-2 border-l-primary/40 bg-card p-6 ring-1 ring-foreground/10 space-y-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Changing plan — resizing your server
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            The server is moving to the new plan. Apps may briefly go offline
            near the end of the migration — this page updates automatically.
          </p>
          <p className="text-xs text-muted-foreground">
            You can leave this page — nothing needs your attention until the plan change finishes.
          </p>
          {server.agent_error ? (
            <p className="text-xs text-[var(--warning)]">
              {String(server.agent_error).replace(/\bLinode\b/gi, "server")}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">{server.label}</h2>
          <p className="text-xs font-mono text-muted-foreground">
            {server.rdns_hostname || "hostname pending"} · {server.deploy_type} · {server.ipv4 || "no ipv4 yet"}
            {server.ipv6 ? ` · ${server.ipv6}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PlatformServerStatus
            status={server.status}
            agentConnected={server.agent_connected}
          />
          {!crossOrgAdmin && (
            <AppServerPowerControls server={server} onChanged={() => void refetch()} />
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1 border-b">
        {PLATFORM_TABS.filter((t) => !(crossOrgAdmin && t.id === "settings")).map((t) => (
          <Link
            key={t.id}
            to={`/app-platform/${id}/${t.id}`}
            className={`px-3 py-2 text-sm ${active === t.id ? "border-b-2 border-primary" : "text-muted-foreground"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {server.status === "stopped" && (
        <div className="rounded-lg border-l-2 border-l-[var(--warning)] bg-card p-3 text-xs text-[var(--warning)] ring-1 ring-foreground/10">
          Server is powered off. SSH, console, logs, deploys, and reinstall will fail until Power on.
        </div>
      )}
      {active === "overview" && (
        <AppServerOverviewTab server={server} onChanged={() => void refetch()} crossOrgAdmin={crossOrgAdmin} />
      )}
      {active === "apps" && <AppServerAppsTab server={server} />}
      {active === "deploys" && <AppServerDeploysTab serverId={id} />}
      {active === "domains" && <AppServerDomainsTab serverId={id} />}
      {active === "logs" && <AppServerLogsTab serverId={id} agentVersion={server.agent_version} />}
      {active === "ssh" && <AppServerSshTab server={server} />}
      {active === "firewalls" && <AppServerFirewallsTab serverId={id} />}
      {active === "volumes" && <AppServerVolumesTab server={server} />}
      {active === "images" && <AppServerImagesTab server={server} />}
      {active === "backups" && <AppServerBackupsTab server={server} />}
      {active === "settings" && !crossOrgAdmin && (
        <AppServerSettingsTab server={server} onChanged={() => void refetch()} />
      )}
    </div>
  );
}
