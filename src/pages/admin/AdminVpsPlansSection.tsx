import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Edit,
  Globe,
  Plus,
  Search,
  Server,
  Trash2,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { apiClient } from "@/lib/api";
import { useCategoryDisplayName } from "@/hooks/useCategoryMappings";
import { AdminPage } from "@/components/admin/AdminPage";
import { VPSPlanWizard } from "@/components/admin/VPSPlanWizard";
import { VPSPlanRegionWizard } from "@/components/admin/VPSPlanRegionWizard";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

// ── Types (locally defined — mirrors AdminServersSection's pattern of not
// importing shapes back out of Admin.tsx) ──────────────────────────────────

export interface PlanProvider {
  id: string;
  name: string;
  type: string;
  active: boolean;
  allowed_regions?: string[] | null;
}

export interface LinodeType {
  id: string;
  label: string;
  disk: number;
  memory: number;
  vcpus: number;
  transfer: number;
  price: { hourly: number; monthly: number };
  backup_price_monthly?: number;
  backup_price_hourly?: number;
  type_class: string;
}

export interface LinodeRegion {
  id: string;
  label: string;
  country: string;
  capabilities: string[];
  status: string;
}

export interface VPSPlan {
  id: string;
  provider_id: string;
  name: string;
  provider_plan_id: string;
  base_price: number;
  markup_price: number;
  backup_price_monthly?: number;
  backup_price_hourly?: number;
  backup_upcharge_monthly?: number;
  backup_upcharge_hourly?: number;
  daily_backups_enabled?: boolean;
  weekly_backups_enabled?: boolean;
  specifications: Record<string, unknown>;
  type_class?: string;
  regions?: Array<{ region_id: string }>;
  active: boolean;
  created_at: string;
  updated_at: string;
  provider_name?: string;
  provider_type?: string;
}

export interface NewVPSPlanState {
  name: string;
  description: string;
  selectedProviderId: string;
  selectedType: string;
  markupPrice: number;
  backupPriceMonthly: number | string;
  backupPriceHourly: number | string;
  backupUpchargeMonthly: number | string;
  backupUpchargeHourly: number | string;
  dailyBackupsEnabled: boolean;
  weeklyBackupsEnabled: boolean;
  active: boolean;
  selectedRegions: string[];
}

export type EditablePlanState = Partial<VPSPlan>;

// ── Small pure helpers (also local — same rationale) ───────────────────────

const BACKUP_POLICY_TOOLTIP_TEXT =
  "Linode runs automatic daily backups; this policy controls what frequency SkyPanel exposes during provisioning/billing.";

const getBackupPolicyLabel = (dailyBackupsEnabled: boolean, weeklyBackupsEnabled: boolean): string => {
  if (dailyBackupsEnabled && weeklyBackupsEnabled) return "Policy: Daily + Weekly";
  if (dailyBackupsEnabled && !weeklyBackupsEnabled) return "Policy: Daily";
  if (!dailyBackupsEnabled && weeklyBackupsEnabled) return "Policy: Weekly";
  return "Policy: Disabled";
};

const parseSpecNumber = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
};

const formatPlanMemory = (memoryMb: number): string =>
  memoryMb >= 1024 && memoryMb % 1024 === 0 ? `${memoryMb / 1024} GB RAM` : `${memoryMb} MB RAM`;

const formatPlanDisk = (diskMb: number): string =>
  diskMb >= 1024 ? `${Math.round(diskMb / 1024)} GB Storage` : `${diskMb} MB Storage`;

const formatPlanTransfer = (transferGb: number): string =>
  transferGb >= 1000 ? `${transferGb / 1000} TB Transfer` : `${transferGb} GB Transfer`;

const getPlanResourceSummary = (plan: VPSPlan, linodeTypes: LinodeType[]): string[] => {
  const specRecord =
    plan.specifications && typeof plan.specifications === "object"
      ? (plan.specifications as Record<string, unknown>)
      : null;
  const upstreamType = linodeTypes.find((type) => type.id === plan.provider_plan_id);

  const vcpus =
    parseSpecNumber(specRecord?.vcpus) ?? parseSpecNumber(specRecord?.cpu) ?? parseSpecNumber(specRecord?.cores) ?? upstreamType?.vcpus;
  const memory =
    parseSpecNumber(specRecord?.memory) ?? parseSpecNumber(specRecord?.memory_mb) ?? parseSpecNumber(specRecord?.ram) ?? upstreamType?.memory;
  const disk =
    parseSpecNumber(specRecord?.disk) ?? parseSpecNumber(specRecord?.storage) ?? parseSpecNumber(specRecord?.storage_gb) ?? upstreamType?.disk;
  const transfer = parseSpecNumber(specRecord?.transfer) ?? parseSpecNumber(specRecord?.bandwidth) ?? upstreamType?.transfer;

  return [
    typeof vcpus === "number" ? `${vcpus} vCPU` : null,
    typeof memory === "number" ? formatPlanMemory(memory) : null,
    typeof disk === "number" ? formatPlanDisk(disk) : null,
    typeof transfer === "number" ? formatPlanTransfer(transfer) : null,
  ].filter((value): value is string => Boolean(value));
};

const CategoryLabel: React.FC<{ category: string }> = ({ category }) => {
  const displayName = useCategoryDisplayName(category);
  return <>{displayName}</>;
};

