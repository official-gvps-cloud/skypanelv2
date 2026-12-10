import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { AdminPage } from "@/components/admin/AdminPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface LinodeStackScriptSummary {
  id: number;
  label: string;
  description?: string;
  images?: string[];
  rev_note?: string;
  is_public?: boolean;
  mine?: boolean;
  user_defined_fields?: unknown[];
}

interface StackscriptConfigRecord {
  stackscript_id: number;
  label: string | null;
  description: string | null;
  is_enabled: boolean;
  display_order: number;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

interface StackscriptDraft {
  label: string;
  description: string;
  display_order: number;
  is_enabled: boolean;
}

export const AdminStackScriptsSection: React.FC = () => {
  const [stackscriptConfigs, setStackscriptConfigs] = useState<StackscriptConfigRecord[]>([]);
  const [availableStackscripts, setAvailableStackscripts] = useState<LinodeStackScriptSummary[]>([]);
  const [stackscriptDrafts, setStackscriptDrafts] = useState<Record<number, StackscriptDraft>>({});
  const [stackscriptSearch, setStackscriptSearch] = useState("");
  const [savingStackscriptId, setSavingStackscriptId] = useState<number | null>(null);
  const [loadingStackscripts, setLoadingStackscripts] = useState(false);

  const fetchStackscriptConfigs = async () => {
    setLoadingStackscripts(true);
    try {
      const [configData, scriptData] = await Promise.all([
        apiClient.get<{ configs: StackscriptConfigRecord[] }>("/admin/stackscripts/configs"),
        apiClient.get<{ stackscripts: LinodeStackScriptSummary[] }>("/admin/upstream/stackscripts?mine=true"),
      ]);

      const configured: StackscriptConfigRecord[] = Array.isArray(configData.configs)
        ? configData.configs
        : [];
      const available: LinodeStackScriptSummary[] = Array.isArray(scriptData.stackscripts)
        ? scriptData.stackscripts
        : [];

      setStackscriptConfigs(configured);
      setAvailableStackscripts(available);

      const drafts: Record<number, StackscriptDraft> = {};
      configured.forEach((cfg) => {
        const script = available.find((item) => item.id === cfg.stackscript_id) || null;
        drafts[cfg.stackscript_id] = {
          label: cfg.label ?? script?.label ?? "",
          description: cfg.description ?? script?.description ?? script?.rev_note ?? "",
          display_order:
            typeof cfg.display_order === "number" ? cfg.display_order : Number(cfg.display_order) || 0,
          is_enabled: cfg.is_enabled !== false,
        };
      });
      setStackscriptDrafts(drafts);
    } catch (e: any) {
      toast.errorDescribed("Failed to load StackScripts", e.message || "Unknown error");
    } finally {
      setLoadingStackscripts(false);
    }
  };

  useEffect(() => {
    fetchStackscriptConfigs();
  }, []);

  const saveStackscriptConfig = async (stackscriptId: number, draft: StackscriptDraft) => {
    try {
      setSavingStackscriptId(stackscriptId);
      const existing = stackscriptConfigs.find((c) => c.stackscript_id === stackscriptId);
      const payload = {
        stackscript_id: stackscriptId,
        label: draft.label,
        description: draft.description,
        is_enabled: draft.is_enabled,
        display_order: draft.display_order,
        metadata: {},
      };
      const work = existing
        ? apiClient.put(`/admin/stackscripts/configs/${stackscriptId}`, payload)
        : apiClient.post("/admin/stackscripts/configs", payload);
      toast.promise(work, {
        loading: "Saving StackScript configuration…",
        success: "StackScript configuration saved",
        error: (e: any) => e?.message || "Failed to save StackScript config",
      });
      await work;
      await fetchStackscriptConfigs();
    } catch (e: any) {
      // toast.promise already surfaced the error
      console.error("StackScript config save failed:", e);
    } finally {
      setSavingStackscriptId(null);
    }
  };

  const deleteStackscriptConfig = async (stackscriptId: number) => {
    if (!window.confirm("Remove this StackScript configuration from the catalog?")) return;
    try {
      setSavingStackscriptId(stackscriptId);
      const work = apiClient.delete(`/admin/stackscripts/configs/${stackscriptId}`);
      toast.promise(work, {
        loading: "Removing StackScript configuration…",
        success: "StackScript configuration removed",
        error: (e: any) => e?.message || "Failed to remove StackScript config",
      });
      await work;
      await fetchStackscriptConfigs();
    } catch (e: any) {
      console.error("StackScript config delete failed:", e);
    } finally {
      setSavingStackscriptId(null);
    }
  };

  const filteredAvailableStackscripts = useMemo(() => {
    const searchTerm = stackscriptSearch.trim().toLowerCase();
    return availableStackscripts
      .filter((script) => {
        if (!searchTerm) return true;
        const haystack = `${script.label} ${script.description ?? ""}`.toLowerCase();
        return haystack.includes(searchTerm);
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [availableStackscripts, stackscriptSearch]);

  return (
    <AdminPage
      description="Configure which scripts show up when provisioning new VPS instances."
      toolbar={
        <Button
          variant="outline"
          size="sm"
          onClick={fetchStackscriptConfigs}
          disabled={loadingStackscripts}
          className="gap-2"
        >
          <RefreshCw className="h-4 w-4" />
          {loadingStackscripts ? "Refreshing…" : "Refresh"}
        </Button>
      }
    >
      <Card className="border-border border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle>Available StackScripts</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="stackscript-search">Search StackScripts</Label>
            <Input
              id="stackscript-search"
              placeholder="Search StackScripts by name or description"
              value={stackscriptSearch}
              onChange={(e) => setStackscriptSearch(e.target.value)}
            />
          </div>

          <div className="space-y-4">
            {loadingStackscripts ? (
              <div className="flex items-center gap-3 rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                Loading StackScripts…
              </div>
            ) : filteredAvailableStackscripts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border px-4 py-6 text-sm text-muted-foreground">
                No StackScripts match your search.
              </div>
            ) : (
              filteredAvailableStackscripts.map((script) => {
                const config = stackscriptConfigs.find((c) => c.stackscript_id === script.id);
                const draft = stackscriptDrafts[script.id] || {
                  label: config?.label || script.label,
                  description: config?.description || script.description || "",
                  display_order: config?.display_order ?? 0,
                  is_enabled: config?.is_enabled ?? false,
                };
                const hasChanges =
                  config &&
                  (draft.label !== (config.label || script.label) ||
                    draft.description !== (config.description || "") ||
                    draft.display_order !== config.display_order ||
                    draft.is_enabled !== config.is_enabled);
                const isNew = !config;

                return (
                  <div key={script.id} className="rounded-lg border border-border bg-muted/40 p-4">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      <div className="flex items-start gap-3 lg:col-span-2 min-w-0">
                        <Checkbox
                          id={`stackscript-${script.id}`}
                          checked={draft.is_enabled}
                          onCheckedChange={(checked) => {
                            const updated = { ...draft, is_enabled: Boolean(checked) };
                            setStackscriptDrafts((prev) => ({ ...prev, [script.id]: updated }));
                          }}
                        />
                        <div className="min-w-0">
                          <Label
                            htmlFor={`stackscript-${script.id}`}
                            className="text-sm font-medium text-foreground break-words"
                          >
                            {script.label}
                          </Label>
                        </div>
                      </div>
                      <div className="space-y-3 lg:col-span-7">
                        <div className="grid gap-2">
                          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                            Display Label
                          </Label>
                          <Input
                            value={draft.label}
                            onChange={(e) => {
                              const updated = { ...draft, label: e.target.value };
                              setStackscriptDrafts((prev) => ({ ...prev, [script.id]: updated }));
                            }}
                            placeholder={script.label}
                          />
                        </div>
                        <div className="grid gap-2">
                          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                            Description
                          </Label>
                          <Textarea
                            value={draft.description}
                            onChange={(e) => {
                              const updated = { ...draft, description: e.target.value };
                              setStackscriptDrafts((prev) => ({ ...prev, [script.id]: updated }));
                            }}
                            placeholder={script.description || "No description"}
                            rows={2}
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          ID {script.id} • Images{" "}
                          {script.images?.map((img: string) => img.replace(/^linode\//i, "")).join(", ") ||
                            "Any"}
                        </p>
                      </div>
                      <div className="flex flex-col gap-3 lg:col-span-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs uppercase tracking-wide text-muted-foreground">
                            Status
                          </span>
                          <Badge variant={draft.is_enabled ? "default" : "secondary"}>
                            {draft.is_enabled ? "Enabled" : "Hidden"}
                          </Badge>
                        </div>
                        <div className="grid gap-2">
                          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                            Display order
                          </Label>
                          <Input
                            type="number"
                            value={draft.display_order}
                            onChange={(e) => {
                              const updated = { ...draft, display_order: Number(e.target.value) };
                              setStackscriptDrafts((prev) => ({ ...prev, [script.id]: updated }));
                            }}
                          />
                        </div>
                        <Button
                          onClick={() => saveStackscriptConfig(script.id, draft)}
                          disabled={savingStackscriptId === script.id || (!hasChanges && !isNew)}
                        >
                          {savingStackscriptId === script.id
                            ? "Saving…"
                            : isNew
                              ? "Save & Enable"
                              : "Save changes"}
                        </Button>
                        {!isNew ? (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void deleteStackscriptConfig(script.id)}
                            disabled={savingStackscriptId === script.id}
                          >
                            Remove config
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
    </div>
        </CardContent>
      </Card>
    </AdminPage>
  );
};

export default AdminStackScriptsSection;
