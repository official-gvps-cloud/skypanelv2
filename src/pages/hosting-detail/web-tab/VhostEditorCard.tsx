import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, RefreshCw, Save, Trash2 } from "lucide-react";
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
  selectItems,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface Domain { id: string; domain: string; }

interface Props {
  subscriptionId: string;
  domains: Domain[];
  webserver: "apache" | "nginx";
}

export default function VhostEditorCard({ subscriptionId, domains, webserver }: Props) {
  const [selectedDomainId, setSelectedDomainId] = useState("");
  const [contents, setContents] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const basePath = `/hosting/web/${subscriptionId}/domains/${selectedDomainId}/vhost`;

  const load = useCallback(async () => {
    if (!selectedDomainId) return;
    setLoading(true);
    try {
      const data = await apiClient.get<{ contents: string }>(basePath);
      setContents(typeof data?.contents === "string" ? data.contents : "");
    } catch {
      setContents("");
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

  const save = async () => {
    setSaving(true);
    try {
      await apiClient.put(basePath, { contents, webserver });
      toast.short("Custom vhost saved");
      await load();
    } catch (err) {
      toast.errorDescribed("Failed to save vhost", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!confirm("Delete this custom vhost file?")) return;
    setDeleting(true);
    try {
      await apiClient.delete(basePath, { webserver });
      setContents("");
      toast.short("Custom vhost deleted");
    } catch (err) {
      toast.errorDescribed("Failed to delete vhost", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <TerminalPanel title="Custom Vhost" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          Edit the documented domain custom vhost file for {webserver === "apache" ? "Apache" : "Nginx"}.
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
            <p className="text-sm text-muted-foreground">Select a domain to manage its custom vhost.</p>
          ) : loading ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="vhost-contents">Vhost contents</Label>
                <Textarea
                  id="vhost-contents"
                  value={contents}
                  onChange={(event) => setContents(event.target.value)}
                  placeholder={webserver === "apache" ? "# Apache vhost directives" : "# Nginx vhost directives"}
                  className="min-h-52 font-mono text-sm"
                />
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                <Button variant="outline" size="sm" onClick={remove} disabled={deleting || !contents.trim()}>
                  {deleting ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Trash2 className="h-3 w-3 mr-1.5" />}
                  Delete Custom Vhost
                </Button>
                <Button size="sm" onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Save className="h-3 w-3 mr-1.5" />}
                  Save Vhost
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </TerminalPanel>
  );
}

function cn(...classes: (string | boolean | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
