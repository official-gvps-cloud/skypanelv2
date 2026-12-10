import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { APP_DETAIL_TABS } from "@/lib/platformTabs";
import { usePlatformApp, usePlatformServer } from "@/hooks/usePlatform";
import { PlatformAppStatus } from "@/lib/platformStatus";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import AppOverviewTab from "./appdetail/AppOverviewTab";
import AppEnvironmentTab from "./appdetail/AppEnvironmentTab";
import AppDeploymentsTab from "./appdetail/AppDeploymentsTab";
import AppDomainsTab from "./appdetail/AppDomainsTab";
import AppLogsTab from "./appdetail/AppLogsTab";
import AppConsoleTab from "./appdetail/AppConsoleTab";
import AppCronsTab from "./appdetail/AppCronsTab";
import AppSettingsTab from "./appdetail/AppSettingsTab";

export default function AppDetailPage() {
  const { id: serverId, appId, appTab = "overview" } = useParams();
  const navigate = useNavigate();
  const { data, refetch, isError, isFetched } = usePlatformApp(appId);
  const app = data?.app;
  const domains = data?.domains ?? [];
  const server = usePlatformServer(serverId).data?.server;
  const active = APP_DETAIL_TABS.some((t) => t.id === appTab) ? appTab : "overview";
  const { setDynamicOverride, removeDynamicOverride } = useBreadcrumb();

  useEffect(() => {
    if (serverId && appId && appTab === "console") {
      navigate(`/app-platform/${serverId}/apps/${appId}/terminal`, { replace: true });
      return;
    }
    if (serverId && appId && appTab && !APP_DETAIL_TABS.some((t) => t.id === appTab)) {
      navigate(`/app-platform/${serverId}/apps/${appId}/overview`, { replace: true });
    }
  }, [serverId, appId, appTab, navigate]);

  useEffect(() => {
    if (!serverId || !appId) return;
    const serverPath = `/app-platform/${serverId}`;
    const appPath = `${serverPath}/apps/${appId}`;
    if (server?.label) setDynamicOverride(serverPath, server.label);
    if (app?.name) setDynamicOverride(appPath, app.name);
    return () => {
      removeDynamicOverride(serverPath);
      removeDynamicOverride(appPath);
    };
  }, [serverId, appId, server?.label, app?.name, setDynamicOverride, removeDynamicOverride]);

  if (!serverId || !appId) return null;
  if (isError || (isFetched && !app)) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">App not found.</p>
        <Link to={serverId ? `/app-platform/${serverId}/apps` : "/app-platform"} className="text-sm text-primary hover:underline">
          ← Back to {serverId ? "apps" : "App Servers"}
        </Link>
      </div>
    );
  }
  if (!app) return <p className="text-sm text-muted-foreground">Loading app…</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to={`/app-platform/${serverId}/apps`}
            className="text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            ← {server?.label || "Server"}
          </Link>
          <h2 className="text-lg font-medium">{app.name}</h2>
          <p className="text-xs font-mono text-muted-foreground">
            {app.primary_hostname || domains.find((d: any) => d.is_primary)?.hostname || app.slug} · {app.kind}
          </p>
        </div>
        <PlatformAppStatus status={app.status} />
      </div>
      <div className="flex flex-wrap gap-1 border-b">
        {APP_DETAIL_TABS.map((t) => (
          <Link
            key={t.id}
            to={`/app-platform/${serverId}/apps/${appId}/${t.id}`}
            className={`px-3 py-2 text-sm ${active === t.id ? "border-b-2 border-primary" : "text-muted-foreground"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {active === "overview" && <AppOverviewTab app={app} domains={domains} />}
      {active === "environment" && <AppEnvironmentTab app={app} onChanged={() => void refetch()} />}
      {active === "deployments" && <AppDeploymentsTab app={app} />}
      {active === "domains" && <AppDomainsTab app={app} server={server} />}
      {active === "logs" && <AppLogsTab app={app} />}
      {active === "terminal" && <AppConsoleTab app={app} />}
      {active === "crons" && <AppCronsTab app={app} />}
      {active === "settings" && (
        <AppSettingsTab app={app} serverId={serverId} onChanged={() => void refetch()} />
      )}
    </div>
  );
}
