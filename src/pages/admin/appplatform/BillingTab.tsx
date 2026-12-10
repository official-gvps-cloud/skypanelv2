import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/reui/badge";
import { StatCard } from "@/components/shared/stat-card";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";

export function BillingTab() {
  const qc = useQueryClient();
  const { formatPrice } = useMoneyFormat();
  const { data } = useQuery({
    queryKey: ["admin", "app-platform", "billing"],
    queryFn: async () => await apiClient.get("/admin/app-platform/billing/overview") as {
      wallets: any[];
      cycles: any[];
      revenue30d: number;
      suspendedCount: number;
    },
    refetchInterval: 30_000,
  });

  const retry = async (organizationId: string) => {
    try {
      const res = await apiClient.post(`/admin/app-platform/billing/${organizationId}/retry`, {}) as { attempted: number };
      toast.success(`Retried billing for ${res.attempted} server(s)`);
      await qc.invalidateQueries({ queryKey: ["admin", "app-platform", "billing"] });
    } catch (error: any) {
      toast.error(error?.message || "Retry failed");
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard title="Revenue (30d)" value={formatPrice(data?.revenue30d ?? 0)} context="paid billing cycles" />
        <StatCard title="Suspended servers" value={String(data?.suspendedCount ?? 0)} context="renewal failed" />
        <StatCard title="Organizations with app servers" value={String(data?.wallets.length ?? 0)} context="main wallet balance listed below" />
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Main wallet balances</h3>
        <div className="divide-y ring-1 ring-foreground/10">
          {(data?.wallets ?? []).map((w) => (
            <div key={w.organization_id} className="flex items-center justify-between px-4 py-2 text-sm">
              <span>{w.organization_name}</span>
              <span className="font-mono">{formatPrice(Number(w.balance))} {w.currency}</span>
            </div>
          ))}
          {(data?.wallets ?? []).length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No wallet activity yet.</p>}
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-medium">Billing cycles</h3>
        <div className="divide-y ring-1 ring-foreground/10 max-h-96 overflow-auto">
          {(data?.cycles ?? []).map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
              <span>{c.organization_name} · {c.plan_name} · {c.cycle_type}</span>
              <span className="flex items-center gap-2">
                <span className="font-mono">{formatPrice(Number(c.amount))}</span>
                <Badge variant={c.status === "paid" ? "default" : c.status === "failed" ? "destructive" : "secondary"}>{c.status}</Badge>
                {c.status === "failed" && (
                  <Button size="sm" variant="outline" onClick={() => void retry(c.organization_id)}>Retry</Button>
                )}
              </span>
            </div>
          ))}
          {(data?.cycles ?? []).length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">No billing cycles yet.</p>}
        </div>
      </div>
    </div>
  );
}
