import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, RefreshCw, Save } from "lucide-react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Props {
  subscriptionId: string;
}

export default function LsphpSettingsCard({ subscriptionId }: Props) {
  const [lsapiChildren, setLsapiChildren] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!subscriptionId) return;
    setLoading(true);
    try {
      const data = await apiClient.get<{ lsapiChildren?: number | string }>(`/hosting/web/${subscriptionId}/php`);
      setLsapiChildren(data?.lsapiChildren == null ? "" : String(data.lsapiChildren));
    } catch {
      setLsapiChildren("");
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const parsedChildren = Number(lsapiChildren);
    if (!Number.isFinite(parsedChildren) || parsedChildren < 0) {
      toast.error("LSPHP children must be a positive number");
      return;
    }

    setSaving(true);
    try {
      await apiClient.put(`/hosting/web/${subscriptionId}/php`, { lsapiChildren: parsedChildren });
      toast.short("LSPHP settings saved");
      await load();
    } catch (err) {
      toast.errorDescribed("Failed to save LSPHP settings", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <TerminalPanel title="LSPHP Settings" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          Manage the Enhance LSPHP setting documented for LiteSpeed and OpenLiteSpeed websites.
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
          <div className="flex flex-col gap-4">
            <div className="max-w-sm flex flex-col gap-2">
              <Label htmlFor="lsapi-children">LSAPI children</Label>
              <Input
                id="lsapi-children"
                type="number"
                min="0"
                value={lsapiChildren}
                onChange={(event) => setLsapiChildren(event.target.value)}
                placeholder="10"
              />
              <p className="text-xs text-muted-foreground">Enhance schema field: lsapiChildren.</p>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={save} disabled={saving || !lsapiChildren.trim()}>
                {saving ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Save className="h-3 w-3 mr-1.5" />}
                Save LSPHP Settings
              </Button>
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
