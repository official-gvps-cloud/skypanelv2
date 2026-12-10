import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, RefreshCw, Shield } from "lucide-react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";

interface Props {
  subscriptionId: string;
}

export default function IoncubeRedisCard({ subscriptionId }: Props) {
  const [ioncube, setIoncube] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(async () => {
    if (!subscriptionId) return;
    setLoading(true);
    try {
      const ic = await apiClient.get<{ enabled: boolean }>(`/hosting/web/${subscriptionId}/ioncube`).catch(() => ({ enabled: false }));
      setIoncube(ic.enabled);
    } catch {
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => { load(); }, [load]);

  const toggleIoncube = async () => {
    setToggling(true);
    try {
      const newVal = !ioncube;
      await apiClient.put(`/hosting/web/${subscriptionId}/ioncube`, { enabled: newVal });
      setIoncube(newVal);
      toast.short(`Ioncube ${newVal ? "enabled" : "disabled"}`);
    } catch (err) {
      toast.errorDescribed("Failed to toggle ioncube", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setToggling(false);
    }
  };

  return (
    <TerminalPanel title="Ioncube Loader" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          Enable or disable Ioncube loader for this website.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={cn("h-3 w-3 mr-1.5", loading && "animate-spin")} />Refresh
          </Button>
        </div></div>
      <div className="p-4 sm:p-5">
        {loading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-lg border border-border p-4">
              <div className="flex items-center gap-3">
                <Shield className="h-5 w-5 text-muted-foreground" />
                <div>
                  <Label className="text-sm font-medium">Ioncube Loader</Label>
                  <p className="text-xs text-muted-foreground">PHP extension loader for encoded files</p>
                </div>
              </div>
              <Switch
                checked={ioncube}
                onCheckedChange={toggleIoncube}
                disabled={toggling}
              />
            </div>
          </div>
        )}
      </div>
    </TerminalPanel>
  );
}

function cn(...classes: (string | boolean | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
