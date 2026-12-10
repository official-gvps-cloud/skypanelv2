import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import {
  Loader2,
  RefreshCw,
  Trash2,
  Plus,
  Server,
  Zap,
  FileText,
  Pencil,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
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
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

interface PersistentApp {
  id: string;
  appKind?: string;
  command: string;
  startMode: "automatic" | "manual";
  workingDirectory?: string;
  nodeVersion?: string;
  proxyDetails?: { path: string; port: number; allowWebSocketUpgrade?: boolean };
  status?: string;
}

interface RuntimeTabProps {
  subscriptionId: string;
}

/** Runtime choices offered by the Enhance panel's "Launch worker process" dialog. */
const RUNTIME_OPTIONS = [
  { value: "nodejs", label: "Node.js" },
  { value: "generic", label: "Custom" },
  { value: "laravel", label: "Laravel" },
  { value: "php", label: "PHP" },
] as const;

/** Display labels for every PersistentAppKind Enhance can return. */
const RUNTIME_LABELS: Record<string, string> = {
  generic: "Custom",
  openclaw: "OpenClaw",
  nodejs: "Node.js",
  django: "Django",
  tomcat: "Tomcat",
  laravel: "Laravel",
  php: "PHP",
};

function runtimeLabel(kind?: string): string {
  if (!kind) return "Custom";
  return RUNTIME_LABELS[kind] ?? kind;
}

function readPersistentApps(data: any): PersistentApp[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.apps)) return data.apps;
  return [];
}

function nodeVersionOptions(possibleVersions: string[], installedVersions: string[]) {
  return [...new Set(["default", "stable", ...installedVersions, ...possibleVersions])];
}

const EMPTY_DIALOG = {
  runtimeKind: "nodejs",
  command: "",
  startMode: "automatic" as "automatic" | "manual",
  nodeVersion: "default",
  workingDirectory: "",
  proxyPath: "",
  proxyPort: "",
  proxyWebSocket: false,
};

