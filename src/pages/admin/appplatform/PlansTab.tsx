import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { DataGridColumnHeader } from "@/components/data-grid/data-grid-column-header";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { Frame, FrameFooter, FrameHeader, FramePanel, FrameTitle } from "@/components/shared/frame";
import { Badge } from "@/components/reui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Plus } from "lucide-react";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";

type CatalogVpsPlan = {
  id: string;
  name: string;
  provider_plan_id: string;
  base_price: number;
  specifications?: Record<string, unknown> | null;
};

const emptyForm = { name: "", slug: "", vps_plan_id: "", price_monthly: "20" };
const EMPTY_APP_PLANS: any[] = [];
const EMPTY_VPS_PLANS: CatalogVpsPlan[] = [];

function slugify(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

function memoryMbFromSpecs(specifications: Record<string, unknown> | null | undefined): number {
  const raw = specifications && typeof specifications === "object" ? specifications : {};
  const memory = Number(raw.memory ?? raw.memory_mb ?? 0);
  if (Number.isFinite(memory) && memory > 0) return Math.round(memory);
  const gb = Number(raw.memory_gb ?? 0);
  if (Number.isFinite(gb) && gb > 0) return Math.round(gb * 1024);
  return 0;
}

export function PlansTab() {
  const qc = useQueryClient();
  const { formatPrice } = useMoneyFormat();
  const { data: plansData } = useQuery({
    queryKey: ["admin", "app-platform", "plans"],
    queryFn: async () => await apiClient.get("/admin/app-platform/plans") as { plans: any[] },
  });
  const { data: vpsPlansData } = useQuery({
    queryKey: ["admin", "plans"],
    queryFn: async () => await apiClient.get("/admin/plans") as { plans: CatalogVpsPlan[] },
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState(emptyForm);

  const vpsPlans = vpsPlansData?.plans?.length ? vpsPlansData.plans : EMPTY_VPS_PLANS;
  const plans = plansData?.plans?.length ? plansData.plans : EMPTY_APP_PLANS;
  const selectedVps = vpsPlans.find((p) => p.id === form.vps_plan_id);
  const selectedMemory = memoryMbFromSpecs(selectedVps?.specifications);
  const catalogEmpty = vpsPlans.length === 0;
  const canSave = Boolean(form.name.trim() && form.slug.trim() && form.vps_plan_id && form.price_monthly);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["admin", "app-platform"] });

  const pickVpsPlan = (id: string) => {
    const plan = vpsPlans.find((row) => row.id === id);
    if (!plan) return;
    setForm((prev) => ({
      ...prev,
      vps_plan_id: plan.id,
      name: prev.name.trim() ? prev.name : plan.name,
      slug: prev.slug.trim() ? prev.slug : slugify(plan.name),
    }));
  };

  const openCreate = () => { setForm(emptyForm); setEditing(null); setCreateOpen(true); };
  const openEdit = (plan: any) => {
    setForm({ name: plan.name, slug: plan.slug, vps_plan_id: plan.vps_plan_id || "", price_monthly: String(plan.price_monthly) });
    setEditing(plan);
    setCreateOpen(true);
  };

  const save = async () => {
    if (!canSave) return;
    try {
      if (editing) {
        await apiClient.patch(`/admin/app-platform/plans/${editing.id}`, {
          name: form.name.trim(),
          price_monthly: Number(form.price_monthly),
        });
        toast.success("Plan updated");
      } else {
        await apiClient.post("/admin/app-platform/plans", {
          name: form.name.trim(),
          slug: form.slug.trim(),
          vps_plan_id: form.vps_plan_id,
          price_monthly: Number(form.price_monthly),
        });
        toast.success("Plan created");
      }
      setCreateOpen(false);
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save plan");
    }
  };

  const toggleActive = async (plan: any) => {
    try {
      await apiClient.patch(`/admin/app-platform/plans/${plan.id}`, { is_active: !plan.is_active });
      await invalidate();
    } catch (error: any) {
      toast.error(error?.message || "Failed to update plan");
    }
  };

  const columns = useMemo<ColumnDef<any>[]>(() => [
    {
      accessorKey: "name",
      header: ({ column }) => <DataGridColumnHeader title="Plan" column={column} />,
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.name}</div>
          <div className="font-mono text-xs text-muted-foreground">{row.original.linode_type}</div>
        </div>
      ),
    },
    {
      accessorKey: "price_monthly",
      header: ({ column }) => <DataGridColumnHeader title="Price" column={column} />,
      cell: ({ row }) => `${formatPrice(Number(row.original.price_monthly))}/mo`,
    },
    {
      accessorKey: "base_price_margin",
      header: () => "Margin",
      cell: ({ row }) => {
        const vps = vpsPlans.find((p) => p.id === row.original.vps_plan_id);
        if (!vps) return "—";
        const margin = Number(row.original.price_monthly) - Number(vps.base_price || 0);
        return <span className={margin < 0 ? "text-destructive" : "text-emerald-600"}>{formatPrice(margin)}/mo</span>;
      },
    },
    {
      accessorKey: "min_ram_mb",
      header: ({ column }) => <DataGridColumnHeader title="RAM" column={column} />,
      cell: ({ row }) => `${row.original.min_ram_mb} MB`,
    },
    {
      accessorKey: "is_active",
      header: ({ column }) => <DataGridColumnHeader title="Status" column={column} />,
      cell: ({ row }) => <Badge variant={row.original.is_active ? "default" : "secondary"}>{row.original.is_active ? "active" : "inactive"}</Badge>,
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => openEdit(row.original)}>Edit</Button>
          <Button size="sm" variant="outline" onClick={() => void toggleActive(row.original)}>
            {row.original.is_active ? "Deactivate" : "Activate"}
          </Button>
        </div>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [vpsPlans, formatPrice]);

  const table = useReactTable({
    data: plans,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (row) => row.id,
  });

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={openCreate} disabled={catalogEmpty}>
          <Plus className="mr-2 h-4 w-4" />
          New plan
        </Button>
      </div>
      <DataGrid
        table={table}
        recordCount={plans.length}
        emptyMessage={
          <Empty className="bg-transparent py-10">
            <EmptyHeader>
              <EmptyTitle>No plans yet</EmptyTitle>
              <EmptyDescription>Create a plan from an active VPS catalog entry.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
        tableLayout={{ dense: true, rowBorder: true, headerBackground: true, headerSticky: true, width: "auto" as const }}
        tableClassNames={{ header: "text-muted-foreground text-xs uppercase tracking-wide", body: "text-sm" }}
      >
        <Frame className="w-full border-l-2 border-l-primary/40" stacked dense>
          <FrameHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-3">
            <FrameTitle>Plans</FrameTitle>
            <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 tabular-nums">{plans.length}</Badge>
          </FrameHeader>
          <FramePanel className="p-0 shadow-none">
            <DataGridScrollArea><DataGridTable /></DataGridScrollArea>
          </FramePanel>
          <FrameFooter className="py-3 px-4 border-t border-border" />
        </Frame>
      </DataGrid>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit plan" : "New plan"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 min-w-0">
            <div className="space-y-1">
              <Label>Name</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            {!editing && (
              <div className="space-y-1">
                <Label>Slug</Label>
                <Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
              </div>
            )}
            {!editing && (
              <div className="space-y-1">
                <Label>VPS plan</Label>
                <Select value={form.vps_plan_id || undefined} onValueChange={pickVpsPlan} disabled={catalogEmpty}>
                  <SelectTrigger className="w-full min-w-0">
                    <SelectValue placeholder={catalogEmpty ? "No VPS plans defined" : "Select a VPS plan"} />
                  </SelectTrigger>
                  <SelectContent>
                    {vpsPlans.map((plan) => (
                      <SelectItem key={plan.id} value={plan.id}>
                        {plan.name} — {plan.provider_plan_id} · {memoryMbFromSpecs(plan.specifications)} MB
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedVps && (
                  <p className="text-xs text-muted-foreground">
                    Linode type {selectedVps.provider_plan_id}{selectedMemory > 0 ? ` · ${selectedMemory} MB` : ""} · COGS {formatPrice(Number(selectedVps.base_price))}/mo
                  </p>
                )}
              </div>
            )}
            <div className="space-y-1">
              <Label>Monthly price</Label>
              <Input value={form.price_monthly} onChange={(e) => setForm({ ...form, price_monthly: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button disabled={!canSave} onClick={() => void save()}>{editing ? "Save" : "Create plan"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
