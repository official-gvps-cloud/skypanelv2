/**
 * Admin Catalog — Reserved IP Pricing
 * Base (upstream) + markup; sync base from provider; customer rate = base + markup.
 */

import { useCallback, useEffect, useState } from "react";
import { Network, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";

interface PricingForm {
  base_price_monthly: number;
  markup_price_monthly: number;
  is_active: boolean;
  notes: string;
  last_synced_at: string | null;
}

interface InventoryRow {
  id: string;
  address: string;
  region: string;
  status: string;
  organization_name?: string | null;
  vps_label?: string | null;
  hourly_price?: number;
  created_at?: string;
}

const HOURS_PER_MONTH = 730;

function formatMoney(n: number, digits = 4): string {
  if (!Number.isFinite(n)) return "—";
  return `$${n.toFixed(digits)}`;
}

export function ReservedIpPricing() {
  const [pricingForm, setPricingForm] = useState<PricingForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [inventory, setInventory] = useState<InventoryRow[]>([]);

  const loadPricing = useCallback(async () => {
    const data = await apiClient.get<{
      pricing: {
        base_price_monthly: number;
        markup_price_monthly: number;
        is_active: boolean;
        notes: string | null;
        last_synced_at: string | null;
      };
    }>("/admin/reserved-ip-pricing");
    setPricingForm({
      base_price_monthly: Number(data.pricing.base_price_monthly),
      markup_price_monthly: Number(data.pricing.markup_price_monthly),
      is_active: Boolean(data.pricing.is_active),
      notes: data.pricing.notes || "",
      last_synced_at: data.pricing.last_synced_at,
    });
  }, []);

  const loadInventory = useCallback(async () => {
    const data = await apiClient.get<{ ips: InventoryRow[] }>(
      "/admin/reserved-ip-pricing/inventory",
    );
    setInventory(data.ips || []);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([loadPricing(), loadInventory()]);
    } catch (err) {
      console.error(err);
      toast.error("Failed to load reserved IP pricing");
    } finally {
      setLoading(false);
    }
  }, [loadPricing, loadInventory]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const onField = <K extends keyof PricingForm>(key: K, value: PricingForm[K]) => {
    setPricingForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const savePricing = async () => {
    if (!pricingForm) return;
    setSaving(true);
    try {
      await apiClient.put("/admin/reserved-ip-pricing", {
        base_price_monthly: pricingForm.base_price_monthly,
        markup_price_monthly: pricingForm.markup_price_monthly,
        is_active: pricingForm.is_active,
        notes: pricingForm.notes || null,
      });
      toast.success("Reserved IP pricing saved");
      await loadPricing();
    } catch (err) {
      console.error(err);
      toast.error("Failed to save reserved IP pricing");
    } finally {
      setSaving(false);
    }
  };

  const syncFromProvider = async () => {
    setSyncing(true);
    try {
      await apiClient.post("/admin/reserved-ip-pricing/sync", {});
      toast.success("Base price synced from provider");
      await loadPricing();
    } catch (err) {
      console.error(err);
      toast.error("Failed to sync base price from provider");
    } finally {
      setSyncing(false);
    }
  };

  if (loading || !pricingForm) {
    return (
      <div className="text-sm text-muted-foreground py-8">Loading pricing…</div>
    );
  }

  const customerMonthly =
    pricingForm.base_price_monthly + pricingForm.markup_price_monthly;
  const customerHourly = customerMonthly / HOURS_PER_MONTH;

  return (
    <div className="space-y-4">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Network className="h-5 w-5" /> Reserved IP Pricing
          </CardTitle>
          <CardDescription>
            Configure the base cost (what the upstream provider charges) and your
            markup per reserved IPv4 per month. Customer rate = base + markup.
            Billing runs hourly while reserved, whether or not a VPS currently uses the address.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={syncFromProvider}
              disabled={syncing}
            >
              <RefreshCw className={`h-4 w-4 mr-1 ${syncing ? "animate-spin" : ""}`} />
              Sync base from provider
            </Button>
            <Button variant="outline" size="sm" onClick={loadAll}>
              <RefreshCw className="h-4 w-4 mr-1" /> Refresh
            </Button>
            {pricingForm.last_synced_at && (
              <span className="text-xs text-muted-foreground self-center">
                Last synced{" "}
                {new Date(pricingForm.last_synced_at).toLocaleString()}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label>Base price / month (upstream cost)</Label>
              <Input
                type="number"
                step="0.0001"
                value={pricingForm.base_price_monthly}
                onChange={(e) =>
                  onField("base_price_monthly", parseFloat(e.target.value) || 0)
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                Synced from provider list price; you can override manually.
              </p>
            </div>
            <div>
              <Label>Markup / month (your margin)</Label>
              <Input
                type="number"
                step="0.0001"
                value={pricingForm.markup_price_monthly}
                onChange={(e) =>
                  onField(
                    "markup_price_monthly",
                    parseFloat(e.target.value) || 0,
                  )
                }
              />
              <p className="text-xs text-muted-foreground mt-1">
                Absolute dollar upcharge. Never overwritten by sync.
              </p>
            </div>
            <div className="flex flex-col">
              <Label>Active</Label>
              <div className="h-10 flex items-center">
                <Switch
                  checked={pricingForm.is_active}
                  onCheckedChange={(v) => onField("is_active", v)}
                />
                <span className="ml-3 text-sm text-muted-foreground">
                  {pricingForm.is_active
                    ? "Customers can reserve IPs"
                    : "Hidden from customers"}
                </span>
              </div>
            </div>
            <div>
              <Label>Notes</Label>
              <Textarea
                value={pricingForm.notes}
                onChange={(e) => onField("notes", e.target.value)}
                rows={2}
              />
            </div>
          </div>

          <div className="border border-border bg-muted/30 p-4 space-y-1">
            <div className="text-sm font-medium">Customer rate preview</div>
            <div className="text-sm text-muted-foreground">
              {formatMoney(pricingForm.base_price_monthly)} base +{" "}
              {formatMoney(pricingForm.markup_price_monthly)} markup ={" "}
              <span className="text-foreground font-semibold">
                {formatMoney(customerMonthly, 4)}/mo
              </span>{" "}
              (
              <span className="text-foreground font-semibold">
                {formatMoney(customerHourly, 6)}/hr
              </span>
              )
            </div>
          </div>

          <Button onClick={savePricing} disabled={saving}>
            {saving ? "Saving…" : "Save pricing"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Reserved IP inventory</CardTitle>
          <CardDescription>
            Active reserved IPs across organizations (read-only overview).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {inventory.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reserved IPs yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3">Address</th>
                    <th className="py-2 pr-3">Region</th>
                    <th className="py-2 pr-3">Org</th>
                    <th className="py-2 pr-3">Assigned VPS</th>
                    <th className="py-2 pr-3">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {inventory.map((row) => (
                    <tr key={row.id} className="border-b border-border/60">
                      <td className="py-2 pr-3 font-mono">{row.address}</td>
                      <td className="py-2 pr-3">{row.region}</td>
                      <td className="py-2 pr-3">
                        {row.organization_name || "—"}
                      </td>
                      <td className="py-2 pr-3">{row.vps_label || "—"}</td>
                      <td className="py-2 pr-3">{row.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