export default function RuntimeTab({ subscriptionId }: RuntimeTabProps) {
  const [apps, setApps] = useState<PersistentApp[]>([]);
  const [possibleNodeVersions, setPossibleNodeVersions] = useState<string[]>([]);
  const [installedNodeVersions, setInstalledNodeVersions] = useState<string[]>([]);
  const [selectedNodeVersion, setSelectedNodeVersion] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<PersistentApp | null>(null);
  const [runtimeKind, setRuntimeKind] = useState<string>(EMPTY_DIALOG.runtimeKind);
  const [command, setCommand] = useState(EMPTY_DIALOG.command);
  const [startMode, setStartMode] = useState<"automatic" | "manual">(EMPTY_DIALOG.startMode);
  const [dialogNodeVersion, setDialogNodeVersion] = useState(EMPTY_DIALOG.nodeVersion);
  const [workingDirectory, setWorkingDirectory] = useState("");
  const [proxyPath, setProxyPath] = useState("");
  const [proxyPort, setProxyPort] = useState("");
  const [proxyWebSocket, setProxyWebSocket] = useState(false);
  const [saving, setSaving] = useState(false);
  const [nodeAction, setNodeAction] = useState<string | null>(null);

  const [logOpen, setLogOpen] = useState(false);
  const [logAppName, setLogAppName] = useState("");
  const [logContent, setLogContent] = useState("");
  const [logLoading, setLogLoading] = useState(false);

  const showNodeVersion = runtimeKind === "nodejs" || Boolean(editingApp?.nodeVersion);

  const loadData = useCallback(async () => {
    if (!subscriptionId) return;
    setRefreshing(true);
    setError(null);
    try {
      const [appData, possibleData, installedData] = await Promise.all([
        apiClient.get<PersistentApp[] | { items?: PersistentApp[]; apps?: PersistentApp[] }>(`/hosting/node/${subscriptionId}/persistent-apps`),
        apiClient.get<{ versions?: string[] }>(`/hosting/node/${subscriptionId}/node/possible-versions`).catch(() => ({ versions: [] })),
        apiClient.get<{ versions?: string[] }>(`/hosting/node/${subscriptionId}/node/versions`).catch(() => ({ versions: [] })),
      ]);
      setApps(readPersistentApps(appData));
      setPossibleNodeVersions(possibleData.versions ?? []);
      setInstalledNodeVersions(installedData.versions ?? []);
      setSelectedNodeVersion((prev) => prev || possibleData.versions?.[0] || installedData.versions?.[0] || "");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load worker processes";
      setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [subscriptionId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const resetDialog = () => {
    setEditingApp(null);
    setRuntimeKind(EMPTY_DIALOG.runtimeKind);
    setCommand(EMPTY_DIALOG.command);
    setStartMode(EMPTY_DIALOG.startMode);
    setDialogNodeVersion(EMPTY_DIALOG.nodeVersion);
    setWorkingDirectory(EMPTY_DIALOG.workingDirectory);
    setProxyPath(EMPTY_DIALOG.proxyPath);
    setProxyPort(EMPTY_DIALOG.proxyPort);
    setProxyWebSocket(EMPTY_DIALOG.proxyWebSocket);
  };

  const openCreateDialog = () => {
    resetDialog();
    setDialogOpen(true);
  };

  const openEditDialog = (app: PersistentApp) => {
    setEditingApp(app);
    setRuntimeKind(app.appKind ?? "generic");
    setCommand(app.command ?? "");
    setStartMode(app.startMode ?? "automatic");
    setDialogNodeVersion(app.nodeVersion ?? "default");
    setWorkingDirectory(app.workingDirectory ?? "");
    setProxyPath(app.proxyDetails?.path ?? "");
    setProxyPort(app.proxyDetails?.port ? String(app.proxyDetails.port) : "");
    setProxyWebSocket(app.proxyDetails?.allowWebSocketUpgrade === true);
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!subscriptionId) return;
    if (!command.trim()) { toast.error("Command is required"); return; }
    setSaving(true);
    try {
      const body: Record<string, any> = {
        command: command.trim(),
        startMode,
      };
      if (!editingApp) body.appKind = runtimeKind;
      if (showNodeVersion) body.nodeVersion = dialogNodeVersion;
      if (workingDirectory.trim()) body.workingDirectory = workingDirectory.trim();
      if (proxyPath.trim() && proxyPort.trim()) {
        body.proxyDetails = { path: proxyPath.trim(), port: Number(proxyPort), allowWebSocketUpgrade: proxyWebSocket };
      }
      const work = editingApp
        ? apiClient.patch(`/hosting/node/${subscriptionId}/persistent-apps/${editingApp.id}`, body)
        : apiClient.post(`/hosting/node/${subscriptionId}/persistent-apps`, body);
      toast.promise(work, {
        loading: editingApp ? "Updating worker process…" : "Launching worker process…",
        success: editingApp ? "Worker process updated" : "Worker process launched",
        error: (e: any) => e?.message || (editingApp ? "Failed to update worker process" : "Failed to launch worker process"),
      });
      await work;
      setDialogOpen(false);
      resetDialog();
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setSaving(false);
    }
  };

  const handleInstallNvm = async () => {
    if (!subscriptionId) return;
    setNodeAction("nvm");
    try {
      const work = apiClient.post(`/hosting/node/${subscriptionId}/nvm`);
      toast.promise(work, {
        loading: "Installing Node.js runtime…",
        success: "Node.js runtime installed",
        error: (e: any) => e?.message || "Failed to install Node.js runtime",
      });
      await work;
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setNodeAction(null);
    }
  };

  const handleInstallNodeVersion = async () => {
    if (!subscriptionId || !selectedNodeVersion) return;
    setNodeAction("install-version");
    try {
      const work = apiClient.post(`/hosting/node/${subscriptionId}/node/versions`, { version: selectedNodeVersion });
      toast.promise(work, {
        loading: `Installing Node.js ${selectedNodeVersion}…`,
        success: `Node.js ${selectedNodeVersion} installed`,
        error: (e: any) => e?.message || "Failed to install Node.js version",
      });
      await work;
      await loadData();
    } catch {
      // error already toasted by promise helper
    } finally {
      setNodeAction(null);
    }
  };

  const handleSetDefaultNodeVersion = async () => {
    if (!subscriptionId || !selectedNodeVersion) return;
    setNodeAction("default-version");
    try {
      await apiClient.put(`/hosting/node/${subscriptionId}/node/versions/default`, { version: selectedNodeVersion });
      toast.short(`Default Node.js version set to ${selectedNodeVersion}`);
      await loadData();
    } catch (err) {
      toast.errorDescribed("Failed to set default Node.js version", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setNodeAction(null);
    }
  };

  const handleDelete = async (appId: string, appName: string) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete worker process "${appName || appId}"?`)) return;
    setActionLoading(appId);
    try {
      await apiClient.delete(`/hosting/node/${subscriptionId}/persistent-apps/${appId}`);
      toast.short("Worker process deleted");
      await loadData();
    } catch (err) {
      toast.errorDescribed("Failed to delete worker process", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setActionLoading(null);
    }
  };

  const handleViewLog = async (appId: string, appName: string) => {
    if (!subscriptionId) return;
    setLogAppName(appName || appId);
    setLogOpen(true);
    setLogLoading(true);
    setLogContent("");
    try {
      const data = await apiClient.get<string>(`/hosting/node/${subscriptionId}/persistent-apps/${appId}/log`);
      setLogContent(typeof data === "string" ? data : JSON.stringify(data, null, 2));
    } catch (err) {
      setLogContent(err instanceof Error ? err.message : "Failed to load log");
    } finally {
      setLogLoading(false);
    }
  };

  if (loading) {
    return (
      <TerminalPanel title="Runtime" prompt="$">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading worker processes...</span>
        </div>
      </TerminalPanel>
    );
  }

  if (error) {
    return (
      <TerminalPanel title="Runtime" prompt="$">
        <div className="px-6 py-8 text-center">
          <p className="text-sm text-muted-foreground mb-3">{error}</p>
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="h-3 w-3 mr-1.5" />Retry
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  return (
    <div className="space-y-6">
      <TerminalPanel title="Node.js Runtime" prompt="$">
        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
            <Zap className="h-3.5 w-3.5 text-primary" />
            Install NVM, manage Node.js versions, and choose the default runtime.
          </p>
        </div>
        <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-[1fr_auto]">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {installedNodeVersions.length === 0 ? (
                <Badge variant="outline">No installed versions detected</Badge>
              ) : (
                installedNodeVersions.map((version) => <Badge key={version} variant="secondary">{version}</Badge>)
              )}
            </div>
            <div className="max-w-sm">
              <Select value={selectedNodeVersion} onValueChange={setSelectedNodeVersion}>
                <SelectTrigger><SelectValue placeholder="Select a Node.js version" /></SelectTrigger>
                <SelectContent>
                  {[...new Set([...possibleNodeVersions, ...installedNodeVersions])].map((version) => (
                    <SelectItem key={version} value={version}>{version}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-wrap items-start gap-2 md:justify-end">
            <Button variant="outline" size="sm" onClick={handleInstallNvm} disabled={nodeAction !== null}>
              {nodeAction === "nvm" && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Install NVM
            </Button>
            <Button variant="outline" size="sm" onClick={handleInstallNodeVersion} disabled={!selectedNodeVersion || nodeAction !== null}>
              {nodeAction === "install-version" && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Install Version
            </Button>
            <Button size="sm" onClick={handleSetDefaultNodeVersion} disabled={!selectedNodeVersion || nodeAction !== null}>
              {nodeAction === "default-version" && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}Set Default
            </Button>
          </div>
        </div>
      </TerminalPanel>

      <TerminalPanel title="Worker Processes" prompt="$">
        <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
            <Zap className="h-3.5 w-3.5 text-primary" />
            Launch and manage background worker processes — Node.js, PHP, Laravel, or custom commands.
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadData} disabled={refreshing}>
              <RefreshCw className={cn("h-3 w-3 mr-1.5", refreshing && "animate-spin")} />Refresh
            </Button>
            <Button size="sm" onClick={openCreateDialog}>
              <Plus className="h-4 w-4 mr-1" />Launch Worker
            </Button>
          </div>
        </div>
        <div className="p-4 sm:p-5">
          {apps.length === 0 ? (
            <div className="text-center py-8">
              <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
                <Server className="size-5 text-primary" />
              </IconStack>
              <p className="text-sm text-muted-foreground">No worker processes configured.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Runtime</TableHead>
                  <TableHead>Command</TableHead>
                  <TableHead>Start Mode</TableHead>
                  <TableHead>Node Version</TableHead>
                  <TableHead>Proxy</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {apps.map((app) => (
                  <TableRow key={app.id}>
                    <TableCell>
                      <Badge variant="secondary">{runtimeLabel(app.appKind)}</Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs max-w-[300px] truncate">{app.command}</TableCell>
                    <TableCell>
                      <Badge variant={app.startMode === "automatic" ? "default" : "secondary"}>{app.startMode}</Badge>
                    </TableCell>
                    <TableCell>{app.nodeVersion || "—"}</TableCell>
                    <TableCell>
                      {app.proxyDetails
                        ? `${app.proxyDetails.path}:${app.proxyDetails.port}${app.proxyDetails.allowWebSocketUpgrade ? " · ws" : ""}`
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => openEditDialog(app)} title="Edit">
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleViewLog(app.id, app.command)} title="View log">
                          <FileText className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(app.id, app.command)}
                          disabled={actionLoading === app.id}
                          className="text-destructive hover:text-destructive"
                          title="Delete"
                        >
                          {actionLoading === app.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </TerminalPanel>

      {/* Launch / Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetDialog(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingApp ? "Edit worker process" : "Launch worker process"}</DialogTitle>
            <DialogDescription>
              {editingApp
                ? "Update this worker process. The runtime cannot be changed after creation."
                : "Start a background process that Enhance keeps running and can proxy from the web server."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Runtime</Label>
              {editingApp ? (
                <div className="flex h-9 items-center">
                  <Badge variant="secondary">{runtimeLabel(editingApp.appKind)}</Badge>
                </div>
              ) : (
                <Tabs value={runtimeKind} onValueChange={setRuntimeKind}>
                  <TabsList className="grid w-full grid-cols-4">
                    {RUNTIME_OPTIONS.map((option) => (
                      <TabsTrigger key={option.value} value={option.value}>{option.label}</TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="persistent-command">Command</Label>
              <Input
                id="persistent-command"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={runtimeKind === "php" ? "php artisan serve" : runtimeKind === "laravel" ? "php artisan octane:start" : "node server.js"}
              />
            </div>
            <div className="space-y-2">
              <Label>Start Mode</Label>
              <Select value={startMode} onValueChange={(v) => setStartMode(v as "automatic" | "manual")}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="automatic">Automatic (Production)</SelectItem>
                  <SelectItem value="manual">Manual (Development)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Automatic starts the process on boot and restarts it if it fails; Manual is started by hand.
              </p>
            </div>
            {showNodeVersion && (
              <div className="space-y-2">
                <Label>Node Version</Label>
                <Select value={dialogNodeVersion} onValueChange={setDialogNodeVersion}>
                  <SelectTrigger><SelectValue placeholder="Select Node.js version" /></SelectTrigger>
                  <SelectContent>
                    {nodeVersionOptions(possibleNodeVersions, installedNodeVersions).map((version) => (
                      <SelectItem key={version} value={version}>
                        {version === "default" ? "Default" : version === "stable" ? "Stable" : version}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Enhance accepts default, stable, or a specific NVM-installed Node.js version.
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="persistent-working-dir">Working Directory (optional)</Label>
              <Input id="persistent-working-dir" value={workingDirectory} onChange={(e) => setWorkingDirectory(e.target.value)} placeholder="/app" />
            </div>
            <div className="space-y-2">
              <Label>HTTP Proxy (optional)</Label>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-2">
                  <Label htmlFor="persistent-proxy-path" className="text-xs text-muted-foreground">Path</Label>
                  <Input id="persistent-proxy-path" value={proxyPath} onChange={(e) => setProxyPath(e.target.value)} placeholder="/api" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="persistent-proxy-port" className="text-xs text-muted-foreground">Port</Label>
                  <Input id="persistent-proxy-port" value={proxyPort} onChange={(e) => setProxyPort(e.target.value)} placeholder="3000" />
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <Checkbox
                  id="persistent-proxy-websocket"
                  checked={proxyWebSocket}
                  onCheckedChange={(checked) => setProxyWebSocket(checked === true)}
                />
                <Label htmlFor="persistent-proxy-websocket" className="text-sm font-normal cursor-pointer">
                  Allow WebSocket upgrade
                </Label>
              </div>
              <p className="text-xs text-muted-foreground">
                Proxy web-server requests to your app. Both path and port are required to enable the proxy.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleSubmit} disabled={saving || !command.trim()}>
              {saving && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
              {editingApp ? "Save Changes" : "Launch"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Log Dialog */}
      <Dialog open={logOpen} onOpenChange={setLogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Log: {logAppName}</DialogTitle>
            <DialogDescription>Worker process output log.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[400px] overflow-auto rounded-md bg-muted p-4">
            {logLoading ? (
              <div className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span className="text-sm text-muted-foreground">Loading log...</span>
              </div>
            ) : (
              <pre className="text-xs font-mono whitespace-pre-wrap break-all">{logContent || "No log output available."}</pre>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setLogOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
