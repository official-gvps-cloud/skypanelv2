import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, RefreshCw, Save } from "lucide-react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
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
import { Textarea } from "@/components/ui/textarea";

type RuleKind = "allow" | "block";

interface Props {
  subscriptionId: string;
}

function normalizeRuleKind(kind: unknown): RuleKind {
  return kind === "allow" ? "allow" : "block";
}

function parseIps(value: string) {
  return value
    .split(/[\s,]+/)
    .map((ip) => ip.trim())
    .filter(Boolean);
}

export default function HtaccessIpRulesCard({ subscriptionId }: Props) {
  const [kind, setKind] = useState<RuleKind>("block");
  const [ipsText, setIpsText] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!subscriptionId) return;
    setLoading(true);
    try {
      const data = await apiClient.get<{ kind?: RuleKind | null; ips?: string[] }>(`/hosting/web/${subscriptionId}/htaccess/ips`);
      setKind(normalizeRuleKind(data?.kind));
      setIpsText((data?.ips ?? []).join("\n"));
    } catch {
      setKind("block");
      setIpsText("");
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      await apiClient.put(`/hosting/web/${subscriptionId}/htaccess/ips`, {
        kind,
        ips: parseIps(ipsText),
      });
      toast.short(".htaccess IP rules saved");
      await load();
    } catch (err) {
      toast.errorDescribed("Failed to save IP rules", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <TerminalPanel title=".htaccess IP Rules" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          Manage documented Apache-compatible Require ip allow or block rules.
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
            <div className="grid gap-4 sm:grid-cols-[220px_1fr]">
              <div className="flex flex-col gap-2">
                <Label htmlFor="htaccess-ip-kind">Rule</Label>
                <Select value={kind} onValueChange={(value) => setKind(normalizeRuleKind(value))}>
                  <SelectTrigger id="htaccess-ip-kind">
                    <SelectValue placeholder="Select rule" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="block">Block listed IPs</SelectItem>
                    <SelectItem value="allow">Allow only listed IPs</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="htaccess-ips">IP addresses</Label>
                <Textarea
                  id="htaccess-ips"
                  value={ipsText}
                  onChange={(event) => setIpsText(event.target.value)}
                  placeholder="192.0.2.10\n2001:db8::10"
                  className="min-h-28 font-mono text-sm"
                />
                <p className="text-xs text-muted-foreground">Separate IPs with new lines, commas, or spaces.</p>
              </div>
            </div>
            <div className="flex justify-end">
              <Button size="sm" onClick={save} disabled={saving}>
                {saving ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Save className="h-3 w-3 mr-1.5" />}
                Save IP Rules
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
