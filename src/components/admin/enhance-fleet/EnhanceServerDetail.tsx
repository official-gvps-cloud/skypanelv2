import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import {
  enhanceFleetKeys,
  enhanceRoleState,
  useEnhanceServer,
  useEnhanceServerRoles,
  useEnhanceServerWebserverKind,
  useEnhanceServerModSecStatus,
  useEnhanceServerModSecConf,
  useEnhanceServerOwasp,
  useEnhanceServerSpamWhitelist,
  useEnhanceServerSmtpRateLimit,
  useEnhanceServerWebsiteRateLimit,
  useEnhanceServerPackages,
  useEnhanceServerHistoricStats,
  useEnhanceServerLiveStats,
} from "@/hooks/useEnhanceFleetAdmin";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ArrowLeft, Loader2, Power, ShieldCheck, X, LayoutDashboard, UserCog, GlobeLock, ShieldAlert, MailWarning, Package, BarChart3 } from "lucide-react";
import {
  AreaChart, Area, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from "recharts";

const WEBSERVER_KINDS = ["liteSpeed", "openLiteSpeed", "apache", "nginx", "dummyWebServer"] as const;
const KNOWN_ROLES = ["application", "backup", "database", "dns", "email", "postgresql"] as const;

interface EnhanceServerDetailProps {
  serverId: string;
  onBack: () => void;
}

export function EnhanceServerDetail({ serverId, onBack }: EnhanceServerDetailProps) {
  const { data: server, isLoading } = useEnhanceServer(serverId);
  const queryClient = useQueryClient();
  const [acting, setActing] = useState<string | null>(null);

  const invalidate = (key: unknown[]) => queryClient.invalidateQueries({ queryKey: key as any });

  const withAction = async (key: string, work: () => Promise<void>, successMsg: string, refreshKeys: unknown[][] = []) => {
    setActing(key);
    try {
      await work();
      toast.short(successMsg);
      await Promise.all(refreshKeys.map(invalidate));
    } catch (error: any) {
      toast.errorDescribed(`Failed: ${successMsg}`, error?.message || "Unknown error");
    } finally {
      setActing(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!server) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h3 className="text-lg font-semibold">Server not found</h3>
            <p className="text-sm text-muted-foreground">
              This node could not be loaded from Enhance. It may have been removed or the API is unreachable.
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={onBack}>
          Back to fleet
        </Button>
      </div>
    );
  }

  // Detail API: roles are { state }; list API: plain strings — always normalize for React children.
  const roleEntries = Object.entries(server.roles || {})
    .map(([role, raw]) => ({ role, state: enhanceRoleState(raw) }))
    .filter(
      (entry): entry is { role: string; state: string } =>
        entry.state != null && entry.state !== "notInstalled",
    );
  const ips: Array<{ ip: string; isPrimary?: boolean }> = server.ips || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h3 className="text-lg font-semibold">{server.friendlyName || server.hostname}</h3>
            <p className="text-sm text-muted-foreground font-mono">{server.hostname}</p>
          </div>
          {server.isDecommissioned && <Badge variant="destructive">Decommissioned</Badge>}
          {server.isControlPanel && <Badge variant="secondary">Control Panel</Badge>}
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={acting === "reboot"}>
                {acting === "reboot" ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Power className="h-4 w-4 mr-1" />}
                Reboot
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() =>
                  withAction(
                    "reboot",
                    () => apiClient.post(`/admin/enhance/servers/${serverId}/status`, { action: "gracefulReboot" }),
                    "Graceful reboot requested",
                    [[...enhanceFleetKeys.status(serverId)]],
                  )
                }
              >
                Graceful reboot
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  withAction(
                    "reboot",
                    () => apiClient.post(`/admin/enhance/servers/${serverId}/status`, { action: "forceReboot" }),
                    "Forced reboot requested",
                    [[...enhanceFleetKeys.status(serverId)]],
                  )
                }
              >
                Force reboot
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {!server.isDecommissioned && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm" disabled={acting === "decommission"}>
                  Decommission
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Decommission this server?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Marks the server decommissioned, removing it from status checks and blocking new website
                    placement. Existing websites can then be migrated off it via backups. This does not delete
                    the server record.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() =>
                      withAction(
                        "decommission",
                        () => apiClient.post(`/admin/enhance/servers/${serverId}/decommission`),
                        "Server marked decommissioned",
                        [[...enhanceFleetKeys.server(serverId)]],
                      )
                    }
                  >
                    Decommission
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(7)}>
          <TabsTrigger value="overview">
            <LayoutDashboard className="mr-1.5 size-4" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="roles">
            <UserCog className="mr-1.5 size-4" />
            Roles
          </TabsTrigger>
          <TabsTrigger value="webserver">
            <GlobeLock className="mr-1.5 size-4" />
            Web Server
          </TabsTrigger>
          <TabsTrigger value="security">
            <ShieldAlert className="mr-1.5 size-4" />
            Security
          </TabsTrigger>
          <TabsTrigger value="spam">
            <MailWarning className="mr-1.5 size-4" />
            Spam &amp; SMTP
          </TabsTrigger>
          <TabsTrigger value="packages">
            <Package className="mr-1.5 size-4" />
            Packages
          </TabsTrigger>
          <TabsTrigger value="stats">
            <BarChart3 className="mr-1.5 size-4" />
            Stats
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <Card className="border-l-2 border-l-primary/40">
            <CardContent className="pt-6 space-y-3">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-sm text-muted-foreground">Group</p>
                  <p className="font-mono text-sm">{server.groupId || "—"}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Created</p>
                  <p className="text-sm">{server.createdAt ? new Date(server.createdAt).toLocaleString() : "—"}</p>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Update Required</p>
                  <Badge variant={server.updateRequired ? "destructive" : "secondary"}>
                    {server.updateRequired ? "Yes" : "No"}
                  </Badge>
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-1">IP Addresses</p>
                <div className="flex flex-wrap gap-1.5">
                  {ips.length === 0 && <span className="text-xs text-muted-foreground">None reported</span>}
                  {ips.map((ip) => (
                    <Badge key={ip.ip} variant={ip.isPrimary ? "default" : "outline"} className="font-mono text-xs">
                      {ip.ip}{ip.isPrimary ? " (primary)" : ""}
                    </Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground mb-1">Roles</p>
                <div className="flex flex-wrap gap-1.5">
                  {roleEntries.length === 0 && <span className="text-xs text-muted-foreground">No roles installed</span>}
                  {roleEntries.map(({ role, state }) => (
                    <Badge key={role} variant={state === "enabled" ? "default" : "secondary"} className="text-xs">
                      {role}: {state}
                    </Badge>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="roles">
          <RolesTab serverId={serverId} acting={acting} withAction={withAction} />
        </TabsContent>

        <TabsContent value="webserver">
          <WebserverTab serverId={serverId} acting={acting} withAction={withAction} />
        </TabsContent>

        <TabsContent value="security">
          <SecurityTab serverId={serverId} acting={acting} withAction={withAction} />
        </TabsContent>

        <TabsContent value="spam">
          <SpamTab serverId={serverId} acting={acting} withAction={withAction} />
        </TabsContent>

        <TabsContent value="packages">
          <PackagesTab serverId={serverId} acting={acting} withAction={withAction} />
        </TabsContent>

        <TabsContent value="stats">
          <StatsTab serverId={serverId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

type WithAction = (key: string, work: () => Promise<void>, successMsg: string, refreshKeys?: unknown[][]) => Promise<void>;

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------
function RolesTab({ serverId, acting, withAction }: { serverId: string; acting: string | null; withAction: WithAction }) {
  const { data, isLoading } = useEnhanceServerRoles(serverId);
  const installed: Record<string, any> = data || {};

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="text-base">Server Roles</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <div className="space-y-2">
            {KNOWN_ROLES.map((role) => {
              const info = installed[role];
              const isInstalled = !!info;
              const enabled = info?.state === "enabled";
              const key = `role:${role}`;
              return (
                <div key={role} className="flex items-center justify-between rounded-md border px-3 py-2">
                  <div>
                    <span className="font-medium text-sm capitalize">{role}</span>
                    <Badge variant={isInstalled ? (enabled ? "default" : "secondary") : "outline"} className="ml-2 text-xs">
                      {isInstalled ? info.state : "not installed"}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isInstalled ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={acting === key}
                        onClick={() =>
                          withAction(key, () => apiClient.put(`/admin/enhance/servers/${serverId}/roles/${role}`, {}), `Installed ${role} role`, [
                            [...enhanceFleetKeys.roles(serverId)],
                          ])
                        }
                      >
                        Install
                      </Button>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={acting === key}
                          onClick={() =>
                            withAction(
                              key,
                              () => apiClient.patch(`/admin/enhance/servers/${serverId}/roles/${role}`, { state: enabled ? "disabled" : "enabled" }),
                              `${enabled ? "Disabled" : "Enabled"} ${role} role`,
                              [[...enhanceFleetKeys.roles(serverId)]],
                            )
                          }
                        >
                          {enabled ? "Disable" : "Enable"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          disabled={acting === key}
                          onClick={() =>
                            withAction(
                              key,
                              () => apiClient.delete(`/admin/enhance/servers/${serverId}/roles/${role}`),
                              `Uninstalled ${role} role`,
                              [[...enhanceFleetKeys.roles(serverId)]],
                            )
                          }
                        >
                          Uninstall
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Web server kind
// ---------------------------------------------------------------------------
function WebserverTab({ serverId, acting, withAction }: { serverId: string; acting: string | null; withAction: WithAction }) {
  const { data, isLoading } = useEnhanceServerWebserverKind(serverId);
  const [kind, setKind] = useState<string | null>(null);
  const current = kind ?? data?.webserverKind ?? WEBSERVER_KINDS[0];

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader>
        <CardTitle className="text-base">Web Server</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <>
            <div className="flex items-end gap-2">
              <div className="w-56 space-y-1">
                <Label className="text-xs">Web server kind</Label>
                <Select value={current} onValueChange={setKind}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {WEBSERVER_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>{k}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                disabled={acting === "webserver" || current === data?.webserverKind}
                onClick={() =>
                  withAction(
                    "webserver",
                    () => apiClient.put(`/admin/enhance/servers/${serverId}/webserver`, { webserverKind: current }),
                    `Web server kind set to ${current}`,
                    [[...enhanceFleetKeys.webserver(serverId)]],
                  )
                }
              >
                {acting === "webserver" && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Save
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Changing the web server kind rebuilds application containers if required and may take a while.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Security: ModSecurity + custom conf + OWASP
// ---------------------------------------------------------------------------
function SecurityTab({ serverId, acting, withAction }: { serverId: string; acting: string | null; withAction: WithAction }) {
  const { data: modsec, isLoading: modsecLoading } = useEnhanceServerModSecStatus(serverId);
  const { data: modsecConf, isLoading: confLoading } = useEnhanceServerModSecConf(serverId);
  const { data: owasp, isLoading: owaspLoading } = useEnhanceServerOwasp(serverId);
  const [confDraft, setConfDraft] = useState<string | null>(null);
  const confValue = confDraft ?? modsecConf ?? "";

  return (
    <div className="space-y-4">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" /> ModSecurity
          </CardTitle>
        </CardHeader>
        <CardContent>
          {modsecLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <div className="flex items-center gap-3">
              <Switch
                checked={!!modsec?.enabled}
                disabled={acting === "modsec"}
                onCheckedChange={(checked) =>
                  withAction(
                    "modsec",
                    () => apiClient.put(`/admin/enhance/servers/${serverId}/modsec-status`, { enabled: checked }),
                    `ModSecurity ${checked ? "enabled" : "disabled"} by default for new websites on this server`,
                    [[...enhanceFleetKeys.modsecStatus(serverId)]],
                  )
                }
              />
              <span className="text-sm text-muted-foreground">
                {modsec?.enabled ? "Enabled by default for new websites" : "Disabled by default"}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base">Custom Config</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {confLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <>
              <div className="space-y-1">
                <Label className="text-xs">ModSecurity custom configuration</Label>
                <Textarea
                  value={confValue}
                  onChange={(e) => setConfDraft(e.target.value)}
                  placeholder="# Custom ModSecurity directives…"
                  className="min-h-40 font-mono text-xs"
                  spellCheck={false}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={acting === "modsec-conf" || confDraft === null}
                  onClick={() =>
                    withAction(
                      "modsec-conf",
                      () => apiClient.put(`/admin/enhance/servers/${serverId}/modsec-conf`, { conf: confValue }),
                      "ModSecurity custom config saved",
                      [[...enhanceFleetKeys.modsecConf(serverId)]],
                    ).then(() => setConfDraft(null))
                  }
                >
                  {acting === "modsec-conf" && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={acting === "modsec-conf-reset"}
                  onClick={() =>
                    withAction(
                      "modsec-conf-reset",
                      () => apiClient.delete(`/admin/enhance/servers/${serverId}/modsec-conf`),
                      "ModSecurity config reset to default",
                      [[...enhanceFleetKeys.modsecConf(serverId)]],
                    ).then(() => setConfDraft(null))
                  }
                >
                  {acting === "modsec-conf-reset" && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                  Reset to default
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Saves server-wide custom ModSecurity rules. Reset removes the override and restores Enhance defaults.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base">OWASP Core Rule Set</CardTitle>
        </CardHeader>
        <CardContent>
          {owaspLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <div className="flex items-center justify-between">
              <div className="text-sm">
                <p>Current: <span className="font-mono">{owasp?.current || "—"}</span></p>
                <p className="text-muted-foreground">Available: <span className="font-mono">{owasp?.available || "—"}</span></p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={acting === "owasp" || (!!owasp && owasp.current === owasp.available)}
                onClick={() =>
                  withAction(
                    "owasp",
                    () => apiClient.post(`/admin/enhance/servers/${serverId}/owasp`),
                    "OWASP rules updated",
                    [[...enhanceFleetKeys.owasp(serverId)]],
                  )
                }
              >
                {acting === "owasp" && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Update Rules
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Spam / SMTP
// ---------------------------------------------------------------------------
function SpamTab({ serverId, acting, withAction }: { serverId: string; acting: string | null; withAction: WithAction }) {
  const { data: whitelist, isLoading: whitelistLoading } = useEnhanceServerSpamWhitelist(serverId);
  const { data: smtpLimit, isLoading: smtpLoading } = useEnhanceServerSmtpRateLimit(serverId);
  const { data: siteLimit, isLoading: siteLoading } = useEnhanceServerWebsiteRateLimit(serverId);
  const [newIp, setNewIp] = useState("");
  const [smtpValue, setSmtpValue] = useState<string | null>(null);
  const [siteValue, setSiteValue] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader><CardTitle className="text-base">Spam IP Whitelist</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {whitelistLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {(whitelist || []).length === 0 && <span className="text-xs text-muted-foreground">No whitelisted IPs</span>}
              {(whitelist || []).map((ip) => (
                <Badge key={ip} variant="outline" className="gap-1 font-mono text-xs">
                  {ip}
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-destructive"
                    disabled={acting === `whitelist:${ip}`}
                    onClick={() =>
                      withAction(
                        `whitelist:${ip}`,
                        () => apiClient.delete(`/admin/enhance/servers/${serverId}/spam/ip-whitelist`, { ip }),
                        `Removed ${ip} from whitelist`,
                        [[...enhanceFleetKeys.spamWhitelist(serverId)]],
                      )
                    }
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2">
            <Input value={newIp} onChange={(e) => setNewIp(e.target.value)} placeholder="1.2.3.4" className="h-9 max-w-xs" />
            <Button
              size="sm"
              disabled={!newIp.trim() || acting === "whitelist:add"}
              onClick={() =>
                withAction(
                  "whitelist:add",
                  () => apiClient.post(`/admin/enhance/servers/${serverId}/spam/ip-whitelist`, { ip: newIp.trim() }),
                  `Added ${newIp.trim()} to whitelist`,
                  [[...enhanceFleetKeys.spamWhitelist(serverId)]],
                ).then(() => setNewIp(""))
              }
            >
              Add
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader><CardTitle className="text-base">Rate Limits (per hour)</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <Label className="text-xs">SMTP sends</Label>
              <Input
                type="number"
                min={0}
                className="h-9 w-40"
                disabled={smtpLoading}
                value={smtpValue ?? (smtpLoading ? "" : String(smtpLimit ?? ""))}
                onChange={(e) => setSmtpValue(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              disabled={acting === "smtp-limit" || smtpValue === null}
              onClick={() =>
                withAction(
                  "smtp-limit",
                  () => apiClient.put(`/admin/enhance/servers/${serverId}/spam/smtp-rate-limit`, { value: Number(smtpValue) }),
                  "SMTP rate limit saved",
                  [[...enhanceFleetKeys.smtpRateLimit(serverId)]],
                )
              }
            >
              Save
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Website-generated mail (blank = unlimited)</Label>
              <Input
                type="number"
                min={0}
                className="h-9 w-40"
                disabled={siteLoading}
                value={siteValue ?? (siteLoading ? "" : String(siteLimit ?? ""))}
                onChange={(e) => setSiteValue(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              disabled={acting === "site-limit" || siteValue === null}
              onClick={() =>
                withAction(
                  "site-limit",
                  () =>
                    apiClient.put(`/admin/enhance/servers/${serverId}/spam/website-rate-limit`, {
                      value: siteValue.trim() === "" ? null : Number(siteValue),
                    }),
                  "Website mail rate limit saved",
                  [[...enhanceFleetKeys.websiteRateLimit(serverId)]],
                )
              }
            >
              Save
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------
function PackagesTab({ serverId, acting, withAction }: { serverId: string; acting: string | null; withAction: WithAction }) {
  const { data, isLoading } = useEnhanceServerPackages(serverId);
  const packages: Record<string, { version?: string }> = data?.packages || data || {};
  const entries = Object.entries(packages).filter(([, v]) => v && typeof v === "object");

  return (
    <Card className="border-l-2 border-l-primary/40">
      <CardHeader><CardTitle className="text-base">Upgradable System Packages</CardTitle></CardHeader>
      <CardContent>
        {isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">All tracked packages (appcd, git) are up to date.</p>
        ) : (
          <div className="space-y-2">
            {entries.map(([name, info]) => (
              <div key={name} className="flex items-center justify-between rounded-md border px-3 py-2">
                <div>
                  <span className="font-medium text-sm">{name}</span>
                  <span className="ml-2 text-xs text-muted-foreground font-mono">latest: {info.version || "?"}</span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={acting === `pkg:${name}`}
                  onClick={() =>
                    withAction(
                      `pkg:${name}`,
                      () => apiClient.put(`/admin/enhance/servers/${serverId}/packages`, { name }),
                      `Updated ${name}`,
                      [[...enhanceFleetKeys.packages(serverId)]],
                    )
                  }
                >
                  {acting === `pkg:${name}` ? <Loader2 className="h-4 w-4 animate-spin" /> : "Update"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Stats: historic chart (recharts, same library as BillingOverview) + live snapshot
// ---------------------------------------------------------------------------

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

function spaceUsagePercent(usage?: { total: number; used: number } | null): number | null {
  if (!usage || !(usage.total > 0) || !Number.isFinite(usage.used)) return null;
  return (usage.used / usage.total) * 100;
}

function finiteOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Format cumulative iowait seconds (OAS: elapsed since power-on) for the summary card. */
function formatIoWaitDuration(seconds: number): string {
  const s = Math.floor(seconds);
  if (s < 60) return `${s}s`;
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

function StatsTab({ serverId }: { serverId: string }) {
  const { data: historic, isLoading: historicLoading } = useEnhanceServerHistoricStats(serverId);
  const { data: live, isLoading: liveLoading } = useEnhanceServerLiveStats(serverId);

  const chartData = (historic?.items || []).map((entry) => ({
    time: entry.recordedAt
      ? new Date(entry.recordedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "—",
    load: finiteOrNull(entry.systemLoad),
    ioWait: finiteOrNull(entry.ioWait),
    ram: finiteOrNull(entry.ramUsage),
    swap: finiteOrNull(entry.swapUsage),
  }));

  const hasMemorySeries = chartData.some(
    (p) => (p.ram != null && p.ram > 0) || (p.swap != null && p.swap > 0),
  );

  const ramPct = spaceUsagePercent(live?.memory?.ram);
  const swapPct = spaceUsagePercent(live?.memory?.swap);
  const disks = live?.disk?.disks ?? [];
  const diskPercents = disks
    .map((d) => spaceUsagePercent(d.usage))
    .filter((p): p is number => p != null);
  const worstDiskPct = diskPercents.length > 0 ? Math.max(...diskPercents) : null;

  // Prefer latest historic sample (same units as the chart); fall back to live /iowait.
  let historicIoWait: number | null = null;
  for (let i = chartData.length - 1; i >= 0; i -= 1) {
    if (chartData[i].ioWait != null) {
      historicIoWait = chartData[i].ioWait;
      break;
    }
  }
  const liveIoWait = finiteOrNull(live?.iowait?.ioWait);
  const ioWaitSource: "historic" | "live" | null =
    historicIoWait != null ? "historic" : liveIoWait != null ? "live" : null;
  const ioWaitValue = ioWaitSource === "historic" ? historicIoWait : liveIoWait;
  const ioWaitIsCumulative =
    ioWaitSource === "live" && liveIoWait != null && liveIoWait >= 60;
  const ioWaitDisplay =
    ioWaitValue == null
      ? null
      : ioWaitIsCumulative
        ? formatIoWaitDuration(ioWaitValue)
        : ioWaitValue.toFixed(2);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Uptime</p>
            <p className="text-lg font-semibold">
              {liveLoading ? "…" : live?.uptime?.uptime != null ? `${Math.floor(live.uptime.uptime / 86400)}d` : "—"}
            </p>
          </CardContent>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Load (1m)</p>
            <p className="text-lg font-semibold">
              {liveLoading ? "…" : live?.load?.load != null ? Number(live.load.load).toFixed(2) : "—"}
            </p>
          </CardContent>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">I/O Wait</p>
            <p className="text-lg font-semibold">
              {liveLoading && historicLoading ? "…" : ioWaitDisplay ?? "—"}
            </p>
            {ioWaitIsCumulative && (
              <p className="text-xs text-muted-foreground">cumulative</p>
            )}
          </CardContent>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">RAM</p>
            <p className="text-lg font-semibold">
              {liveLoading ? "…" : ramPct != null ? `${ramPct.toFixed(1)}%` : "—"}
            </p>
            {live?.memory?.ram && (
              <p className="text-xs text-muted-foreground">
                {formatBytes(live.memory.ram.used)} / {formatBytes(live.memory.ram.total)}
              </p>
            )}
          </CardContent>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Swap</p>
            <p className="text-lg font-semibold">
              {liveLoading ? "…" : swapPct != null ? `${swapPct.toFixed(1)}%` : "—"}
            </p>
            {live?.memory?.swap && (
              <p className="text-xs text-muted-foreground">
                {formatBytes(live.memory.swap.used)} / {formatBytes(live.memory.swap.total)}
              </p>
            )}
          </CardContent>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Latency</p>
            <p className="text-lg font-semibold">
              {liveLoading
                ? "…"
                : live?.network?.latency !== undefined
                  ? `${live.network.latency}ms`
                  : "—"}
            </p>
            {live?.network?.packetLoss != null && (
              <p className="text-xs text-muted-foreground">
                Loss {Number(live.network.packetLoss).toFixed(2)}%
              </p>
            )}
          </CardContent>
        </Card>
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Disk</p>
            <p className="text-lg font-semibold">
              {liveLoading
                ? "…"
                : worstDiskPct != null
                  ? `${worstDiskPct.toFixed(1)}%`
                  : disks.length > 0
                    ? `${disks.length}`
                    : "—"}
            </p>
            {worstDiskPct != null && (
              <p className="text-xs text-muted-foreground">
                {disks.length} volume{disks.length === 1 ? "" : "s"} · peak used
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader><CardTitle className="text-base">System Load &amp; I/O Wait (last 24h)</CardTitle></CardHeader>
        <CardContent>
          {historicLoading ? (
            <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : chartData.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No historic stats recorded yet for this server.</p>
          ) : (
            <div style={{ width: "100%", height: 280 }}>
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 280 }}>
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorLoad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="colorIoWait" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--muted-foreground)" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="var(--muted-foreground)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
                  <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} width={40} />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="rounded-lg border bg-card p-3 shadow-sm text-xs space-y-1">
                            <div className="font-medium">{label}</div>
                            {payload.map((p) => (
                              <div key={p.dataKey as string}>
                                {p.name}: {p.value == null || !Number.isFinite(Number(p.value)) ? "—" : Number(p.value).toFixed(2)}
                              </div>
                            ))}
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area type="monotone" dataKey="load" name="Load" stroke="var(--primary)" fill="url(#colorLoad)" strokeWidth={2} connectNulls />
                  <Area type="monotone" dataKey="ioWait" name="I/O Wait" stroke="var(--muted-foreground)" fill="url(#colorIoWait)" strokeWidth={1.5} connectNulls />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      {chartData.length > 0 && (
        <Card className="border-l-2 border-l-primary/40">
          <CardHeader><CardTitle className="text-base">RAM &amp; Swap Usage (%)</CardTitle></CardHeader>
          <CardContent>
            {!hasMemorySeries ? (
              <p className="text-sm text-muted-foreground py-8 text-center">
                No historic RAM/swap samples for this range. Live usage is shown in the summary cards above.
              </p>
            ) : (
              <div style={{ width: "100%", height: 220 }}>
                <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 220 }}>
                  <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.5} />
                    <XAxis dataKey="time" stroke="var(--muted-foreground)" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis
                      domain={[0, 100]}
                      stroke="var(--muted-foreground)"
                      fontSize={12}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      content={({ active, payload, label }) => {
                        if (active && payload && payload.length) {
                          return (
                            <div className="rounded-lg border bg-card p-3 shadow-sm text-xs space-y-1">
                              <div className="font-medium">{label}</div>
                              {payload.map((p) => (
                                <div key={p.dataKey as string}>
                                  {p.name}: {p.value == null || !Number.isFinite(Number(p.value)) ? "—" : `${Number(p.value).toFixed(1)}%`}
                                </div>
                              ))}
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Line type="monotone" dataKey="ram" name="RAM" stroke="var(--primary)" strokeWidth={2} dot={false} connectNulls />
                    <Line type="monotone" dataKey="swap" name="Swap" stroke="var(--muted-foreground)" strokeWidth={1.5} dot={false} connectNulls strokeDasharray="4 3" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader><CardTitle className="text-base">Disk usage</CardTitle></CardHeader>
        <CardContent>
          {liveLoading ? (
            <div className="flex h-20 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : disks.length === 0 ? (
            <p className="text-sm text-muted-foreground">No disk usage reported for this server.</p>
          ) : (
            <div className="space-y-3">
              {disks.map((disk) => {
                const pct = spaceUsagePercent(disk.usage);
                return (
                  <div
                    key={`${disk.name}-${disk.mountPoint}`}
                    className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/60 pb-2 last:border-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-sm">{disk.mountPoint || disk.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {disk.fileSystem}
                        {disk.kind ? ` · ${disk.kind}` : ""}
                        {disk.name && disk.mountPoint && disk.name !== disk.mountPoint ? ` · ${disk.name}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold">{pct != null ? `${pct.toFixed(1)}%` : "—"}</p>
                      {disk.usage && (
                        <p className="text-xs text-muted-foreground">
                          {formatBytes(disk.usage.used)} / {formatBytes(disk.usage.total)}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