const PLAN_CATEGORY_OPTIONS = [
  { value: "standard", label: "Standard" },
  { value: "dedicated", label: "Dedicated" },
  { value: "premium", label: "Premium" },
  { value: "gpu", label: "GPU" },
  { value: "accelerated", label: "Accelerated" },
  { value: "highmem", label: "High Memory" },
  { value: "nanode", label: "Nanode" },
];

type PlanStatusFilter = "all" | "active" | "inactive";

const EMPTY_NEW_VPS_PLAN: NewVPSPlanState = {
  name: "",
  description: "",
  selectedProviderId: "",
  selectedType: "",
  markupPrice: 0,
  backupPriceMonthly: "",
  backupPriceHourly: "",
  backupUpchargeMonthly: "",
  backupUpchargeHourly: "",
  dailyBackupsEnabled: false,
  weeklyBackupsEnabled: true,
  active: true,
  selectedRegions: [],
};

/** `/admin#vps-plans` — self-contained plans / types / regions CRUD + wizards. */
export const AdminVpsPlansSection: React.FC = () => {
  const plansPerPage = 10;

  const [providers, setProviders] = useState<PlanProvider[]>([]);
  const [plans, setPlans] = useState<VPSPlan[]>([]);
  const [linodeTypes, setLinodeTypes] = useState<LinodeType[]>([]);
  const [linodeRegions, setLinodeRegions] = useState<LinodeRegion[]>([]);

  const [planProviderFilter, setPlanProviderFilter] = useState("all");
  const [planTypeFilter, setPlanTypeFilter] = useState("all");
  const [providerPlanPages, setProviderPlanPages] = useState<Record<string, number>>({});

  const [editPlanId, setEditPlanId] = useState<string | null>(null);
  const [editPlan, setEditPlan] = useState<EditablePlanState>({});
  const [showAddVPSPlan, setShowAddVPSPlan] = useState(false);
  const [newVPSPlan, setNewVPSPlan] = useState<NewVPSPlanState>(EMPTY_NEW_VPS_PLAN);
  const [deletePlanId, setDeletePlanId] = useState<string | null>(null);
  const [regionEditPlanId, setRegionEditPlanId] = useState<string | null>(null);
  const [regionEditWizardOpen, setRegionEditWizardOpen] = useState(false);
  const [regionEditSaving, setRegionEditSaving] = useState(false);

  const [planSearch, setPlanSearch] = useState("");
  const [planStatusFilter, setPlanStatusFilter] = useState<PlanStatusFilter>("all");

  const [selectedPlanIds, setSelectedPlanIds] = useState<Set<string>>(new Set());
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [repriceDialogOpen, setRepriceDialogOpen] = useState(false);
  const [repriceMode, setRepriceMode] = useState<"set" | "percent">("set");
  const [repriceValue, setRepriceValue] = useState("");

  const fetchProviders = useCallback(async () => {
    try {
      const data = await apiClient.get<{ providers: PlanProvider[] }>("/admin/providers");
      setProviders(data.providers || []);
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  }, []);

  const fetchPlans = useCallback(async () => {
    try {
      const data = await apiClient.get<{ plans: VPSPlan[] }>("/admin/plans");
      setPlans(data.plans || []);
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  }, []);

  const fetchLinodeTypes = useCallback(async () => {
    try {
      const data = await apiClient.get<{ plans: LinodeType[] }>("/admin/upstream/plans");
      setLinodeTypes(data.plans || []);
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  }, []);

  const fetchLinodeRegions = useCallback(async () => {
    try {
      const data = await apiClient.get<{ regions: LinodeRegion[] }>("/admin/upstream/regions");
      setLinodeRegions(data.regions || []);
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  }, []);

  useEffect(() => {
    void fetchPlans();
    void fetchProviders();
    void fetchLinodeTypes();
    void fetchLinodeRegions();
  }, [fetchPlans, fetchProviders, fetchLinodeTypes, fetchLinodeRegions]);

  const savePlan = async () => {
    if (!editPlanId) return;
    try {
      const data = await apiClient.put<{ plan: VPSPlan }>(`/admin/plans/${editPlanId}`, {
        name: editPlan.name,
        base_price: editPlan.base_price,
        markup_price: editPlan.markup_price,
        backup_price_monthly: editPlan.backup_price_monthly || 0,
        backup_price_hourly: editPlan.backup_price_hourly || 0,
        backup_upcharge_monthly: editPlan.backup_upcharge_monthly || 0,
        backup_upcharge_hourly: editPlan.backup_upcharge_hourly || 0,
        daily_backups_enabled: editPlan.daily_backups_enabled,
        weekly_backups_enabled: editPlan.weekly_backups_enabled,
        active: editPlan.active,
      });
      setPlans((prev) => prev.map((p) => (p.id === editPlanId ? data.plan : p)));
      setEditPlanId(null);
      setEditPlan({});
      toast.short("Plan updated");
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  };

  const openRegionEditWizard = (planId: string) => {
    setRegionEditPlanId(planId);
    setRegionEditWizardOpen(true);
  };

  const handleRegionEditWizardOpenChange = (open: boolean) => {
    setRegionEditWizardOpen(open);
    if (!open && !regionEditSaving) {
      setRegionEditPlanId(null);
    }
  };

  const savePlanRegions = async (regions: string[]) => {
    if (!regionEditPlanId) return;
    setRegionEditSaving(true);
    try {
      const work = apiClient.put(`/admin/plans/${regionEditPlanId}`, { regions });
      toast.promise(work, {
        loading: "Updating plan regions…",
        success: "Plan regions updated",
        error: (e: any) => e?.message || "Failed to update plan regions",
      });
      await work;
      await fetchPlans();
      setRegionEditWizardOpen(false);
      setRegionEditPlanId(null);
    } catch (e: any) {
      console.error("Plan regions update failed:", e);
    } finally {
      setRegionEditSaving(false);
    }
  };

  const createVPSPlan = async () => {
    if (!newVPSPlan.selectedProviderId) {
      toast.error("Please select a provider");
      return;
    }
    if (!newVPSPlan.selectedType) {
      toast.error("Please select a plan type");
      return;
    }

    const selectedType = linodeTypes.find((t) => t.id === newVPSPlan.selectedType);
    if (!selectedType) {
      toast.error("Selected plan type not found");
      return;
    }

    const selectedProvider = providers.find((p) => p.id === newVPSPlan.selectedProviderId);
    if (!selectedProvider) {
      toast.error("Selected provider not found. Please refresh and try again.");
      return;
    }

    try {
      const data = await apiClient.post<{ plan: VPSPlan }>("/admin/plans", {
        provider_id: selectedProvider.id,
        name:
          newVPSPlan.name && newVPSPlan.name.trim().length > 0
            ? newVPSPlan.name.trim()
            : selectedType.label,
        provider_plan_id: selectedType.id,
        base_price: selectedType.price.monthly,
        markup_price: newVPSPlan.markupPrice,
        backup_price_monthly:
          parseFloat(String(newVPSPlan.backupPriceMonthly)) ||
          selectedType.backup_price_monthly ||
          0,
        backup_price_hourly:
          parseFloat(String(newVPSPlan.backupPriceHourly)) ||
          selectedType.backup_price_hourly ||
          0,
        backup_upcharge_monthly: parseFloat(String(newVPSPlan.backupUpchargeMonthly)) || 0,
        backup_upcharge_hourly: parseFloat(String(newVPSPlan.backupUpchargeHourly)) || 0,
        daily_backups_enabled: newVPSPlan.dailyBackupsEnabled,
        weekly_backups_enabled: newVPSPlan.weeklyBackupsEnabled,
        specifications: {
          vcpus: selectedType.vcpus,
          memory: selectedType.memory,
          disk: selectedType.disk,
          transfer: selectedType.transfer,
          type_class: selectedType.type_class,
        },
        type_class: selectedType.type_class,
        regions: newVPSPlan.selectedRegions,
        active: newVPSPlan.active,
      });
      setPlans((prev) => [data.plan, ...prev]);
      setNewVPSPlan(EMPTY_NEW_VPS_PLAN);
      setShowAddVPSPlan(false);
      toast.short("VPS plan created successfully");
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  };

  const deleteVPSPlan = async (planId: string) => {
    try {
      await apiClient.delete(`/admin/plans/${planId}`);
      setPlans((prev) => prev.filter((p) => p.id !== planId));
      setDeletePlanId(null);
      toast.short("VPS plan deleted");
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  };

  const allowedLinodeRegions = useMemo(() => {
    const linodeProvider = providers.find((p) => p.type === "linode" && p.active);
    const allowedIds =
      linodeProvider && Array.isArray(linodeProvider.allowed_regions) ? linodeProvider.allowed_regions : [];
    if (!allowedIds.length) return [];
    const set = new Set(allowedIds);
    return linodeRegions.filter((r) => set.has(r.id));
  }, [providers, linodeRegions]);

  const filteredPlans = useMemo(() => {
    let result = plans;

    if (planProviderFilter !== "all") {
      result = result.filter((plan) => plan.provider_id === planProviderFilter);
    }
    if (planTypeFilter !== "all") {
      result = result.filter((plan) => (plan.type_class || "").toLowerCase().trim() === planTypeFilter.toLowerCase());
    }
    if (planStatusFilter !== "all") {
      result = result.filter((plan) => (planStatusFilter === "active" ? plan.active : !plan.active));
    }
    const term = planSearch.trim().toLowerCase();
    if (term) {
      result = result.filter((plan) => {
        const haystack = [plan.name, plan.provider_name, plan.type_class, plan.provider_plan_id]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(term);
      });
    }

    return result;
  }, [plans, planProviderFilter, planTypeFilter, planStatusFilter, planSearch]);

  const groupedPlans = useMemo(() => {
    const groups: Record<string, VPSPlan[]> = {};
    filteredPlans.forEach((plan) => {
      const groupKey = `${plan.provider_id || "unknown"}-${plan.type_class || "standard"}`;
      if (!groups[groupKey]) groups[groupKey] = [];
      groups[groupKey].push(plan);
    });
    return groups;
  }, [filteredPlans]);

  const regionEditPlan = useMemo(
    () => plans.find((plan) => plan.id === regionEditPlanId) ?? null,
    [plans, regionEditPlanId],
  );

  const emptyStateMessage =
    planProviderFilter === "all" && planTypeFilter === "all"
      ? "No plans available"
      : planProviderFilter !== "all" && planTypeFilter !== "all"
        ? "No plans for selected provider and category"
        : planProviderFilter !== "all"
          ? "No plans for selected provider"
          : "No plans for selected category";

  // ── Selection ─────────────────────────────────────────────────────────
  const toggleSelectPlan = (id: string, checked: boolean) => {
    setSelectedPlanIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const allVisibleSelected = filteredPlans.length > 0 && filteredPlans.every((p) => selectedPlanIds.has(p.id));

  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedPlanIds(checked ? new Set(filteredPlans.map((p) => p.id)) : new Set());
  };

  const clearSelection = () => setSelectedPlanIds(new Set());

  // ── Bulk actions ──────────────────────────────────────────────────────
  const applyBulkResult = (rows: Array<{ id: string; active?: boolean; markup_price?: number }>) => {
    setPlans((prev) =>
      prev.map((plan) => {
        const updated = rows.find((row) => row.id === plan.id);
        if (!updated) return plan;
        return {
          ...plan,
          ...(typeof updated.active === "boolean" ? { active: updated.active } : {}),
          ...(typeof updated.markup_price !== "undefined" ? { markup_price: Number(updated.markup_price) } : {}),
        };
      }),
    );
  };

  const runBulkStatus = async (action: "activate" | "deactivate") => {
    if (selectedPlanIds.size === 0) return;
    setBulkActionLoading(true);
    try {
      const work = apiClient.post<{ plans: Array<{ id: string; active: boolean }> }>("/admin/plans/bulk", {
        ids: Array.from(selectedPlanIds),
        action,
      });
      toast.promise(work, {
        loading: `${action === "activate" ? "Activating" : "Deactivating"} ${selectedPlanIds.size} plan(s)…`,
        success: `${selectedPlanIds.size} plan(s) ${action === "activate" ? "activated" : "deactivated"}`,
        error: (e: any) => e?.message || "Bulk update failed",
      });
      const data = await work;
      applyBulkResult(data.plans);
      clearSelection();
    } catch (e: any) {
      console.error("Bulk plan status update failed:", e);
    } finally {
      setBulkActionLoading(false);
    }
  };

  const submitReprice = async () => {
    if (selectedPlanIds.size === 0) return;
    const value = parseFloat(repriceValue);
    if (Number.isNaN(value)) {
      toast.error("Enter a valid number");
      return;
    }
    setBulkActionLoading(true);
    try {
      const work = apiClient.post<{ plans: Array<{ id: string; markup_price: number }> }>("/admin/plans/bulk", {
        ids: Array.from(selectedPlanIds),
        action: "reprice",
        markupAdjustment: { type: repriceMode, value },
      });
      toast.promise(work, {
        loading: `Repricing ${selectedPlanIds.size} plan(s)…`,
        success: `${selectedPlanIds.size} plan(s) repriced`,
        error: (e: any) => e?.message || "Reprice failed",
      });
      const data = await work;
      applyBulkResult(data.plans);
      clearSelection();
      setRepriceDialogOpen(false);
      setRepriceValue("");
    } catch (e: any) {
      console.error("Bulk reprice failed:", e);
    } finally {
      setBulkActionLoading(false);
    }
  };

  return (
    <AdminPage
      description="Curate what customers see when provisioning infrastructure"
      cta={{
        label: "Add VPS Plan",
        icon: Plus,
        onClick: () => setShowAddVPSPlan(true),
      }}
    >
      <div className="grid gap-3 border bg-background/50 p-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex flex-col gap-2 xl:col-span-1">
          <Label htmlFor="plan-search" className="text-xs font-medium">
            Search
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="plan-search"
              placeholder="Name, provider, category…"
              value={planSearch}
              onChange={(e) => setPlanSearch(e.target.value)}
              className="pl-9"
            />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="plan-provider-filter" className="text-xs font-medium">
            Filter by Provider
          </Label>
          <Select value={planProviderFilter} onValueChange={setPlanProviderFilter}>
            <SelectTrigger id="plan-provider-filter" className="w-full">
              <SelectValue placeholder="All providers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Providers</SelectItem>
              {providers.map((provider) => (
                <SelectItem key={provider.id} value={provider.id}>
                  {provider.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="plan-type-filter" className="text-xs font-medium">
            Filter by Category
          </Label>
          <Select value={planTypeFilter} onValueChange={setPlanTypeFilter}>
            <SelectTrigger id="plan-type-filter" className="w-full">
              <SelectValue placeholder="All categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {PLAN_CATEGORY_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="plan-status-filter" className="text-xs font-medium">
            Status
          </Label>
          <Select value={planStatusFilter} onValueChange={(v) => setPlanStatusFilter(v as PlanStatusFilter)}>
            <SelectTrigger id="plan-status-filter" className="w-full">
              <SelectValue placeholder="All" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="active">Active only</SelectItem>
              <SelectItem value="inactive">Inactive only</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {selectedPlanIds.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border border-primary/30 bg-primary/5 p-3">
          <span className="text-sm font-medium">
            {selectedPlanIds.size} plan{selectedPlanIds.size === 1 ? "" : "s"} selected
          </span>
          <div className="flex flex-wrap gap-2 ml-auto">
            <Button size="sm" variant="outline" disabled={bulkActionLoading} onClick={() => runBulkStatus("activate")}>
              Activate
            </Button>
            <Button size="sm" variant="outline" disabled={bulkActionLoading} onClick={() => runBulkStatus("deactivate")}>
              Deactivate
            </Button>
            <Button size="sm" variant="outline" disabled={bulkActionLoading} onClick={() => setRepriceDialogOpen(true)}>
              Reprice…
            </Button>
            <Button size="sm" variant="ghost" onClick={clearSelection}>
              Clear
            </Button>
          </div>
        </div>
      )}

      <div className="px-0">
        {/* Mobile/Card View (keep active through tablet sizes) */}
        <div className="2xl:hidden space-y-4">
          <div className="flex items-center gap-2 px-1">
            <Checkbox checked={allVisibleSelected} onCheckedChange={(c) => toggleSelectAllVisible(Boolean(c))} />
            <span className="text-xs text-muted-foreground">Select all visible</span>
          </div>
          {filteredPlans.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">{emptyStateMessage}</div>
          ) : (
            Object.entries(groupedPlans).map(([groupKey, groupPlans]) => {
              const currentPage = providerPlanPages[groupKey] || 1;
              const totalPages = Math.ceil(groupPlans.length / plansPerPage);
              const startIndex = (currentPage - 1) * plansPerPage;
              const paginatedPlans = groupPlans.slice(startIndex, startIndex + plansPerPage);

              return (
                <div key={groupKey} className="space-y-3">
                  <div className="flex items-center justify-between px-2">
                    <div className="flex items-center gap-2">
                      <Server className="h-4 w-4 text-muted-foreground" />
                      <span className="font-semibold text-sm">{groupPlans[0]?.provider_name || "Cloud Provider"}</span>
                      <Badge variant="outline" className="ml-1">
                        {groupPlans.length} {groupPlans.length === 1 ? "plan" : "plans"}
                      </Badge>
                    </div>
                    {totalPages > 1 && (
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setProviderPlanPages((prev) => ({ ...prev, [groupKey]: Math.max(1, currentPage - 1) }))
                          }
                          disabled={currentPage === 1}
                          className="h-7 px-2"
                        >
                          Previous
                        </Button>
                        <span className="text-xs text-muted-foreground px-1">
                          {currentPage}/{totalPages}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setProviderPlanPages((prev) => ({
                              ...prev,
                              [groupKey]: Math.min(totalPages, currentPage + 1),
                            }))
                          }
                          disabled={currentPage === totalPages}
                          className="h-7 px-2"
                        >
                          Next
                        </Button>
                      </div>
                    )}
                  </div>

                  {paginatedPlans.map((plan) => {
                    const isEditing = editPlanId === plan.id;
                    const planProvider = providers.find((p) => p.id === plan.provider_id);
                    const resourceSummary = getPlanResourceSummary(plan, linodeTypes);

                    return (
                      <Card key={plan.id} className="overflow-hidden border-l-2 border-l-primary/40">
                        <CardContent className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 flex-1">
                              <Checkbox
                                checked={selectedPlanIds.has(plan.id)}
                                onCheckedChange={(c) => toggleSelectPlan(plan.id, Boolean(c))}
                                className="mt-1"
                              />
                              {isEditing ? (
                                <Input
                                  value={(editPlan.name as string | undefined) ?? plan.name}
                                  onChange={(e) => setEditPlan((prev) => ({ ...prev, name: e.target.value }))}
                                  className="flex-1"
                                />
                              ) : (
                                <div className="flex-1">
                                  <h3 className="font-semibold text-sm">{plan.name}</h3>
                                  {(planProvider?.name || plan.provider_name) && (
                                    <p className="text-xs text-muted-foreground mt-1">
                                      {planProvider?.name || plan.provider_name}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                            <Badge variant={plan.active ? "default" : "secondary"} className="shrink-0">
                              {plan.active ? "Active" : "Inactive"}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Category:</span>
                            <Badge variant="secondary" className="text-xs">
                              <CategoryLabel category={plan.type_class || "standard"} />
                            </Badge>
                          </div>

                          {resourceSummary.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {resourceSummary.map((item) => (
                                <Badge key={`${plan.id}-${item}`} variant="outline" className="text-[11px]">
                                  {item}
                                </Badge>
                              ))}
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-3 pt-2 border-t">
                            <div>
                              <p className="text-xs text-muted-foreground mb-1">Base Price</p>
                              {isEditing ? (
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={(editPlan.base_price as number | undefined) ?? plan.base_price}
                                  onChange={(e) =>
                                    setEditPlan((prev) => ({ ...prev, base_price: parseFloat(e.target.value) }))
                                  }
                                  className="h-8"
                                />
                              ) : (
                                <p className="text-sm font-medium">${Number(plan.base_price).toFixed(6)}</p>
                              )}
                            </div>
                            <div>
                              <p className="text-xs text-muted-foreground mb-1">Markup</p>
                              {isEditing ? (
                                <Input
                                  type="number"
                                  step="0.01"
                                  value={(editPlan.markup_price as number | undefined) ?? plan.markup_price}
                                  onChange={(e) =>
                                    setEditPlan((prev) => ({ ...prev, markup_price: parseFloat(e.target.value) }))
                                  }
                                  className="h-8"
                                />
                              ) : (
                                <p className="text-sm font-medium">${Number(plan.markup_price).toFixed(6)}</p>
                              )}
                            </div>
                          </div>

                          {planProvider && (
                            <div className="pt-2 border-t">
                              <p className="text-xs text-muted-foreground">
                                Provider ID: <span className="font-mono text-foreground">{plan.provider_plan_id}</span>
                              </p>
                              {(Number(plan.backup_price_monthly) || 0) > 0 && (
                                <p className="text-xs text-muted-foreground mt-1">
                                  Backups:{" "}
                                  <span className="text-foreground">
                                    ${(Number(plan.backup_price_monthly) + Number(plan.backup_upcharge_monthly || 0)).toFixed(6)}/mo
                                  </span>
                                </p>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap gap-2 pt-2 border-t">
                            {isEditing ? (
                              <>
                                <Button size="sm" onClick={savePlan} className="flex-1">
                                  Save
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditPlanId(null);
                                    setEditPlan({});
                                  }}
                                  className="flex-1"
                                >
                                  Cancel
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button size="sm" variant="secondary" onClick={() => openRegionEditWizard(plan.id)} className="flex-1">
                                  <Globe className="h-4 w-4 mr-1" /> Regions
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditPlanId(plan.id);
                                    setEditPlan({
                                      name: plan.name,
                                      base_price: plan.base_price,
                                      markup_price: plan.markup_price,
                                      backup_price_monthly: plan.backup_price_monthly || 0,
                                      backup_price_hourly: plan.backup_price_hourly || 0,
                                      backup_upcharge_monthly: plan.backup_upcharge_monthly || 0,
                                      backup_upcharge_hourly: plan.backup_upcharge_hourly || 0,
                                      daily_backups_enabled: plan.daily_backups_enabled ?? false,
                                      weekly_backups_enabled: plan.weekly_backups_enabled ?? true,
                                      active: plan.active,
                                    });
                                  }}
                                  className="flex-1"
                                >
                                  <Edit className="h-4 w-4 mr-1" /> Edit
                                </Button>
                                <Button size="sm" variant="destructive" onClick={() => setDeletePlanId(plan.id)} className="flex-1">
                                  <Trash2 className="h-4 w-4 mr-1" /> Delete
                                </Button>
                              </>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {/* Table View for large/desktop only (use 2xl breakpoint) */}
        <ScrollArea className="hidden 2xl:block whitespace-nowrap">
          {filteredPlans.length === 0 ? (
            <div className="py-10 text-center text-muted-foreground">{emptyStateMessage}</div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8">
                    <Checkbox checked={allVisibleSelected} onCheckedChange={(c) => toggleSelectAllVisible(Boolean(c))} />
                  </TableHead>
                  <TableHead className="min-w-[10rem]">Name</TableHead>
                  <TableHead className="min-w-[8rem]">Provider</TableHead>
                  <TableHead className="min-w-[14rem]">Resources</TableHead>
                  <TableHead className="min-w-[6rem]">Category</TableHead>
                  <TableHead className="min-w-[6rem]">Base Price</TableHead>
                  <TableHead className="min-w-[6rem]">Markup</TableHead>
                  <TableHead className="min-w-[8rem]">Backup Price</TableHead>
                  <TableHead className="min-w-[6rem]">Backups</TableHead>
                  <TableHead className="w-24">Active</TableHead>
                  <TableHead className="w-44 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <React.Fragment>
                  {Object.entries(groupedPlans).map(([groupKey, groupPlans]) => {
                    const currentPage = providerPlanPages[groupKey] || 1;
                    const totalPages = Math.ceil(groupPlans.length / plansPerPage);
                    const startIndex = (currentPage - 1) * plansPerPage;
                    const paginatedPlans = groupPlans.slice(startIndex, startIndex + plansPerPage);

                    return (
                      <React.Fragment key={groupKey}>
                        <TableRow className="bg-muted/50 hover:bg-muted/50">
                          <TableCell colSpan={11} className="py-3 font-semibold">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Server className="h-4 w-4 text-muted-foreground" />
                                {groupPlans[0]?.provider_name || "Cloud Provider"}
                                <Badge variant="outline" className="ml-2">
                                  {groupPlans.length} {groupPlans.length === 1 ? "plan" : "plans"}
                                </Badge>
                              </div>
                              {totalPages > 1 && (
                                <div className="flex items-center gap-2">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      setProviderPlanPages((prev) => ({ ...prev, [groupKey]: Math.max(1, currentPage - 1) }))
                                    }
                                    disabled={currentPage === 1}
                                  >
                                    Previous
                                  </Button>
                                  <span className="text-xs text-muted-foreground">
                                    Page {currentPage} of {totalPages}
                                  </span>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                      setProviderPlanPages((prev) => ({
                                        ...prev,
                                        [groupKey]: Math.min(totalPages, currentPage + 1),
                                      }))
                                    }
                                    disabled={currentPage === totalPages}
                                  >
                                    Next
                                  </Button>
                                </div>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                        {paginatedPlans.map((plan) => {
                          const isEditing = editPlanId === plan.id;
                          const planProvider = providers.find((p) => p.id === plan.provider_id);
                          const resourceSummary = getPlanResourceSummary(plan, linodeTypes);

                          return (
                            <TableRow key={plan.id} className="align-top">
                              <TableCell>
                                <Checkbox
                                  checked={selectedPlanIds.has(plan.id)}
                                  onCheckedChange={(c) => toggleSelectPlan(plan.id, Boolean(c))}
                                />
                              </TableCell>
                              <TableCell>
                                {isEditing ? (
                                  <Input
                                    value={(editPlan.name as string | undefined) ?? plan.name}
                                    onChange={(e) => setEditPlan((prev) => ({ ...prev, name: e.target.value }))}
                                    className="w-full"
                                  />
                                ) : (
                                  <span className="text-sm text-foreground">{plan.name}</span>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-col gap-1">
                                  <span className="text-sm text-foreground font-medium">
                                    {planProvider?.name || plan.provider_name || "Unknown"}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell>
                                {resourceSummary.length > 0 ? (
                                  <div className="flex flex-wrap gap-2">
                                    {resourceSummary.map((item) => (
                                      <Badge key={`${plan.id}-${item}`} variant="outline" className="text-[11px]">
                                        {item}
                                      </Badge>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-sm text-muted-foreground">No specs available</span>
                                )}
                              </TableCell>
                              <TableCell>
                                <Badge variant="secondary">
                                  <CategoryLabel category={plan.type_class || "standard"} />
                                </Badge>
                              </TableCell>
                              <TableCell>
                                {isEditing ? (
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={(editPlan.base_price as number | undefined) ?? plan.base_price}
                                    onChange={(e) =>
                                      setEditPlan((prev) => ({ ...prev, base_price: parseFloat(e.target.value) }))
                                    }
                                    className="max-w-[6rem]"
                                  />
                                ) : (
                                  <span className="text-sm text-muted-foreground">${Number(plan.base_price).toFixed(6)}</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {isEditing ? (
                                  <Input
                                    type="number"
                                    step="0.01"
                                    value={(editPlan.markup_price as number | undefined) ?? plan.markup_price}
                                    onChange={(e) =>
                                      setEditPlan((prev) => ({ ...prev, markup_price: parseFloat(e.target.value) }))
                                    }
                                    className="max-w-[6rem]"
                                  />
                                ) : (
                                  <span className="text-sm text-muted-foreground">${Number(plan.markup_price).toFixed(6)}</span>
                                )}
                              </TableCell>
                              <TableCell>
                                {isEditing ? (
                                  <div className="space-y-3">
                                    <div className="text-xs text-muted-foreground mt-2 mb-1">Base Price</div>
                                    <Input
                                      type="number"
                                      step="0.01"
                                      placeholder="Monthly"
                                      value={(editPlan.backup_price_monthly as number | undefined) ?? plan.backup_price_monthly ?? 0}
                                      onChange={(e) =>
                                        setEditPlan((prev) => ({
                                          ...prev,
                                          backup_price_monthly: parseFloat(e.target.value) || 0,
                                        }))
                                      }
                                      className="max-w-[8rem]"
                                    />
                                    <Input
                                      type="number"
                                      step="0.000001"
                                      placeholder="Hourly"
                                      value={(editPlan.backup_price_hourly as number | undefined) ?? plan.backup_price_hourly ?? 0}
                                      onChange={(e) =>
                                        setEditPlan((prev) => ({
                                          ...prev,
                                          backup_price_hourly: parseFloat(e.target.value) || 0,
                                        }))
                                      }
                                      className="max-w-[8rem]"
                                    />
                                    <div className="text-xs text-muted-foreground mt-2 mb-1">Upcharge</div>
                                    <Input
                                      type="number"
                                      step="0.01"
                                      placeholder="Monthly upcharge"
                                      value={
                                        (editPlan.backup_upcharge_monthly as number | undefined) ?? plan.backup_upcharge_monthly ?? 0
                                      }
                                      onChange={(e) => {
                                        const monthlyUpcharge = parseFloat(e.target.value) || 0;
                                        setEditPlan((prev) => ({
                                          ...prev,
                                          backup_upcharge_monthly: monthlyUpcharge,
                                          backup_upcharge_hourly: monthlyUpcharge / 730,
                                        }));
                                      }}
                                      className="max-w-[8rem]"
                                    />
                                  </div>
                                ) : (
                                  <div className="text-sm">
                                    {(Number(plan.backup_price_monthly) || 0) > 0 || (Number(plan.backup_upcharge_monthly) || 0) > 0 ? (
                                      <>
                                        <div className="text-muted-foreground">
                                          ${((Number(plan.backup_price_monthly) || 0) + (Number(plan.backup_upcharge_monthly) || 0)).toFixed(6)}/mo
                                        </div>
                                        <div className="text-xs text-muted-foreground">
                                          Base: ${(Number(plan.backup_price_monthly) || 0).toFixed(6)} + Upcharge: $
                                          {(Number(plan.backup_upcharge_monthly) || 0).toFixed(6)}
                                        </div>
                                      </>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">Not configured</span>
                                    )}
                                  </div>
                                )}
                              </TableCell>
                              <TableCell>
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Badge variant="outline" className="w-fit cursor-help text-xs bg-green-500/10 text-green-500 border-green-500/30">
                                        {getBackupPolicyLabel(plan.daily_backups_enabled ?? false, plan.weekly_backups_enabled ?? false)}
                                      </Badge>
                                    </TooltipTrigger>
                                    <TooltipContent className="max-w-xs text-xs">{BACKUP_POLICY_TOOLTIP_TEXT}</TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              </TableCell>
                              <TableCell>
                                {isEditing ? (
                                  <div className="flex items-center gap-2">
                                    <Switch
                                      checked={(editPlan.active as boolean | undefined) ?? plan.active}
                                      onCheckedChange={(checked) => setEditPlan((prev) => ({ ...prev, active: checked }))}
                                    />
                                    <span className="text-xs text-muted-foreground">
                                      {((editPlan.active as boolean | undefined) ?? plan.active) ? "Active" : "Inactive"}
                                    </span>
                                  </div>
                                ) : (
                                  <Badge variant={plan.active ? "default" : "secondary"}>{plan.active ? "Active" : "Inactive"}</Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                {isEditing ? (
                                  <div className="flex justify-end gap-2">
                                    <Button size="sm" onClick={savePlan}>
                                      Save
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setEditPlanId(null);
                                        setEditPlan({});
                                      }}
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap justify-end gap-2">
                                    <Button size="sm" variant="secondary" onClick={() => openRegionEditWizard(plan.id)} className="gap-1">
                                      <Globe className="h-4 w-4" /> Regions
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => {
                                        setEditPlanId(plan.id);
                                        setEditPlan({
                                          name: plan.name,
                                          base_price: plan.base_price,
                                          markup_price: plan.markup_price,
                                          backup_price_monthly: plan.backup_price_monthly || 0,
                                          backup_price_hourly: plan.backup_price_hourly || 0,
                                          backup_upcharge_monthly: plan.backup_upcharge_monthly || 0,
                                          backup_upcharge_hourly: plan.backup_upcharge_hourly || 0,
                                          daily_backups_enabled: plan.daily_backups_enabled ?? false,
                                          weekly_backups_enabled: plan.weekly_backups_enabled ?? true,
                                          active: plan.active,
                                        });
                                      }}
                                      className="gap-1"
                                    >
                                      <Edit className="h-4 w-4" /> Edit
                                    </Button>
                                    <Button size="sm" variant="destructive" onClick={() => setDeletePlanId(plan.id)} className="gap-1">
                                      <Trash2 className="h-4 w-4" /> Delete
                                    </Button>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </React.Fragment>
              </TableBody>
            </Table>
          )}
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </div>

      <VPSPlanWizard
        open={showAddVPSPlan}
        onOpenChange={setShowAddVPSPlan}
        providers={providers}
        linodeTypes={linodeTypes}
        planTypeFilter={planTypeFilter}
        setPlanTypeFilter={setPlanTypeFilter}
        newVPSPlan={newVPSPlan}
        setNewVPSPlan={setNewVPSPlan}
        onProviderChange={(value) => {
          setNewVPSPlan((prev) => ({
            ...prev,
            selectedProviderId: value,
            selectedType: "",
            selectedRegions: [],
          }));
          const provider = providers.find((p) => p.id === value);
          if (provider) {
            fetchLinodeTypes();
          }
        }}
        onSubmit={createVPSPlan}
        regions={allowedLinodeRegions}
      />
      <VPSPlanRegionWizard
        open={regionEditWizardOpen}
        onOpenChange={handleRegionEditWizardOpenChange}
        plan={regionEditPlan}
        regions={allowedLinodeRegions}
        initialSelectedRegions={regionEditPlan?.regions?.map((region) => region.region_id) ?? []}
        saving={regionEditSaving}
        onSave={savePlanRegions}
      />

      <AlertDialog open={Boolean(deletePlanId)} onOpenChange={(open) => !open && setDeletePlanId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete VPS plan?</AlertDialogTitle>
            <AlertDialogDescription>
              Removing this plan hides it from customers immediately. You can recreate it later if needed. If the
              plan is still referenced by existing VPS instances, deactivate it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeletePlanId(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deletePlanId) void deleteVPSPlan(deletePlanId);
              }}
              className={buttonVariants({ variant: "destructive" })}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={repriceDialogOpen} onOpenChange={setRepriceDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reprice {selectedPlanIds.size} plan(s)</DialogTitle>
            <DialogDescription>
              Set an absolute markup for every selected plan, or scale existing markups by a percentage.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="reprice-mode">Mode</Label>
              <Select value={repriceMode} onValueChange={(v) => setRepriceMode(v as "set" | "percent")}>
                <SelectTrigger id="reprice-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="set">Set markup to a fixed $ amount</SelectItem>
                  <SelectItem value="percent">Adjust markup by a % (use negative to lower)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reprice-value">{repriceMode === "set" ? "New markup ($)" : "Percent change (%)"}</Label>
              <Input
                id="reprice-value"
                type="number"
                step="0.01"
                value={repriceValue}
                onChange={(e) => setRepriceValue(e.target.value)}
                placeholder={repriceMode === "set" ? "e.g. 5.00" : "e.g. 10 or -10"}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRepriceDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitReprice} disabled={bulkActionLoading || !repriceValue}>
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
};

export default AdminVpsPlansSection;
