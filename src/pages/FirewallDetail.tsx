import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ChevronLeft, Loader2, Shield, Trash2, ListTree, MonitorSmartphone, Settings } from "lucide-react";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { PageHero } from "@/components/layouts/PageHero";
import {
  FirewallRulesEditor,
  countRules,
  labelError,
  MAX_FIREWALL_RULES,
} from "@/components/firewalls/FirewallRulesEditor";
import {
  useAttachFirewallDevice,
  useDeleteFirewall,
  useDetachFirewallDevice,
  useFirewallTargets,
  useOrgFirewall,
  useReplaceFirewallRules,
  useUpdateFirewall,
  type FirewallRuleset,
} from "@/hooks/useFirewalls";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { useVpsProductStatus } from "@/hooks/useHosting";
import { useBreadcrumb } from "@/contexts/BreadcrumbContext";
import { fullWidthTabsListClass } from "@/lib/portalTabs";
import { toast } from "@/lib/toast";

const FirewallDetail = () => {
  const { firewallId: firewallIdParam } = useParams();
  const firewallId = Number(firewallIdParam);
  const navigate = useNavigate();
  const { data: vpsStatus } = useVpsProductStatus();
  const { data: platformStatus } = usePlatformStatus();
  const vpsEnabled = vpsStatus?.enabled === true;
  const platformEnabled = platformStatus?.enabled === true;

  const { data, isLoading, isError } = useOrgFirewall(firewallId);
  const targetsQuery = useFirewallTargets(vpsEnabled, platformEnabled);
  const updateMutation = useUpdateFirewall(firewallId);
  const deleteMutation = useDeleteFirewall(firewallId);
  const replaceRulesMutation = useReplaceFirewallRules(firewallId);
  const attachMutation = useAttachFirewallDevice(firewallId);
  const detachMutation = useDetachFirewallDevice(firewallId);
  const { setDynamicOverride, removeDynamicOverride } = useBreadcrumb();

  const firewall = data?.firewall;
  const [tab, setTab] = useState("rules");
  const [label, setLabel] = useState("");
  const [rules, setRules] = useState<FirewallRuleset>({
    inbound_policy: "DROP",
    outbound_policy: "ACCEPT",
    inbound: [],
    outbound: [],
  });
  const [attachSelected, setAttachSelected] = useState<Set<string>>(new Set());
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    if (!firewall) return;
    setLabel(firewall.label);
    setRules(firewall.rules);
  }, [firewall]);

  useEffect(() => {
    if (!firewall?.label) return;
    const path = `/firewalls/${firewall.id}`;
    setDynamicOverride(path, firewall.label);
    return () => removeDynamicOverride(path);
  }, [firewall?.id, firewall?.label, setDynamicOverride, removeDynamicOverride]);

  const attachableTargets = useMemo(() => {
    const attached = new Set(
      (firewall?.devices ?? []).map((d) => `${d.type}:${d.serverId}`),
    );
    return (targetsQuery.data ?? []).filter((t) => {
      const key = t.kind === "platform" ? `platform:${t.platformServerId}` : `vps:${t.id}`;
      return !attached.has(key) && !t.protected;
    });
  }, [firewall?.devices, targetsQuery.data]);

  const saveRules = async () => {
    if (countRules(rules) > MAX_FIREWALL_RULES) {
      toast.error(`A firewall may have at most ${MAX_FIREWALL_RULES} rules`);
      return;
    }
    try {
      await replaceRulesMutation.mutateAsync(rules);
      toast.success("Rules updated");
    } catch (error: any) {
      toast.error(error?.message || "Failed to update rules");
    }
  };

  const saveLabel = async () => {
    const err = labelError(label, "firewall");
    if (err) {
      toast.error(err);
      return;
    }
    try {
      await updateMutation.mutateAsync({ label: label.trim() });
      toast.success("Firewall updated");
    } catch (error: any) {
      toast.error(error?.message || "Failed to update firewall");
    }
  };

  const toggleStatus = async () => {
    const next = String(firewall?.status || "").toLowerCase() === "enabled" ? "disabled" : "enabled";
    try {
      await updateMutation.mutateAsync({ status: next });
      toast.success(next === "enabled" ? "Firewall enabled" : "Firewall disabled");
    } catch (error: any) {
      toast.error(error?.message || "Failed to update status");
    }
  };

  const attachServers = async () => {
    const targets = targetsQuery.data ?? [];
    const picked = targets.filter((t) => attachSelected.has(t.id));
    if (!picked.length) {
      toast.error("Select at least one server");
      return;
    }
    try {
      for (const target of picked) {
        const body =
          target.kind === "platform" && target.platformServerId
            ? { type: "platform" as const, id: target.platformServerId }
            : { type: "vps" as const, id: target.id };
        await attachMutation.mutateAsync(body);
      }
      setAttachSelected(new Set());
      toast.success("Servers attached");
    } catch (error: any) {
      toast.error(error?.message || "Failed to attach server");
    }
  };

  const detachDevice = async (deviceId: number) => {
    try {
      await detachMutation.mutateAsync(deviceId);
      toast.success("Server detached");
    } catch (error: any) {
      toast.error(error?.message || "Failed to detach server");
    }
  };

  const deleteFirewall = async () => {
    try {
      await deleteMutation.mutateAsync();
      toast.success("Firewall deleted");
      navigate("/firewalls");
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete firewall");
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isError || !firewall) {
    return (
      <Card className="border-l-2 border-l-primary/40">
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <AlertTriangle className="h-8 w-8 text-destructive" />
          <p className="text-sm text-muted-foreground">Firewall not found.</p>
          <Button asChild variant="outline" size="sm">
            <Link to="/firewalls">Back to firewalls</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const busy =
    updateMutation.isPending
    || deleteMutation.isPending
    || replaceRulesMutation.isPending
    || attachMutation.isPending
    || detachMutation.isPending;

  return (
    <div className="space-y-6">
      <Link
        to="/firewalls"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" aria-hidden />
        All firewalls
      </Link>

      <PageHero
        description={`Cloud firewall #${firewall.id} · ${firewall.devices.length} attached server${firewall.devices.length === 1 ? "" : "s"}`}
        footer={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={firewall.status === "enabled" ? "success-light" : "secondary"}>
              {firewall.status || "unknown"}
            </Badge>
            {firewall.unattached ? (
              <Badge variant="warning-light">Unattached</Badge>
            ) : null}
          </div>
        }
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Shield className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="gap-6">
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(3)}>
          <TabsTrigger value="rules">
            <ListTree className="mr-1.5 size-4" />
            Rules
          </TabsTrigger>
          <TabsTrigger value="devices">
            <MonitorSmartphone className="mr-1.5 size-4" />
            Devices
          </TabsTrigger>
          <TabsTrigger value="settings">
            <Settings className="mr-1.5 size-4" />
            Settings
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="space-y-4 pt-4">
          <FirewallRulesEditor
            label={label}
            onLabelChange={setLabel}
            rules={rules}
            onRulesChange={setRules}
            showLabel={false}
            disabled={busy}
          />
          <Button disabled={busy} onClick={() => void saveRules()}>
            {replaceRulesMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Saving…
              </>
            ) : (
              "Save rules"
            )}
          </Button>
        </TabsContent>

        <TabsContent value="devices" className="space-y-4 pt-4">
          <div className="space-y-2">
            <Label>Attached servers</Label>
            {firewall.devices.length === 0 ? (
              <p className="text-sm text-muted-foreground">No servers attached.</p>
            ) : (
              <ul className="space-y-2">
                {firewall.devices.map((device) => (
                  <li
                    key={device.deviceId}
                    className="flex flex-wrap items-center justify-between gap-2 border p-3 text-sm"
                  >
                    <div>
                      <p className="font-medium">{device.serverLabel}</p>
                      <p className="text-xs text-muted-foreground">
                        {device.type === "platform" ? "App Platform" : "VPS"}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void detachDevice(device.deviceId)}
                    >
                      Detach
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Separator />

          <div className="space-y-3">
            <Label>Attach servers</Label>
            {attachableTargets.length === 0 ? (
              <p className="text-sm text-muted-foreground">No available servers to attach.</p>
            ) : (
              <div className="space-y-2 border p-3">
                {attachableTargets.map((target) => (
                  <label key={target.id} className="flex cursor-pointer items-start gap-3 text-sm">
                    <Checkbox
                      checked={attachSelected.has(target.id)}
                      disabled={busy}
                      onCheckedChange={(checked) => {
                        setAttachSelected((prev) => {
                          const next = new Set(prev);
                          if (checked) next.add(target.id);
                          else next.delete(target.id);
                          return next;
                        });
                      }}
                    />
                    <span>
                      <span className="font-medium">{target.label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {target.kind === "platform" ? "App Platform" : "VPS"}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            <Button disabled={busy || attachSelected.size === 0} onClick={() => void attachServers()}>
              Attach selected
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="settings" className="space-y-4 pt-4">
          <div className="space-y-2 max-w-md">
            <Label htmlFor="settings-label">Label</Label>
            <Input
              id="settings-label"
              value={label}
              disabled={busy}
              onChange={(e) => setLabel(e.target.value)}
            />
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void saveLabel()}>
              Save label
            </Button>
          </div>
          <div className="space-y-2">
            <Label>Status</Label>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void toggleStatus()}>
              {firewall.status === "enabled" ? "Disable firewall" : "Enable firewall"}
            </Button>
          </div>
          <Separator />
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>Delete firewall</AlertTitle>
            <AlertDescription>
              Removes this firewall and detaches it from all servers. This cannot be undone.
            </AlertDescription>
            <AlertAction>
              <Button variant="destructive" size="sm" disabled={busy} onClick={() => setDeleteOpen(true)}>
                <Trash2 />
                Delete firewall
              </Button>
            </AlertAction>
          </Alert>
        </TabsContent>
      </Tabs>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete firewall?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the firewall and detaches it from all servers. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={() => void deleteFirewall()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default FirewallDetail;
