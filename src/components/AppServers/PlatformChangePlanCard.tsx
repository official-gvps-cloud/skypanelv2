import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDownRight, ArrowUpRight, Loader2 } from "lucide-react";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { platformKeys, usePlatformPlans } from "@/hooks/usePlatform";
import { useWalletBalance } from "@/components/billing/useBillingData";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function diskGb(specs: any): number {
  const raw = specs?.disk ?? specs?.disk_gb;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Change plan (Linode resize) for an App Platform server. Upgrades apply
 * immediately and charge the prorated delta from the wallet; downgrades are
 * scheduled and applied at the next renewal at no extra charge.
 */
export function PlatformChangePlanCard({ server, onChanged }: { server: any; onChanged: () => void }) {
  const qc = useQueryClient();
  const { formatPrice } = useMoneyFormat();
  const { data: plansData } = usePlatformPlans();
  const wallet = useWalletBalance();
  const [open, setOpen] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [migrationType, setMigrationType] = useState<"warm" | "cold">("warm");
  const [allowAutoDiskResize, setAllowAutoDiskResize] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const plans = plansData?.plans ?? [];
  const current = plans.find((p: any) => p.id === server.plan_id) ?? null;
  const target = plans.find((p: any) => p.id === selectedPlanId) ?? null;
  const pendingPlan = plans.find((p: any) => p.id === server.pending_plan_id) ?? null;

  const blocked = !["ready", "degraded", "stopped"].includes(server.status);
  const warmAllowed = server.status === "ready";
  const isUpgrade = current && target ? Number(target.price_monthly) >= Number(current.price_monthly) : true;
  const monthlyDelta = current && target ? Number(target.price_monthly) - Number(current.price_monthly) : 0;
  const shrinksDisk = Boolean(current && target && diskGb(target.specifications) > 0 && diskGb(target.specifications) < diskGb(current.specifications));

  const proratedEstimate = useMemo(() => {
    if (!isUpgrade || monthlyDelta <= 0 || !server.period_start || !server.period_end) return 0;
    const start = new Date(server.period_start).getTime();
    const end = new Date(server.period_end).getTime();
    const now = Date.now();
    const total = end - start;
    if (!(total > 0)) return monthlyDelta;
    const remaining = Math.max(0, end - Math.max(now, start));
    return Math.round(monthlyDelta * (remaining / total) * 100) / 100;
  }, [isUpgrade, monthlyDelta, server.period_start, server.period_end]);

  useEffect(() => {
    if (!warmAllowed && open) setMigrationType("cold");
  }, [warmAllowed, open]);

  useEffect(() => {
    if (shrinksDisk) setAllowAutoDiskResize(false);
  }, [shrinksDisk]);

  const submit = async () => {
    if (!target || submitting) return;
    setSubmitting(true);
    try {
      const result = (await apiClient.post(`/platform/servers/${server.id}/resize`, {
        planId: target.id,
        migrationType,
        allowAutoDiskResize,
      })) as { applied?: string; charge?: number };
      if (result?.applied === "at_renewal") {
        toast.success(`Downgrade scheduled — ${target.name} applies at your next renewal`);
      } else {
        const charge = typeof result?.charge === "number" ? result.charge : proratedEstimate;
        toast.success(
          charge > 0
            ? `Plan change started — charged ${formatPrice(charge)} for the rest of this period`
            : "Plan change started",
        );
      }
      setOpen(false);
      setSelectedPlanId("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: platformKeys.server(server.id) }),
        qc.invalidateQueries({ queryKey: platformKeys.servers() }),
        qc.invalidateQueries({ queryKey: ["billing", "wallet"] }),
      ]);
      onChanged();
    } catch (error: any) {
      toast.error(error?.message || "Failed to change plan");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-lg border-l-2 border-l-primary/40 bg-card p-4 ring-1 ring-foreground/10 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-muted-foreground">Plan</div>
          <div className="text-sm">
            {server.plan_name || current?.name || "—"}
            {server.price_monthly != null ? ` · ${formatPrice(Number(server.price_monthly))} / month` : ""}
          </div>
        </div>
        <Button variant="outline" disabled={blocked} onClick={() => setOpen(true)}>
          Change plan
        </Button>
      </div>
      {blocked && (
        <p className="text-xs text-amber-600">Server is {server.status} — plan changes unlock once it settles.</p>
      )}
      {pendingPlan && (
        <p className="text-xs text-muted-foreground">
          Downgrade to <strong>{pendingPlan.name}</strong> scheduled
          {server.period_end ? ` — applies ${new Date(server.period_end).toLocaleDateString()}` : " — applies at renewal"}.
          Choosing another plan replaces it.
        </p>
      )}

      <Dialog open={open} onOpenChange={(next) => !submitting && setOpen(next)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Change plan</DialogTitle>
            <DialogDescription>
              Upgrades apply immediately (prorated charge from your wallet, brief migration).
              Downgrades apply at the next renewal at no extra charge.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="border p-3">
                <div className="text-xs text-muted-foreground">Current</div>
                <div className="font-medium">{server.plan_name || current?.name || "—"}</div>
                <div className="text-xs text-muted-foreground">
                  {formatPrice(Number(server.price_monthly ?? current?.price_monthly ?? 0))} / month
                </div>
              </div>
              <div className="border p-3">
                <div className="text-xs text-muted-foreground">Selected</div>
                <div className="font-medium">{target?.name ?? "—"}</div>
                <div className="text-xs text-muted-foreground">
                  {target ? `${formatPrice(Number(target.price_monthly))} / month` : "—"}
                </div>
              </div>
            </div>

            <div className="grid gap-2">
              {plans
                .filter((p: any) => p.id !== server.plan_id)
                .map((p: any) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlanId(p.id)}
                    className={`rounded-md border px-3 py-2 text-left ${
                      selectedPlanId === p.id ? "border-primary bg-primary/5" : "border-border"
                    }`}
                  >
                    <div className="text-sm font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatPrice(Number(p.price_monthly))} / month · {p.min_ram_mb} MB RAM
                    </div>
                  </button>
                ))}
            </div>

            {target && (
              <div
                className={`rounded-lg border-l-2 p-3 text-sm ${
                  isUpgrade
                    ? "border-l-emerald-500 bg-emerald-500/5"
                    : "border-l-amber-500 bg-amber-500/5"
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  {isUpgrade ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
                  {isUpgrade ? "Upgrade — applies now" : "Downgrade — applies at renewal"}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  {isUpgrade
                    ? monthlyDelta > 0
                      ? `+${formatPrice(monthlyDelta)} / month. Charged ≈${formatPrice(proratedEstimate)} today for the rest of this period, then the new rate at each renewal.`
                      : "Same monthly price — resized now at no extra charge."
                    : `−${formatPrice(Math.abs(monthlyDelta))} / month from your next renewal. No charge today.`
                  }
                </div>
              </div>
            )}

            {target && isUpgrade && (
              <>
                <div className="space-y-2">
                  <div className="text-xs text-muted-foreground">Migration type</div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!warmAllowed}
                      onClick={() => setMigrationType("warm")}
                      className={`rounded-md border px-3 py-2 text-left text-sm ${
                        migrationType === "warm" ? "border-primary bg-primary/5" : "border-border"
                      } ${!warmAllowed ? "opacity-50" : ""}`}
                    >
                      <div className="font-medium">Warm</div>
                      <div className="text-xs text-muted-foreground">Stays online; slower</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMigrationType("cold")}
                      className={`rounded-md border px-3 py-2 text-left text-sm ${
                        migrationType === "cold" ? "border-primary bg-primary/5" : "border-border"
                      }`}
                    >
                      <div className="font-medium">Cold</div>
                      <div className="text-xs text-muted-foreground">Brief downtime; faster</div>
                    </button>
                  </div>
                  {!warmAllowed && (
                    <p className="text-xs text-muted-foreground">Warm migration needs the server running — cold selected.</p>
                  )}
                </div>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium">Resize disks automatically</div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {shrinksDisk
                        ? "The target plan has a smaller disk — automatic resize is off and disks keep their current size."
                        : "Grows the disks to fill the new plan's allocation."}
                    </p>
                  </div>
                  <Switch
                    checked={allowAutoDiskResize && !shrinksDisk}
                    disabled={shrinksDisk}
                    onCheckedChange={setAllowAutoDiskResize}
                  />
                </div>
                <div className="text-xs text-muted-foreground">
                  Wallet balance: {formatPrice(wallet.data ?? 0)}
                  {proratedEstimate > (wallet.data ?? 0) && (
                    <span className="text-destructive"> — add funds to your wallet to cover today's charge.</span>
                  )}
                </div>
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button disabled={!target || submitting} onClick={() => void submit()}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {submitting
                ? "Applying…"
                : target
                  ? isUpgrade
                    ? "Upgrade now"
                    : "Schedule downgrade"
                  : "Select a plan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
