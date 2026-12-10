import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { platformKeys } from "@/hooks/usePlatform";
import { Button } from "@/components/ui/button";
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
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";
import { GithubConnectCard } from "@/components/AppServers/GithubConnectCard";
import { AppServerPowerControls } from "@/components/AppServers/AppServerPowerControls";
import { PlatformChangePlanCard } from "@/components/AppServers/PlatformChangePlanCard";

export default function AppServerSettingsTab({ server, onChanged }: { server: any; onChanged: () => void }) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reinstallOpen, setReinstallOpen] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);
  const qc = useQueryClient();
  const reinstallBusy = reinstalling || server.status === "installing";

  const cancel = async () => {
    try {
      await apiClient.post(`/platform/servers/${server.id}/cancel`, {});
      toast.success("Server will stop at period end. No refund.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: platformKeys.server(server.id) }),
        qc.invalidateQueries({ queryKey: platformKeys.servers() }),
      ]);
      onChanged();
    } catch (error: any) {
      toast.error(error?.message || "Cancel failed");
    }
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
      onChanged();
    } catch (error: any) {
      toast.error(error?.message || "Reinstall failed");
    } finally {
      setReinstalling(false);
    }
  };

  const runMaintenance = async (action: "health-check" | "update", label: string) => {
    try {
      await apiClient.post(`/platform/servers/${server.id}/${action}`, {});
      toast.success(`${label} queued — check the Deployments/Logs tabs for output`);
    } catch (error: any) {
      toast.error(error?.message || `${label} failed`);
    }
  };

  return (
    <div className="space-y-6">
      <GithubConnectCard returnTo={`/app-platform/${server.id}/settings`} />
      <p className="text-sm text-muted-foreground">
        This server has root access. Changing packages, Docker, or Caddy can break apps. Reinstall agent is the recovery path. Transfer over the included plan amount uses{" "}
        <Link to="/egress-credits" className="text-primary underline-offset-4 hover:underline">prepaid egress credits</Link>.
      </p>
      <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 text-sm">
        <div>Period {server.period_end ? `ends ${new Date(server.period_end).toLocaleString()}` : "pending"}</div>
        {server.cancel_at_period_end && <div className="text-muted-foreground">Cancel at period end is already set. No refund.</div>}
      </div>
      <PlatformChangePlanCard server={server} onChanged={onChanged} />
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Power</h3>
        <p className="text-sm text-muted-foreground">
          Power off stops apps. The monthly period still bills. This is not cancel.
        </p>
        <AppServerPowerControls server={server} onChanged={onChanged} />
      </div>
      {!server.stack_slug && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Maintenance</h3>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void runMaintenance("health-check", "Health check")}>Force health check</Button>
            <Button variant="outline" onClick={() => void runMaintenance("update", "OS update")}>Update OS packages</Button>
            <Button variant="outline" asChild>
              <Link to={`/app-platform/${server.id}/images`}>Manage Docker images</Link>
            </Button>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          variant="outline"
          disabled={reinstallBusy}
          onClick={() => setReinstallOpen(true)}
        >
          {reinstalling && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {reinstalling ? "Reinstalling…" : server.status === "installing" ? "Installing agent…" : "Reinstall agent"}
        </Button>
        <Button
          variant="destructive"
          disabled={server.cancel_at_period_end}
          onClick={() => setCancelOpen(true)}
        >
          Cancel at period end
        </Button>
      </div>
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
      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel at period end?</AlertDialogTitle>
            <AlertDialogDescription>
              Unused prepaid time is not refunded or prorated. The server keeps running until the current period ends, then it is destroyed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep server</AlertDialogCancel>
            <AlertDialogAction onClick={() => void cancel()}>
              Confirm cancel
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
