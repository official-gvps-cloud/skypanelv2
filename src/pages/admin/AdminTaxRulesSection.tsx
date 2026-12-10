import { useCallback, useEffect, useMemo, useState } from "react";
import { Edit, Plus, Trash2 } from "lucide-react";

import { AdminPage } from "@/components/admin/AdminPage";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { mergeTaxCountries } from "@/lib/taxCountries";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface TaxRule {
  id: string;
  name: string;
  country: string;
  region: string | null;
  rate: number;
  enabled: boolean;
  priority: number;
}

const EMPTY_FORM = {
  name: "",
  country: "",
  region: "",
  rate: "0",
  enabled: true,
  priority: "0",
};

export function TaxRulesManager() {
  const [taxRules, setTaxRules] = useState<TaxRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TaxRule | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [deleting, setDeleting] = useState<TaxRule | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [systemEnabled, setSystemEnabled] = useState(true);
  const [systemToggling, setSystemToggling] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  const rows = useMemo(() => taxRules, [taxRules]);
  const countryOptions = useMemo(
    () => mergeTaxCountries(taxRules.map((rule) => rule.country)),
    [taxRules],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, system] = await Promise.all([
        apiClient.get<{ taxRules: TaxRule[] }>("/admin/tax-rules"),
        apiClient.get<{ enabled?: boolean }>("/admin/tax-rules/system"),
      ]);
      setTaxRules(data.taxRules || []);
      setSystemEnabled(system.enabled !== false);
    } catch (error: any) {
      toast.error(error?.message || "Failed to load tax rules");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setOpen(true);
  };

  const openEdit = (rule: TaxRule) => {
    setEditing(rule);
    setForm({
      name: rule.name,
      country: rule.country,
      region: rule.region || "",
      rate: String(rule.rate),
      enabled: rule.enabled,
      priority: String(rule.priority),
    });
    setOpen(true);
  };

  const payload = () => ({
    name: form.name.trim(),
    country: form.country.trim().toUpperCase(),
    region: form.region.trim() || null,
    rate: Number(form.rate),
    enabled: form.enabled,
    priority: form.priority ? Number(form.priority) : 0,
  });

  const save = async () => {
    if (!form.name.trim() || !form.country.trim()) {
      toast.error("Name and country are required");
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await apiClient.put(`/admin/tax-rules/${editing.id}`, payload());
        toast.success("Tax rule updated");
      } else {
        await apiClient.post("/admin/tax-rules", payload());
        toast.success("Tax rule created");
      }
      setOpen(false);
      await load();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save tax rule");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleSystem = async (enabled: boolean) => {
    setSystemToggling(true);
    try {
      await apiClient.patch("/admin/tax-rules/system", { enabled });
      setSystemEnabled(enabled);
      toast.success(enabled ? "Tax system enabled" : "Tax system disabled");
    } catch (error: any) {
      toast.error(error?.message || "Failed to update tax system");
    } finally {
      setSystemToggling(false);
    }
  };

  const toggleRow = async (rule: TaxRule, enabled: boolean) => {
    setRowBusyId(rule.id);
    try {
      await apiClient.patch(`/admin/tax-rules/${rule.id}/enabled`, { enabled });
      setTaxRules((prev) => prev.map((row) => (row.id === rule.id ? { ...row, enabled } : row)));
    } catch (error: any) {
      toast.error(error?.message || "Failed to update tax rule");
    } finally {
      setRowBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await apiClient.delete(`/admin/tax-rules/${deleting.id}`);
      toast.success("Tax rule deleted");
      setDeleting(null);
      await load();
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete tax rule");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Switch
            checked={systemEnabled}
            disabled={systemToggling}
            onCheckedChange={(enabled) => void toggleSystem(enabled)}
          />
          <Label>Tax system {systemEnabled ? "on" : "off"}</Label>
        </div>
        <Button onClick={openCreate}>
          <Plus className="mr-1.5 size-4" />
          New tax rule
        </Button>
      </div>
      <div className="border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Country</TableHead>
              <TableHead>Region</TableHead>
              <TableHead>Rate</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  Loading tax rules…
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  No tax rules yet. Use country <span className="font-mono">*</span> for a default rate.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((rule) => (
                <TableRow key={rule.id}>
                  <TableCell>{rule.name}</TableCell>
                  <TableCell className="font-mono">{rule.country}</TableCell>
                  <TableCell className="font-mono">{rule.region || "—"}</TableCell>
                  <TableCell>{Number(rule.rate).toFixed(2)}%</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={rule.enabled}
                        disabled={rowBusyId === rule.id}
                        onCheckedChange={(enabled) => void toggleRow(rule, enabled)}
                      />
                      <Badge variant={rule.enabled ? "secondary" : "outline"}>
                        {rule.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(rule)}>
                      <Edit className="size-4" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(rule)}>
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit tax rule" : "New tax rule"}</DialogTitle>
            <DialogDescription>
              Exclusive tax on the discounted checkout amount. Country{" "}
              <span className="font-mono">*</span> is the default fallback.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tax-name">Name</Label>
              <Input
                id="tax-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tax-country">Country</Label>
              <Select
                value={form.country || undefined}
                onValueChange={(country) => setForm({ ...form, country })}
              >
                <SelectTrigger id="tax-country" className="w-full">
                  <SelectValue placeholder="US or *" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {countryOptions.map((country) => (
                    <SelectItem key={country.value} value={country.value}>
                      {country.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tax-region">Region / state</Label>
              <Input
                id="tax-region"
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tax-rate">Rate %</Label>
              <Input
                id="tax-rate"
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={form.rate}
                onChange={(e) => setForm({ ...form, rate: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tax-priority">Priority</Label>
              <Input
                id="tax-priority"
                type="number"
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch
                checked={form.enabled}
                onCheckedChange={(enabled) => setForm({ ...form, enabled })}
              />
              <Label>Enabled</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={submitting}>
              {submitting ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleting)} onOpenChange={(next) => !next && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete tax rule {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Existing checkout quotes keep their recorded rate. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AdminTaxRulesSection() {
  return (
    <AdminPage description="Exclusive tax rates matched by country (or *) and optional region. Applied after org discount and coupon at first-order checkout.">
      <TaxRulesManager />
    </AdminPage>
  );
}

export default AdminTaxRulesSection;
