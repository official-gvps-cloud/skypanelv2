import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, RefreshCw } from "lucide-react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { apiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

interface Domain { id: string; domain: string; }

interface Props {
  subscriptionId: string;
  domains: Domain[];
}

export default function ModSecurityCard({ subscriptionId, domains }: Props) {
  const [selectedDomainId, setSelectedDomainId] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);

  const basePath = `/hosting/web/${subscriptionId}/domains/${selectedDomainId}/modsec-status`;

  const load = useCallback(async () => {
    if (!selectedDomainId) return;
    setLoading(true);
    try {
      const data = await apiClient.get<{ enabled: boolean }>(basePath);
      setEnabled(Boolean(data?.enabled));
    } catch {
      setEnabled(false);
    } finally {
      setLoading(false);
    }
  }, [basePath, selectedDomainId]);

  useEffect(() => {
    if (domains.length > 0 && !selectedDomainId) {
      setSelectedDomainId(domains[0].id);
    }
  }, [domains, selectedDomainId]);

  useEffect(() => { if (selectedDomainId) load(); }, [load, selectedDomainId]);

  const toggle = async () => {
    setToggling(true);
    try {
      const nextEnabled = !enabled;
      await apiClient.put(basePath, { enabled: nextEnabled });
      setEnabled(nextEnabled);
      toast.short(`ModSecurity ${nextEnabled ? "enabled" : "disabled"}`);
    } catch (err) {
      toast.errorDescribed("Failed to update ModSecurity", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setToggling(false);
    }
  };

  return (
    <TerminalPanel title="ModSecurity" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          Manage the documented domain-level web application firewall status.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading || !selectedDomainId}>
            <RefreshCw className={cn("h-3 w-3 mr-1.5", loading && "animate-spin")} />Refresh
          </Button>
        </div></div>
      <div className="p-4 sm:p-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Domain</Label>
            <Select
              items={selectItems(domains, (d) => d.id, (d) => d.domain)}
              value={selectedDomainId}
              onValueChange={setSelectedDomainId}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a domain" />
              </SelectTrigger>
              <SelectContent>
                {domains.map((domain) => (
                  <SelectItem key={domain.id} value={domain.id}>{domain.domain}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!selectedDomainId ? (
            <p className="text-sm text-muted-foreground">Select a domain to manage ModSecurity.</p>
          ) : loading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="flex items-center justify-between rounded-lg border border-border p-4">
              <div>
                <Label className="text-sm font-medium">ModSecurity Status</Label>
                <div className="mt-1 text-xs text-muted-foreground">
                  <Badge variant={enabled ? "default" : "secondary"}>{enabled ? "Enabled" : "Disabled"}</Badge>
                </div>
              </div>
              <Switch checked={enabled} onCheckedChange={toggle} disabled={toggling} />
            </div>
          )}
        </div>
      </div>
    </TerminalPanel>
  );
}

function cn(...classes: (string | boolean | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
