import { useState } from "react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useQueryClient } from "@tanstack/react-query";
import { enhanceAdminKeys } from "@/hooks/useEnhanceAdmin";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Fixed enum per the Enhance OpenAPI spec (components.schemas.ResourceName) —
// resources may only use these names.
const RESOURCE_NAMES = [
  "customers", "diskspace", "domainAliases", "forwarders", "ftpUsers",
  "mailboxes", "mysqlDbs", "pageViews", "stagingWebsites", "transfer",
  "websites", "addonDomains", "subdomains", "dnsRecords", "postgresqlDbs",
] as const;

interface PlanFeatures {
  resources?: Record<string, { total?: number }>;
  allowances?: string[];
  selections?: Record<string, string>;
}

interface EnhancePlanResourcesDialogProps {
  planId: string;
  planName: string;
  features?: PlanFeatures;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EnhancePlanResourcesDialog({
  planId,
  planName,
  features,
  open,
  onOpenChange,
}: EnhancePlanResourcesDialogProps) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState<string | null>(null);

  const [resourceName, setResourceName] = useState<string>(RESOURCE_NAMES[0]);
  const [resourceTotal, setResourceTotal] = useState("");
  const [allowanceName, setAllowanceName] = useState("");
  const [selectionName, setSelectionName] = useState("");
  const [selectionValue, setSelectionValue] = useState("");

