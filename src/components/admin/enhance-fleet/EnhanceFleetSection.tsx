/**
 * "Fleet" admin section — Enhance hosting node fleet + platform login policy.
 * Net-new: zero admin UI touched the Enhance server-fleet API before this.
 */
import { useState } from "react";
import {
  useEnhanceServers,
  useEnhanceRegistrationKey,
  useEnhanceInstallCmd,
  useEnhanceServerGroups,
  useEnhanceDnsPool,
  enhanceRoleInstalled,
  type EnhanceServerGroup,
} from "@/hooks/useEnhanceFleetAdmin";
import { AdminPage } from "@/components/admin/AdminPage";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Server, Loader2, Plus, Copy, Users, DatabaseZap, ShieldCheck } from "lucide-react";
import { toast } from "@/lib/toast";
import { EnhanceServerDetail } from "@/components/admin/enhance-fleet/EnhanceServerDetail";
import { EnhanceLoginPolicyPanel } from "@/components/admin/enhance-fleet/EnhanceLoginPolicyPanel";

function AddServerDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data: regKey, isLoading: keyLoading } = useEnhanceRegistrationKey(open);
  const { data: installCmd, isLoading: cmdLoading } = useEnhanceInstallCmd(open);

  const copy = (text: string, label: string) => {
    navigator.clipboard.writeText(text).then(() => toast.short(`${label} copied`));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a Server to the Fleet</DialogTitle>
          <DialogDescription>
            Enhance nodes register themselves by running an install script — there is no direct
            "create server" API call. Run the install command below on a fresh box; it self-registers
            using the registration key and appears in this list once done.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1">
            <p className="text-sm font-medium">Registration key</p>
            {keyLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded bg-muted px-2 py-1.5 text-xs break-all">{regKey}</code>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => regKey && copy(regKey, "Registration key")}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium">Install command</p>
            {cmdLoading ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded bg-muted px-2 py-1.5 text-xs break-all">{installCmd?.cmd}</code>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => installCmd?.cmd && copy(installCmd.cmd, "Install command")}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ServerListTable({ onSelect }: { onSelect: (id: string) => void }) {
  const { data, isLoading } = useEnhanceServers({ limit: 100 });
  const servers = data?.items || [];

  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (servers.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
        No servers found in the Enhance cluster.
      </div>
    );
  }

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Hostname</TableHead>
            <TableHead>Roles</TableHead>
            <TableHead>Status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {servers.map((server) => (
            <TableRow key={server.id} className="cursor-pointer" onClick={() => onSelect(server.id)}>
              <TableCell className="font-medium">
                {server.friendlyName || server.hostname}
                {server.isControlPanel && <Badge variant="secondary" className="ml-2 text-xs">Control Panel</Badge>}
              </TableCell>
              <TableCell className="font-mono text-sm text-muted-foreground">{server.hostname}</TableCell>
              <TableCell>
                <div className="flex flex-wrap gap-1">
                  {Object.entries(server.roles || {})
                    .filter(([, value]) => enhanceRoleInstalled(value))
                    .map(([role]) => (
                      <Badge key={role} variant="outline" className="text-xs">{role}</Badge>
                    ))}
                </div>
              </TableCell>
              <TableCell>
                <Badge variant={server.isDecommissioned ? "destructive" : "default"}>
                  {server.isDecommissioned ? "Decommissioned" : "Active"}
                </Badge>
              </TableCell>
              <TableCell className="text-right text-muted-foreground text-xs">View →</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function GroupsPanel() {
  const { data: groups, isLoading } = useEnhanceServerGroups();
  const list: EnhanceServerGroup[] = groups || [];

  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (list.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
        No server groups found.
      </div>
    );
  }

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>ID</TableHead>
            <TableHead>Servers</TableHead>
            <TableHead>Created</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.map((group) => (
            <TableRow key={group.id || group.name}>
              <TableCell className="font-medium">{group.name || "—"}</TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">{group.id || "—"}</TableCell>
              <TableCell>
                {typeof group.serverCount === "number" ? group.serverCount : "—"}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {group.createdAt ? new Date(String(group.createdAt)).toLocaleString() : "—"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function DnsPoolPanel() {
  const { data, isLoading } = useEnhanceDnsPool();
  const ips = data?.ips || [];
  const nameservers = data?.nameservers || [];

  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base">Nameserver domains</CardTitle>
          <CardDescription>
            Public DNS hostnames for the Enhance DNS role — what customers point their domains at
            ({nameservers.length} total). Managed in the Enhance panel under Branding → Name
            servers.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {nameservers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No nameserver domains configured in Enhance branding.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {nameservers.map((ns) => (
                <Badge key={ns} variant="outline" className="font-mono text-xs">
                  {ns}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base">Pool IPs</CardTitle>
          <CardDescription>
            Public IP addresses answering DNS queries for the DNS role ({ips.length} total). Each
            nameserver domain must have an A record pointing at one of these.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ips.length === 0 ? (
            <p className="text-sm text-muted-foreground">No DNS pool IPs configured.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {ips.map((ip) => (
                <Badge key={ip} variant="outline" className="font-mono text-xs">
                  {ip}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function EnhanceFleetSection() {
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [addServerOpen, setAddServerOpen] = useState(false);

  return (
    <AdminPage description="Manage Enhance hosting nodes, server roles, security config, and platform login policy.">
      {selectedServerId ? (
        <Card className="border-border">
          <CardContent className="pt-6">
            <EnhanceServerDetail serverId={selectedServerId} onBack={() => setSelectedServerId(null)} />
          </CardContent>
        </Card>
      ) : (
        <Tabs defaultValue="servers">
          <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(4)}>
            <TabsTrigger value="servers">
              <Server className="mr-1.5 size-4" />
              Servers
            </TabsTrigger>
            <TabsTrigger value="groups">
              <Users className="mr-1.5 size-4" />
              Groups
            </TabsTrigger>
            <TabsTrigger value="dns-pool">
              <DatabaseZap className="mr-1.5 size-4" />
              DNS Pool
            </TabsTrigger>
            <TabsTrigger value="login-policy">
              <ShieldCheck className="mr-1.5 size-4" />
              Login Policy &amp; Reports
            </TabsTrigger>
          </TabsList>

          <TabsContent value="servers" className="space-y-4">
            <div className="flex justify-end">
              <Button size="sm" onClick={() => setAddServerOpen(true)}>
                <Plus className="h-4 w-4 mr-1" /> Add Server
              </Button>
            </div>
            <ServerListTable onSelect={setSelectedServerId} />
          </TabsContent>

          <TabsContent value="groups">
            <GroupsPanel />
          </TabsContent>

          <TabsContent value="dns-pool">
            <DnsPoolPanel />
          </TabsContent>

          <TabsContent value="login-policy">
            <EnhanceLoginPolicyPanel />
          </TabsContent>
        </Tabs>
      )}

      <AddServerDialog open={addServerOpen} onOpenChange={setAddServerOpen} />
    </AdminPage>
  );
}

export default EnhanceFleetSection;
