import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import {
  ArrowLeft,
  Loader2,
  RefreshCw,
  Trash2,
  Plus,
  Puzzle,
  Globe,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import AppManagerRouter from "@/components/hosting/app-managers/AppManagerRouter";
import type { InstalledApp } from "@/components/hosting/app-managers/types";

interface InstallableApp {
  app: string;
  version: string;
  isLatest: boolean;
  description?: string;
  size?: number;
  createdAt?: string;
}

interface Domain {
  id: string;
  domain: string;
}

interface AppsTabProps {
  subscriptionId: string;
  /** Notifies the parent (e.g. HostingDetail) that the installed-apps set changed,
   *  so it can re-evaluate tab visibility (e.g. reveal/hide the OpenClaw sidebar tab). */
  onAppsChanged?: () => void;
  onOpenOpenclaw?: () => void;
}

function formatInstalledAppVersion(app: { app?: string; version?: string }): string {
  const kind = String(app.app ?? "").toLowerCase();
  const version = String(app.version ?? "").trim();
  if (kind === "openclaw" && (!version || version === "0.0.0" || version.toLowerCase() === "unknown")) {
    return "Latest";
  }
  return version;
}

function formatInstalledAppVersionSuffix(app: { app?: string; version?: string }): string {
  const versionLabel = formatInstalledAppVersion(app);
  if (!versionLabel) return "";
  return versionLabel === "Latest" ? " · Latest" : ` · v${versionLabel}`;
}

export default function AppsTab({ subscriptionId, onAppsChanged, onOpenOpenclaw }: AppsTabProps) {
  const [installable, setInstallable] = useState<InstallableApp[]>([]);
  const [installed, setInstalled] = useState<InstalledApp[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  /** Selected installed app to manage in the drill-down view; null = list view. */
  const [managing, setManaging] = useState<InstalledApp | null>(null);

  const [installOpen, setInstallOpen] = useState(false);
  const [selectedAppKey, setSelectedAppKey] = useState("");
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [installPath, setInstallPath] = useState("");
  const [domainId, setDomainId] = useState("");
  const [installing, setInstalling] = useState(false);
  const [expandedApp, setExpandedApp] = useState<string | null>(null);

  // Group installable apps by name (insertion-ordered) for the Available Apps
  // list. Collapses the old card grid (16 identical wordpress cards) into one
  // expandable row per app with per-version install buttons.
  const groupedApps = useMemo(() => {
    const groups = new Map<string, InstallableApp[]>();
    for (const app of installable) {
      const list = groups.get(app.app);
      if (list) list.push(app);
      else groups.set(app.app, [app]);
    }
    return Array.from(groups.entries());
  }, [installable]);

  const installableSelectItems = useMemo(
    () =>
      selectItems(
        installable,
        (app) => `${app.app}:${app.version}`,
        (app) => `${app.app} ${app.version}${app.isLatest ? " (latest)" : ""}`,
      ),
    [installable],
  );
  const domainSelectItems = useMemo(
    () => selectItems(domains, (d) => d.id, (d) => d.domain),
    [domains],
  );

  const openInstallFor = (app: InstallableApp) => {
    setSelectedAppKey(`${app.app}:${app.version}`);
    setInstallOpen(true);
  };

  const loadData = useCallback(async () => {
    if (!subscriptionId) return;
    setRefreshing(true);
    setError(null);
    try {
      const [instRes, installedRes, domainRes] = await Promise.all([
        apiClient.get<{ apps?: InstallableApp[] }>(`/hosting/apps/${subscriptionId}/installable`),
        apiClient.get<{ apps?: InstalledApp[] }>(`/hosting/apps/${subscriptionId}/apps`),
        apiClient.get<{ domains?: Domain[] }>(`/hosting/dns/${subscriptionId}/domains`),
      ]);
      setInstallable(instRes.apps ?? []);
      setInstalled(installedRes.apps ?? []);
      const mappedDomains = domainRes.domains ?? [];
      setDomains(mappedDomains);
      setDomainId((prev) => prev || mappedDomains[0]?.id || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load apps");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [subscriptionId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // OpenClaw is a gateway app with no admin user — the install dialog hides
  // the admin user/pass/email fields for it and skips those in the payload.
  const selectedInstallable = installable.find((app) => `${app.app}:${app.version}` === selectedAppKey) ?? null;
  const isSelectedOpenclaw = Boolean(selectedInstallable && selectedInstallable.app.toLowerCase() === "openclaw");

  const handleInstall = async () => {
    const selectedApp = installable.find((app) => `${app.app}:${app.version}` === selectedAppKey);
    if (!subscriptionId || !selectedApp) {
      toast.error("Select an application to install");
      return;
    }
    // Admin credentials are only required for CMS-style apps (WordPress/Joomla).
    if (!isSelectedOpenclaw) {
      if (!adminUsername || !adminPassword || !adminEmail) {
        toast.error("All admin fields are required");
        return;
      }
    }
    setInstalling(true);
    try {
      const installPromise = apiClient.post(`/hosting/apps/${subscriptionId}/apps`, {
        app: selectedApp.app,
        version: selectedApp.version,
        ...(isSelectedOpenclaw
          ? {}
          : {
              adminUsername: adminUsername.trim(),
              adminPassword: adminPassword.trim(),
              adminEmail: adminEmail.trim(),
            }),
        path: installPath.trim() || undefined,
        domainId: domainId || undefined,
      }).then(async () => {
        setInstallOpen(false);
        setSelectedAppKey("");
        setAdminUsername("");
        setAdminPassword("");
        setAdminEmail("");
        setInstallPath("");
        setDomainId(domains[0]?.id ?? "");
        await loadData();
        onAppsChanged?.();
      });

      toast.promise(installPromise, {
        loading: `Installing ${selectedApp.app} ${selectedApp.version}…`,
        success: `${selectedApp.app} ${selectedApp.version} installed successfully`,
        error: (err: unknown) =>
          err instanceof Error ? err.message : "Failed to install app",
      });

      await installPromise;
    } catch {
      // error already toasted by promise helper
    } finally {
      setInstalling(false);
    }
  };

  const handleDelete = async (appId: string, appName: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete ${appName} installation? This will remove all data.`)) return;
    const backupBeforeOperation = confirm("Create an Enhance backup before deleting this app?");
    setActionLoading(appId);
    try {
      const deletePromise = apiClient
        .delete(`/hosting/apps/${subscriptionId}/apps/${appId}?backupBeforeOperation=${backupBeforeOperation ? "true" : "false"}`)
        .then(async () => {
          await loadData();
          onAppsChanged?.();
        });

      toast.promise(deletePromise, {
        loading: `Deleting ${appName}…`,
        success: `${appName} deleted`,
        error: (err: unknown) =>
          err instanceof Error ? err.message : "Failed to delete app",
      });

      await deletePromise;
    } catch {
      // error already toasted by promise helper
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
    return (
      <TerminalPanel title="Apps" prompt="$">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading apps...</span>
        </div>
      </TerminalPanel>
    );
  }

  if (error) {
    return (
      <TerminalPanel title="Apps" prompt="$">
        <div className="px-6 py-8 text-center">
          <p className="text-sm text-muted-foreground mb-3">{error}</p>
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="h-3 w-3 mr-1.5" />Retry
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  if (managing) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setManaging(null)}
          >
            <ArrowLeft className="h-3.5 w-3.5 mr-1.5" />Back to Apps
          </Button>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            <span className="capitalize">{managing.app}</span>
            {formatInstalledAppVersionSuffix(managing)}
            {managing.path ? ` · /${managing.path}` : ""}
          </p>
        </div>
        <AppManagerRouter
          subscriptionId={subscriptionId}
          app={managing}
          onDelete={() => {
            setManaging(null);
            void loadData();
          }}
          onOpenOpenclaw={onOpenOpenclaw}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Installed Apps — only when Enhance reports at least one website app */}
      {installed.length > 0 && (
        <TerminalPanel title="Installed Applications" prompt="$">
          <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
              <Globe className="h-3.5 w-3.5 text-primary" />
              Manage your installed CMS apps.
            </p>
            <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={loadData} disabled={refreshing}>
                  <RefreshCw className={cn("h-3 w-3 mr-1.5", refreshing && "animate-spin")} />Refresh
                </Button>
                <Button size="sm" onClick={() => setInstallOpen(true)}>
                  <Plus className="h-4 w-4 mr-1" />Install App
                </Button>
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>App</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead>Path</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {installed.map((app) => (
                  <TableRow key={app.id}>
                    <TableCell className="font-medium capitalize">{app.app}</TableCell>
                    <TableCell>{formatInstalledAppVersion(app) || app.version}</TableCell>
                    <TableCell>{app.path || "root"}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setManaging(app)}
                        >
                          Manage
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDelete(app.id, app.app)}
                          disabled={actionLoading === app.id}
                          className="text-destructive hover:text-destructive"
                        >
                          {actionLoading === app.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                          <span className="ml-1">Delete</span>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TerminalPanel>
      )}

      {/* Available Apps */}
      {installable.length > 0 && (
        <TerminalPanel title="Available Apps" prompt="$">
          <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
              <Puzzle className="h-3.5 w-3.5 text-primary" />
              Apps available for installation on this subscription.
            </p>
          </div>
          <div className="p-4 sm:p-5">
            <div className="space-y-2">
              {groupedApps.map(([appName, versions]) => {
                const isOpen = expandedApp === appName;
                const latest = versions.find((v) => v.isLatest) ?? versions[0];
                const description = versions[0]?.description;
                return (
                  <div key={appName} className="rounded-md border">
                    <button
                      type="button"
                      onClick={() => setExpandedApp(isOpen ? null : appName)}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40 transition-colors"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/10 text-sm font-semibold uppercase text-primary">
                        {appName.charAt(0)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-medium capitalize">{appName}</h3>
                          {latest && <Badge variant="outline" className="text-[10px]">Latest: {latest.version}</Badge>}
                        </div>
                        {description && <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{description}</p>}
                      </div>
                      <span className="hidden sm:inline text-xs text-muted-foreground">{versions.length} version{versions.length === 1 ? "" : "s"}</span>
                      {isOpen ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                    </button>
                    {isOpen && (
                      <div className="border-t bg-muted/10">
                        {versions.map((v) => (
                          <div key={`${v.app}-${v.version}`} className="flex items-center justify-between gap-3 px-3 py-2 pl-14">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono text-sm">{v.version}</span>
                              {v.isLatest && <Badge variant="outline" className="text-[10px]">Latest</Badge>}
                              {v.createdAt && (
                                <span className="text-xs text-muted-foreground hidden sm:inline">
                                  · {new Date(v.createdAt).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                            <Button size="sm" variant="outline" onClick={() => openInstallFor(v)}>
                              <Plus className="h-3 w-3 mr-1" />Install
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </TerminalPanel>
      )}

      {/* Install Dialog */}
      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-full min-w-0 max-w-[calc(100%-2rem)] flex-col overflow-hidden sm:max-w-md">
          <DialogHeader className="shrink-0">
            <DialogTitle>Install Application</DialogTitle>
            <DialogDescription>
              {isSelectedOpenclaw
                ? "Install OpenClaw on this website."
                : "Install an application on this website."}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto py-2">
            <div className="space-y-2">
              <Label>Application</Label>
              <Select items={installableSelectItems} value={selectedAppKey} onValueChange={setSelectedAppKey}>
                <SelectTrigger className="w-full min-w-0"><SelectValue placeholder="Select app" /></SelectTrigger>
                <SelectContent>
                  {installableSelectItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Domain</Label>
              <Select items={domainSelectItems} value={domainId} onValueChange={setDomainId}>
                <SelectTrigger className="w-full min-w-0"><SelectValue placeholder="Select domain" /></SelectTrigger>
                <SelectContent>
                  {domainSelectItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {isSelectedOpenclaw ? (
              <div className="rounded-md border border-primary/25 bg-primary/5 p-3 text-xs text-muted-foreground">
                OpenClaw is a gateway app — no admin account is required. After install, manage it from the OpenClaw tab.
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Admin Username</Label>
                  <Input value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} placeholder="admin" />
                </div>
                <div className="space-y-2">
                  <Label>Admin Password</Label>
                  <Input type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} placeholder="••••••••" />
                </div>
                <div className="space-y-2">
                  <Label>Admin Email</Label>
                  <Input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="admin@example.com" />
                </div>
              </>
            )}
            {!isSelectedOpenclaw && (
              <div className="space-y-2">
                <Label>Install Path (optional)</Label>
                <Input value={installPath} onChange={(e) => setInstallPath(e.target.value)} placeholder="Leave empty for root" />
                <p className="text-xs text-muted-foreground">e.g. &quot;blog&quot; for /blog/</p>
              </div>
            )}
          </div>
          <DialogFooter className="shrink-0">
            <Button variant="outline" size="sm" onClick={() => setInstallOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleInstall} disabled={installing || !selectedAppKey || (!isSelectedOpenclaw && (!adminUsername || !adminPassword || !adminEmail))}>
              {installing && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Install
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
