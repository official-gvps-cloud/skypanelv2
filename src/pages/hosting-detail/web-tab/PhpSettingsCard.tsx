import { useCallback, useEffect, useState } from "react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { toast } from "@/lib/toast";
import { Loader2, RotateCcw } from "lucide-react";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const PHP_VERSIONS = [
  "php56", "php70", "php71", "php72", "php73", "php74",
  "php80", "php81", "php82", "php83", "php84", "php85",
];

interface Props {
  subscriptionId: string;
}

export default function PhpSettingsCard({ subscriptionId }: Props) {
  const [website, setWebsite] = useState<Record<string, any> | null>(null);
  const [loading, setLoading] = useState(true);
  const [restarting, setRestarting] = useState(false);
  const [changingVersion, setChangingVersion] = useState(false);

  const load = useCallback(async () => {
    if (!subscriptionId) return;
    setLoading(true);
    try {
      const data = await apiClient.get<Record<string, any>>(`/hosting/web/${subscriptionId}/website`);
      setWebsite(data);
    } catch {
      setWebsite(null);
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => { load(); }, [load]);

  const handleRestart = async () => {
    if (!subscriptionId) return;
    setRestarting(true);
    try {
      await apiClient.post(`/hosting/web/${subscriptionId}/php/restart`);
      toast.short("PHP restarted");
    } catch (err) {
      toast.errorDescribed("Failed to restart PHP", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setRestarting(false);
    }
  };

  const handleVersionChange = async (version: string) => {
    if (!subscriptionId) return;
    setChangingVersion(true);
    try {
      const work = apiClient.patch(`/hosting/web/${subscriptionId}/website`, { phpVersion: version });
      toast.promise(work, {
        loading: `Changing PHP to ${version.replace("php", "PHP ")}…`,
        success: `PHP version changed to ${version.replace("php", "PHP ")}`,
        error: (e: any) => e?.message || "Failed to change PHP version",
      });
      await work;
      await load();
    } catch {
      // error already toasted by promise helper
    } finally {
      setChangingVersion(false);
    }
  };

  const currentVersion = website?.phpVersion || "";

  return (
    <TerminalPanel title="PHP Settings" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          PHP version configuration.
        </p>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={handleRestart} disabled={restarting || loading}>
              {restarting ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <RotateCcw className="h-3 w-3 mr-1.5" />}
              Restart PHP
            </Button>
          </div>
        </div></div>
      <div className="p-4 sm:p-5">
        {loading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="php-version">PHP Version</Label>
              <Select value={currentVersion} onValueChange={handleVersionChange} disabled={changingVersion}>
                <SelectTrigger id="php-version">
                  <SelectValue placeholder={currentVersion ? currentVersion.replace("php", "PHP ") : "Select version"}>
                    {changingVersion ? "Changing..." : currentVersion ? currentVersion.replace("php", "PHP ") : "Select version"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {PHP_VERSIONS.map((v) => (
                    <SelectItem key={v} value={v}>{v.replace("php", "PHP ")}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>
    </TerminalPanel>
  );
}