  const resources = features?.resources ?? {};
  const allowances = features?.allowances ?? [];
  const selections = features?.selections ?? {};

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: enhanceAdminKeys.plans() });
  };

  const handleSaveResource = async () => {
    const total = resourceTotal.trim() ? Number(resourceTotal) : undefined;
    if (resourceTotal.trim() && (!Number.isFinite(total) || (total as number) < 0)) {
      toast.error("Total must be a non-negative number, or blank for unlimited");
      return;
    }
    const exists = Object.prototype.hasOwnProperty.call(resources, resourceName);
    setSaving(`resource:${resourceName}`);
    try {
      if (exists) {
        await apiClient.put(`/admin/enhance/plans/${planId}/resources/${resourceName}`, { total });
      } else {
        await apiClient.post(`/admin/enhance/plans/${planId}/resources`, { name: resourceName, total });
      }
      toast.short(`${resourceName} ${exists ? "updated" : "added"}`);
      setResourceTotal("");
      await refresh();
    } catch (error: any) {
      toast.errorDescribed("Failed to save resource", error?.message || "Unknown error");
    } finally {
      setSaving(null);
    }
  };

  const handleAddAllowance = async () => {
    const name = allowanceName.trim();
    if (!name) return;
    setSaving(`allowance:${name}`);
    try {
      await apiClient.post(`/admin/enhance/plans/${planId}/allowances`, { name });
      toast.short(`Allowance '${name}' added`);
      setAllowanceName("");
      await refresh();
    } catch (error: any) {
      toast.errorDescribed("Failed to add allowance", error?.message || "Unknown error");
    } finally {
      setSaving(null);
    }
  };

  const handleDeleteAllowance = async (name: string) => {
    setSaving(`allowance:${name}`);
    try {
      await apiClient.delete(`/admin/enhance/plans/${planId}/allowances/${name}`);
      toast.short(`Allowance '${name}' removed`);
      await refresh();
    } catch (error: any) {
      toast.errorDescribed("Failed to remove allowance", error?.message || "Unknown error");
    } finally {
      setSaving(null);
    }
  };

  const handleSaveSelection = async () => {
    const name = selectionName.trim();
    const value = selectionValue.trim();
    if (!name || !value) {
      toast.error("Selection name and value are both required");
      return;
    }
    const exists = Object.prototype.hasOwnProperty.call(selections, name);
    setSaving(`selection:${name}`);
    try {
      if (exists) {
        await apiClient.put(`/admin/enhance/plans/${planId}/selections/${name}`, { value });
      } else {
        await apiClient.post(`/admin/enhance/plans/${planId}/selections`, { name, value });
      }
      toast.short(`Selection '${name}' ${exists ? "updated" : "added"}`);
      setSelectionName("");
      setSelectionValue("");
      await refresh();
    } catch (error: any) {
      toast.errorDescribed("Failed to save selection", error?.message || "Unknown error");
    } finally {
      setSaving(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Configure "{planName}"</DialogTitle>
          <DialogDescription>
            Edits the plan directly on Enhance (resources, allowances, and selections), then refreshes
            the local catalog. Resources can't be removed once created — set the total to adjust the
            quota. Allowances are flag-like and can be added or revoked freely.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Resources */}
          <section className="space-y-2">
            <h4 className="text-sm font-medium">Resources</h4>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(resources).length === 0 && (
                <span className="text-xs text-muted-foreground">No resources configured yet.</span>
              )}
              {Object.entries(resources).map(([name, r]) => (
                <Badge key={name} variant="secondary" className="font-mono text-xs">
                  {name}: {r.total ?? "∞"}
                </Badge>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <Label htmlFor="resource-name" className="text-xs">Resource</Label>
                <Select value={resourceName} onValueChange={setResourceName}>
                  <SelectTrigger id="resource-name" className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {RESOURCE_NAMES.map((name) => (
                      <SelectItem key={name} value={name}>{name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="w-28 space-y-1">
                <Label htmlFor="resource-total" className="text-xs">Total (blank = ∞)</Label>
                <Input
                  id="resource-total"
                  type="number"
                  min={0}
                  value={resourceTotal}
                  onChange={(e) => setResourceTotal(e.target.value)}
                  className="h-9"
                />
              </div>
              <Button
                size="sm"
                onClick={handleSaveResource}
                disabled={saving === `resource:${resourceName}`}
              >
                {saving === `resource:${resourceName}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </Button>
            </div>
          </section>

          {/* Allowances */}
          <section className="space-y-2">
            <h4 className="text-sm font-medium">Allowances</h4>
            <div className="flex flex-wrap gap-1.5">
              {allowances.length === 0 && (
                <span className="text-xs text-muted-foreground">No allowances granted yet.</span>
              )}
              {allowances.map((name) => (
                <Badge key={name} variant="outline" className="gap-1 font-mono text-xs">
                  {name}
                  <button
                    type="button"
                    onClick={() => handleDeleteAllowance(name)}
                    disabled={saving === `allowance:${name}`}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <Label htmlFor="allowance-name" className="text-xs">New allowance name</Label>
                <Input
                  id="allowance-name"
                  value={allowanceName}
                  onChange={(e) => setAllowanceName(e.target.value)}
                  placeholder="e.g. redis"
                  className="h-9"
                />
              </div>
              <Button size="sm" onClick={handleAddAllowance} disabled={!allowanceName.trim() || saving === `allowance:${allowanceName.trim()}`}>
                {saving === `allowance:${allowanceName.trim()}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </Button>
            </div>
          </section>

          {/* Selections */}
          <section className="space-y-2">
            <h4 className="text-sm font-medium">Selections</h4>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(selections).length === 0 && (
                <span className="text-xs text-muted-foreground">No selections configured yet.</span>
              )}
              {Object.entries(selections).map(([name, value]) => (
                <Badge key={name} variant="secondary" className="font-mono text-xs">
                  {name}: {value}
                </Badge>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1">
                <Label htmlFor="selection-name" className="text-xs">Name</Label>
                <Input
                  id="selection-name"
                  value={selectionName}
                  onChange={(e) => setSelectionName(e.target.value)}
                  placeholder="e.g. defaultPhpVersion"
                  className="h-9"
                />
              </div>
              <div className="flex-1 space-y-1">
                <Label htmlFor="selection-value" className="text-xs">Value</Label>
                <Input
                  id="selection-value"
                  value={selectionValue}
                  onChange={(e) => setSelectionValue(e.target.value)}
                  placeholder="e.g. 8.2"
                  className="h-9"
                />
              </div>
              <Button
                size="sm"
                onClick={handleSaveSelection}
                disabled={!selectionName.trim() || !selectionValue.trim() || saving === `selection:${selectionName.trim()}`}
              >
                {saving === `selection:${selectionName.trim()}` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </Button>
            </div>
          </section>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
