import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Trash2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { PortRowsEditor } from "@/components/AppServers/PortRowsEditor";
import DeployWebhookCard from "@/components/AppServers/DeployWebhookCard";
import {
  portRowsFromStored,
  portRowsToPayload,
  type PortRowValue,
} from "@/lib/platformPortRows";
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

const RESTART_POLICIES = ["unless-stopped", "always", "on-failure", "no"];

export default function AppSettingsTab({ app, serverId, onChanged }: { app: any; serverId: string; onChanged: () => void }) {
  const navigate = useNavigate();
  const [cpus, setCpus] = useState(String(app.resource_limits?.cpus ?? ""));
  const [memoryMb, setMemoryMb] = useState(String(app.resource_limits?.memoryMb ?? ""));
  const [restartPolicy, setRestartPolicy] = useState(app.restart_policy || "unless-stopped");
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const isImage = app.kind === "image";
  const [image, setImage] = useState(String(app.image || ""));
  const [webService, setWebService] = useState(String(app.web_service || "app"));
  const [webPort, setWebPort] = useState(String(app.web_port || 80));
  const [extraPortRows, setExtraPortRows] = useState<PortRowValue[]>(portRowsFromStored(app.extra_ports));
  const [registryUser, setRegistryUser] = useState("");
  const [registryPassword, setRegistryPassword] = useState("");
  const [clearCreds, setClearCreds] = useState(false);
  const [sourceBusy, setSourceBusy] = useState(false);

  const saveSource = async () => {
    if (!image.trim()) {
      toast.error("Image reference is required");
      return;
    }
    if (/\s/.test(image.trim())) {
      toast.error("Image reference cannot contain whitespace");
      return;
    }
    const port = Number(webPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      toast.error("Web port must be a number between 1 and 65535");
      return;
    }
    if (!clearCreds && registryPassword && !registryUser.trim()) {
      toast.error("Enter the registry username, or clear saved credentials");
      return;
    }
    setSourceBusy(true);
    try {
      await apiClient.patch(`/platform/apps/${app.id}/source`, {
        image: image.trim(),
        webService: webService.trim() || undefined,
        webPort: port,
        extraPorts: portRowsToPayload(extraPortRows),
        ...(clearCreds
          ? { registryUser: registryUser.trim(), registryPassword: "" }
          : registryPassword
            ? { registryUser: registryUser.trim(), registryPassword }
            : {}),
        redeploy: true,
      });
      toast.success("Source updated — redeploy queued");
      setRegistryPassword("");
      setRegistryUser("");
      setClearCreds(false);
      onChanged();
    } catch (error: any) {
      toast.error(error?.message || "Failed to update source");
    } finally {
      setSourceBusy(false);
    }
  };

  const saveLimits = async () => {
    setBusy(true);
    try {
      await apiClient.patch(`/platform/apps/${app.id}/limits`, {
        cpus: cpus ? Number(cpus) : undefined,
        memoryMb: memoryMb ? Number(memoryMb) : undefined,
        redeploy: true,
      });
      toast.success("Resource limits saved — redeploy queued");
      onChanged();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save limits");
    } finally {
      setBusy(false);
    }
  };

  const saveRestartPolicy = async (value: string) => {
    setRestartPolicy(value);
    try {
      await apiClient.patch(`/platform/apps/${app.id}/restart-policy`, { restartPolicy: value, redeploy: true });
      toast.success("Restart policy saved — redeploy queued");
      onChanged();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save restart policy");
    }
  };

  const deleteApp = async () => {
    try {
      await apiClient.delete(`/platform/apps/${app.id}`);
      toast.success("App deleted");
      navigate(`/app-platform/${serverId}/apps`);
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete app");
    }
  };

  return (
    <div className="space-y-8 max-w-lg">
      {isImage && (
        <div className="space-y-3">
          <h3 className="text-sm font-medium">Source (image)</h3>
          <p className="text-xs text-muted-foreground">
            Change the image, the port it listens on, or its registry credentials. Saving redeploys the app.
          </p>
          <div className="space-y-1">
            <Label>Image</Label>
            <Input className="font-mono" value={image} onChange={(e) => setImage(e.target.value)} placeholder="nginx:latest" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label>Web service</Label>
              <Input
                className="font-mono"
                value={webService}
                onChange={(e) => setWebService(e.target.value)}
                placeholder="app"
              />
            </div>
            <div className="space-y-1">
              <Label>Port it listens on</Label>
              <Input
                className="font-mono"
                inputMode="numeric"
                value={webPort}
                onChange={(e) => setWebPort(e.target.value)}
              />
            </div>
          </div>
          <Collapsible className="space-y-2">
            <CollapsibleTrigger className="text-xs text-primary underline-offset-4 hover:underline">
              Extra ports (advanced)
            </CollapsibleTrigger>
            <CollapsibleContent>
              <PortRowsEditor rows={extraPortRows} onChange={setExtraPortRows} webService={webService.trim() || "app"} />
            </CollapsibleContent>
          </Collapsible>
          <Collapsible className="space-y-2">
            <CollapsibleTrigger className="text-xs text-primary underline-offset-4 hover:underline">
              Private registry credentials
            </CollapsibleTrigger>
            <CollapsibleContent className="space-y-2">
              <div className="grid gap-2">
                <Label>Registry username</Label>
                <Input
                  autoComplete="off"
                  value={registryUser}
                  onChange={(e) => setRegistryUser(e.target.value)}
                  placeholder="Leave blank to keep current"
                />
                <Label>New password / token</Label>
                <Input
                  type="password"
                  autoComplete="new-password"
                  value={registryPassword}
                  onChange={(e) => setRegistryPassword(e.target.value)}
                  placeholder="Leave blank to keep current"
                />
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={clearCreds}
                    onChange={(e) => setClearCreds(e.target.checked)}
                  />
                  Clear saved registry credentials
                </label>
              </div>
            </CollapsibleContent>
          </Collapsible>
          <Button disabled={sourceBusy || app.status === "deploying"} onClick={() => void saveSource()}>
            {sourceBusy ? "Saving…" : "Save & redeploy"}
          </Button>
        </div>
      )}
      <div className="space-y-3">
        <h3 className="text-sm font-medium">Resource limits</h3>
        <p className="text-xs text-muted-foreground">Applied to the web service container. Leave blank for no limit.</p>
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label>CPUs</Label>
            <Input placeholder="0.5" value={cpus} onChange={(e) => setCpus(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Memory (MB)</Label>
            <Input placeholder="512" value={memoryMb} onChange={(e) => setMemoryMb(e.target.value)} />
          </div>
        </div>
        <Button disabled={busy} onClick={() => void saveLimits()}>Save &amp; redeploy</Button>
      </div>
      <div className="space-y-3">
        <h3 className="text-sm font-medium">Restart policy</h3>
        <Select value={restartPolicy} onValueChange={(v) => void saveRestartPolicy(v)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RESTART_POLICIES.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="border-t border-border pt-6">
        <DeployWebhookCard appId={app.id} />
      </div>
      <Alert variant="destructive">
        <Trash2 />
        <AlertTitle>Delete app</AlertTitle>
        <AlertDescription>
          Stops and removes the container, its compose project, and its domains. This cannot be undone.
        </AlertDescription>
        <AlertAction>
          <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)}>
            <Trash2 />
            Delete app
          </Button>
        </AlertAction>
      </Alert>
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {app.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This stops and removes the container, its compose project, and its domains. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void deleteApp()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
