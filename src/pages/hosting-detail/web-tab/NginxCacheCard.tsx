import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/toast";
import { Loader2, RefreshCw, Trash2, Plus, X } from "lucide-react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface Domain { id: string; domain: string; }

interface Props {
  subscriptionId: string;
  domains: Domain[];
}

export default function NginxCacheCard({ subscriptionId, domains }: Props) {
  const [selectedDomainId, setSelectedDomainId] = useState<string>("");
  const [enabled, setEnabled] = useState(false);
  const [excludedPaths, setExcludedPaths] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [purging, setPurging] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [addingPath, setAddingPath] = useState(false);
  const [removingPath, setRemovingPath] = useState<string | null>(null);

  const basePath = `/hosting/web/${subscriptionId}/domains/${selectedDomainId}/nginx-fastcgi`;

  const load = useCallback(async () => {
    if (!selectedDomainId) return;
    setLoading(true);
    try {
      const [st, paths] = await Promise.all([
        apiClient.get<{ enabled: boolean }>(basePath),
        apiClient.get<{ paths: string[] }>(`${basePath}/excluded-paths`).catch(() => ({ paths: [] })),
      ]);
      setEnabled(st.enabled);
      setExcludedPaths(paths.paths ?? []);
    } catch {
    } finally {
      setLoading(false);
    }
  }, [basePath, selectedDomainId]);

  useEffect(() => {
    if (selectedDomainId) load();
  }, [selectedDomainId, load]);

  useEffect(() => {
    if (domains.length > 0 && !selectedDomainId) {
      setSelectedDomainId(domains[0].id);
    }
  }, [domains, selectedDomainId]);

  const handleToggle = async () => {
    setToggling(true);
    try {
      const newVal = !enabled;
      await apiClient.put(basePath, { enabled: newVal });
      setEnabled(newVal);
      toast.short(`FastCGI cache ${newVal ? "enabled" : "disabled"}`);
    } catch (err) {
      toast.errorDescribed("Failed to toggle cache", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setToggling(false);
    }
  };

  const handlePurge = async () => {
    if (!confirm("Purge FastCGI cache?")) return;
    setPurging(true);
    try {
      await apiClient.delete(basePath);
      toast.short("FastCGI cache purged");
    } catch (err) {
      toast.errorDescribed("Failed to purge cache", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setPurging(false);
    }
  };

  const handleAddPath = async () => {
    if (!newPath.trim()) return;
    setAddingPath(true);
    try {
      await apiClient.post(`${basePath}/excluded-paths`, { path: newPath.trim() });
      toast.short("Excluded path added");
      setNewPath("");
      await load();
    } catch (err) {
      toast.errorDescribed("Failed to add path", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setAddingPath(false);
    }
  };

  const handleRemovePath = async (path: string) => {
    setRemovingPath(path);
    try {
      await apiClient.delete(`${basePath}/excluded-paths?path=${encodeURIComponent(path)}`);
      toast.short("Excluded path removed");
      await load();
    } catch (err) {
      toast.errorDescribed("Failed to remove path", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setRemovingPath(null);
    }
  };

  return (
    <TerminalPanel title="Nginx FastCGI Cache" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          Manage Nginx caching per domain.
        </p>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={loading || !selectedDomainId}>
              <RefreshCw className={cn("h-3 w-3 mr-1.5", loading && "animate-spin")} />Refresh
            </Button>
          </div>
        </div></div>
      <div className="p-4 sm:p-5">
        <div className="space-y-2">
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
              {domains.map((d) => (
                <SelectItem key={d.id} value={d.id}>{d.domain}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {!selectedDomainId ? (
          <p className="text-sm text-muted-foreground">Select a domain to manage its cache settings.</p>
        ) : loading ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between rounded-lg border border-border p-4">
              <div>
                <Label className="text-sm font-medium">FastCGI Cache</Label>
                <div className="text-xs text-muted-foreground">
                  <Badge variant={enabled ? "default" : "secondary"} className="mr-1.5">
                    {enabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <Switch checked={enabled} onCheckedChange={handleToggle} disabled={toggling} />
                <Button variant="outline" size="sm" onClick={handlePurge} disabled={purging || !enabled}>
                  {purging ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Trash2 className="h-3 w-3 mr-1.5" />}
                  Purge Cache
                </Button>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-medium mb-2">Excluded Paths</h3>
              {excludedPaths.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Path</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {excludedPaths.map((p) => (
                      <TableRow key={p}>
                        <TableCell className="font-mono text-sm">{p}</TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleRemovePath(p)} disabled={removingPath === p}>
                            {removingPath === p ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5 text-destructive" />}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground">No excluded paths configured.</p>
              )}
              <div className="flex items-center gap-2 mt-3">
                <Input placeholder="/wp-admin/" value={newPath} onChange={(e) => setNewPath(e.target.value)} className="h-9" />
                <Button size="sm" onClick={handleAddPath} disabled={addingPath || !newPath.trim()}>
                  {addingPath ? <Loader2 className="h-3 w-3 mr-1.5 animate-spin" /> : <Plus className="h-3 w-3 mr-1.5" />}
                  Add
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </TerminalPanel>
  );
}

function cn(...classes: (string | boolean | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}
