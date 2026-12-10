import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/reui/badge";
import { platformKeys, usePlatformDeployments } from "@/hooks/usePlatform";
import DeployLogViewer from "@/components/AppServers/DeployLogViewer";

export default function AppDeploymentsTab({ app }: { app: any }) {
  const qc = useQueryClient();
  const { data } = usePlatformDeployments(app.id);
  const deployments = data?.deployments ?? [];
  const [openId, setOpenId] = useState<string | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: platformKeys.deployments(app.id) });

  const rollback = async (deploymentId: string) => {
    try {
      await apiClient.post(`/platform/apps/${app.id}/deployments/${deploymentId}/rollback`, {});
      toast.success("Rollback queued");
      await refresh();
    } catch (error: any) {
      toast.error(error?.message || "Rollback failed");
    }
  };

  const cancel = async (deploymentId: string) => {
    try {
      await apiClient.post(`/platform/apps/${app.id}/deployments/${deploymentId}/cancel`, {});
      toast.success("Deployment cancelled");
      await refresh();
    } catch (error: any) {
      toast.error(error?.message || "Cancel failed");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          size="sm"
          onClick={() => void apiClient.post(`/platform/apps/${app.id}/deploy`, {}).then(() => { toast.success("Deploy queued"); void refresh(); })}
        >
          Redeploy
        </Button>
      </div>
      <div className="divide-y rounded-lg border border-border border-l-2 border-l-primary/40">
        {deployments.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No deployments yet.</p>}
        {deployments.map((d: any) => (
          <div key={d.id} className="px-4 py-3 text-sm space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className="text-left hover:underline"
                onClick={() => setOpenId(d.id)}
              >
                {d.source === "webhook" ? "deploy webhook" : d.source}
                {d.commit_sha ? ` · ${String(d.commit_sha).slice(0, 7)}` : ""}
                {d.rollback_of ? " · rollback" : ""}
              </button>
              <span className="flex items-center gap-2">
                <Badge variant={d.status === "failed" ? "destructive" : "secondary"}>{d.status}</Badge>
                <Button size="sm" variant="outline" onClick={() => setOpenId(d.id)}>
                  View log
                </Button>
                {d.status === "queued" && (
                  <Button size="sm" variant="outline" onClick={() => void cancel(d.id)}>
                    Cancel
                  </Button>
                )}
                {d.status === "succeeded" && app.kind !== "template" && (
                  <Button size="sm" variant="outline" onClick={() => void rollback(d.id)}>
                    Roll back to this
                  </Button>
                )}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">{new Date(d.created_at).toLocaleString()}</div>
            {d.error_message && <div className="text-xs text-destructive">{d.error_message}</div>}
          </div>
        ))}
      </div>
      <DeployLogViewer appId={app.id} deploymentId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
