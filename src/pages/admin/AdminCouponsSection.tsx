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
import { Textarea } from "@/components/ui/textarea";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface Coupon {
  id: string;
  code: string;
  description: string | null;
  discountType: "percent" | "fixed";
  discountValue: number;
  validFrom: string | null;
  validUntil: string | null;
  maxUses: number | null;
  usesCount: number;
  maxUsesPerOrg: number | null;
  minSubtotal: number | null;
  appliesTo: "all" | "wallet" | "vps" | "hosting" | "platform";
  enabled: boolean;
}

const EMPTY_FORM = {
  code: "",
  description: "",
  discountType: "percent" as "percent" | "fixed",
  discountValue: "10",
  validFrom: "",
  validUntil: "",
  maxUses: "",
  maxUsesPerOrg: "",
  minSubtotal: "",
  appliesTo: "all" as Coupon["appliesTo"],
  enabled: true,
};

export function CouponsManager() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [deleting, setDeleting] = useState<Coupon | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [systemEnabled, setSystemEnabled] = useState(true);
  const [systemToggling, setSystemToggling] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  const rows = useMemo(() => coupons, [coupons]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, system] = await Promise.all([
        apiClient.get<{ coupons: Coupon[] }>("/admin/coupons"),
        apiClient.get<{ enabled?: boolean }>("/admin/coupons/system"),
      ]);
      setCoupons(data.coupons || []);
      setSystemEnabled(system.enabled !== false);
    } catch (error: any) {
      toast.error(error?.message || "Failed to load coupons");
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

  const openEdit = (coupon: Coupon) => {
    setEditing(coupon);
    setForm({
      code: coupon.code,
      description: coupon.description || "",
      discountType: coupon.discountType,
      discountValue: String(coupon.discountValue),
      validFrom: coupon.validFrom ? coupon.validFrom.slice(0, 16) : "",
      validUntil: coupon.validUntil ? coupon.validUntil.slice(0, 16) : "",
      maxUses: coupon.maxUses != null ? String(coupon.maxUses) : "",
      maxUsesPerOrg: coupon.maxUsesPerOrg != null ? String(coupon.maxUsesPerOrg) : "",
      minSubtotal: coupon.minSubtotal != null ? String(coupon.minSubtotal) : "",
      appliesTo: coupon.appliesTo,
      enabled: coupon.enabled,
    });
    setOpen(true);
  };

  const payload = () => ({
    code: form.code.trim(),
    description: form.description.trim() || null,
    discountType: form.discountType,
    discountValue: Number(form.discountValue),
    validFrom: form.validFrom ? new Date(form.validFrom).toISOString() : null,
    validUntil: form.validUntil ? new Date(form.validUntil).toISOString() : null,
    maxUses: form.maxUses ? Number(form.maxUses) : null,
    maxUsesPerOrg: form.maxUsesPerOrg ? Number(form.maxUsesPerOrg) : null,
    minSubtotal: form.minSubtotal ? Number(form.minSubtotal) : null,
    appliesTo: form.appliesTo,
    enabled: form.enabled,
  });

  const save = async () => {
    if (!form.code.trim()) {
      toast.error("Code is required");
      return;
    }
    setSubmitting(true);
    try {
      if (editing) {
        await apiClient.put(`/admin/coupons/${editing.id}`, payload());
        toast.success("Coupon updated");
      } else {
        await apiClient.post("/admin/coupons", payload());
        toast.success("Coupon created");
      }
      setOpen(false);
      await load();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save coupon");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleSystem = async (enabled: boolean) => {
    setSystemToggling(true);
    try {
      await apiClient.patch("/admin/coupons/system", { enabled });
      setSystemEnabled(enabled);
      toast.success(enabled ? "Coupon system enabled" : "Coupon system disabled");
    } catch (error: any) {
      toast.error(error?.message || "Failed to update coupon system");
    } finally {
      setSystemToggling(false);
    }
  };

  const toggleRow = async (coupon: Coupon, enabled: boolean) => {
    setRowBusyId(coupon.id);
    try {
      await apiClient.patch(`/admin/coupons/${coupon.id}/enabled`, { enabled });
      setCoupons((prev) => prev.map((row) => (row.id === coupon.id ? { ...row, enabled } : row)));
    } catch (error: any) {
      toast.error(error?.message || "Failed to update coupon");
    } finally {
      setRowBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await apiClient.delete(`/admin/coupons/${deleting.id}`);
      toast.success("Coupon deleted");
      setDeleting(null);
      await load();
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete coupon");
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
          <Label>Coupon system {systemEnabled ? "on" : "off"}</Label>
        </div>
        <Button onClick={openCreate}>
          <Plus className="mr-1.5 size-4" />
          New coupon
        </Button>
      </div>
      <div className="border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Discount</TableHead>
              <TableHead>Applies to</TableHead>
              <TableHead>Uses</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  Loading coupons…
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  No coupons yet.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((coupon) => (
                <TableRow key={coupon.id}>
                  <TableCell className="font-mono">{coupon.code}</TableCell>
                  <TableCell>
                    {coupon.discountType === "percent"
                      ? `${coupon.discountValue}%`
                      : `$${Number(coupon.discountValue).toFixed(2)}`}
                  </TableCell>
                  <TableCell className="capitalize">{coupon.appliesTo}</TableCell>
                  <TableCell>
                    {coupon.usesCount}
                    {coupon.maxUses != null ? ` / ${coupon.maxUses}` : ""}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={coupon.enabled}
                        disabled={rowBusyId === coupon.id}
                        onCheckedChange={(enabled) => void toggleRow(coupon, enabled)}
                      />
                      <Badge variant={coupon.enabled ? "secondary" : "outline"}>
                        {coupon.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(coupon)}>
                      <Edit className="size-4" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(coupon)}>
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
            <DialogTitle>{editing ? "Edit coupon" : "New coupon"}</DialogTitle>
            <DialogDescription>
              Percent or fixed first-order discounts at checkout.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="coupon-code">Code</Label>
              <Input
                id="coupon-code"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select
                value={form.discountType}
                onValueChange={(next) =>
                  setForm({ ...form, discountType: next as "percent" | "fixed" })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="percent">Percent</SelectItem>
                  <SelectItem value="fixed">Fixed USD</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-value">Value</Label>
              <Input
                id="coupon-value"
                type="number"
                min="0"
                step="0.01"
                value={form.discountValue}
                onChange={(e) => setForm({ ...form, discountValue: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Applies to</Label>
              <Select
                value={form.appliesTo}
                onValueChange={(next) =>
                  setForm({ ...form, appliesTo: next as Coupon["appliesTo"] })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="all">All checkouts</SelectItem>
                  <SelectItem value="wallet">Wallet top-up</SelectItem>
                  <SelectItem value="vps">VPS create</SelectItem>
                  <SelectItem value="hosting">Hosting purchase</SelectItem>
                  <SelectItem value="platform">App Platform</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-max">Max uses</Label>
              <Input
                id="coupon-max"
                type="number"
                min="1"
                value={form.maxUses}
                onChange={(e) => setForm({ ...form, maxUses: e.target.value })}
                placeholder="Unlimited"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-org-max">Max per org</Label>
              <Input
                id="coupon-org-max"
                type="number"
                min="1"
                value={form.maxUsesPerOrg}
                onChange={(e) => setForm({ ...form, maxUsesPerOrg: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-min">Min subtotal</Label>
              <Input
                id="coupon-min"
                type="number"
                min="0"
                step="0.01"
                value={form.minSubtotal}
                onChange={(e) => setForm({ ...form, minSubtotal: e.target.value })}
                placeholder="None"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-from">Valid from</Label>
              <Input
                id="coupon-from"
                type="datetime-local"
                value={form.validFrom}
                onChange={(e) => setForm({ ...form, validFrom: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="coupon-until">Valid until</Label>
              <Input
                id="coupon-until"
                type="datetime-local"
                value={form.validUntil}
                onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="coupon-desc">Description</Label>
              <Textarea
                id="coupon-desc"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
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
            <AlertDialogTitle>Delete coupon {deleting?.code}?</AlertDialogTitle>
            <AlertDialogDescription>
              Existing redemptions stay in the audit log. This cannot be undone.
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

export function AdminCouponsSection() {
  return (
    <AdminPage description="Create promotional codes for wallet top-ups, VPS create, hosting, and App Platform checkouts.">
      <CouponsManager />
    </AdminPage>
  );
}

export default AdminCouponsSection;
