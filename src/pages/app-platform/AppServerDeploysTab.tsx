import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/reui/badge";
import { platformKeys, usePlatformApps, usePlatformDeployments } from "@/hooks/usePlatform";
import DeployLogViewer from "@/components/AppServers/DeployLogViewer";

export default function AppServerDeploysTab({ serverId }: { serverId: string }) {
  const qc = useQueryClient();
  const { data } = usePlatformApps(serverId);
  const apps = data?.apps ?? [];
  const [appId, setAppId] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const selected = appId || apps[0]?.id;
  const { data: deps } = usePlatformDeployments(selected);
  if (!apps.length) return <p className="text-sm text-muted-foreground">Create an app to see deployments.</p>;

  const refresh = () => selected && qc.invalidateQueries({ queryKey: platformKeys.deployments(selected) });

  const cancel = async (deploymentId: string) => {
    try {
      await apiClient.post(`/platform/apps/${selected}/deployments/${deploymentId}/cancel`, {});
      toast.success("Deployment cancelled");
      void refresh();
    } catch (error: any) {
      toast.error(error?.message || "Cancel failed");
    }
  };

  return (
    <div className="space-y-4">
      <select className="rounded-md border bg-background px-3 py-2" value={selected} onChange={(e) => setAppId(e.target.value)}>
        {apps.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      <div className="divide-y ring-1 ring-foreground/10">
        {(deps?.deployments ?? []).map((d: any) => (
          <div key={d.id} className="px-4 py-3 text-sm">
            <div className="flex justify-between gap-2">
              <button type="button" className="text-left hover:underline" onClick={() => setOpenId(d.id)}>
                {d.source} {d.commit_sha ? `· ${String(d.commit_sha).slice(0, 7)}` : ""}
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
              </span>
            </div>
            <div className="text-xs text-muted-foreground">{new Date(d.created_at).toLocaleString()}</div>
            {d.error_message && <div className="text-xs text-destructive mt-1">{d.error_message}</div>}
          </div>
        ))}
      </div>
      {selected && <DeployLogViewer appId={selected} deploymentId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
