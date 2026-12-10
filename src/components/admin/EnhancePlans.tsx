import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useEnhanceAdminPlans, enhanceAdminKeys } from "@/hooks/useEnhanceAdmin";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { formatCapacity } from "@/lib/hostingPlanFeatures";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Loader2, RefreshCw, Trash2, SlidersHorizontal } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { EnhancePlanResourcesDialog } from "@/components/admin/EnhancePlanResourcesDialog";
import {
  DataTable,
  DataTableColumnHeader,
} from "@/components/data-table";

interface PlanFeatures {
  planType?: string;
  resources?: Record<string, { total?: number }>;
  allowances?: string[];
  selections?: Record<string, string>;
  subscriptionsCount?: number;
  allowedPhpVersions?: string[];
  defaultPhpVersion?: string | null;
  redisAllowed?: boolean;
  persistentAppsAllowed?: boolean;
}

interface EnhancePlan {
  id: string;
  name: string;
  enhance_plan_id: string;
  service_type: string;
  price_monthly: number;
  trial_days?: number;
  is_active: boolean;
  features?: PlanFeatures;
}

const EMPTY_PLANS: EnhancePlan[] = [];
const PLAN_STATUS_FILTERS = [
  {
    id: "is_active",
    label: "Status",
    options: [
      { value: "true", label: "Active" },
      { value: "false", label: "Inactive" },
    ],
  },
];

export function EnhancePlans() {
  const { data, isLoading } = useEnhanceAdminPlans();
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [purgingOrphans, setPurgingOrphans] = useState(false);
  const [configuringPlanId, setConfiguringPlanId] = useState<string | null>(null);

  const plans: EnhancePlan[] = data?.plans?.length ? data.plans : EMPTY_PLANS;
  const configuringPlan = plans.find((p) => p.id === configuringPlanId) ?? null;

  /** Build a short human-readable summary of the plan's resource limits */
  const resourceSummary = (features?: PlanFeatures): string => {
    if (!features?.resources || Object.keys(features.resources).length === 0) {
      return "No resource data";
    }
    const parts: string[] = [];
    const r = features.resources;
    if (r.websites) parts.push(`${r.websites.total ?? "∞"} sites`);
    if (r.diskspace) parts.push(`${formatCapacity(r.diskspace.total ?? null)} disk`);
    if (r.mailboxes) parts.push(`${r.mailboxes.total ?? "∞"} mail`);
    if (r.mysqlDbs) parts.push(`${r.mysqlDbs.total ?? "∞"} DBs`);
    if (r.transfer) parts.push(`${formatCapacity(r.transfer.total ?? null)} transfer`);
    if (r.ftpUsers) parts.push(`${r.ftpUsers.total ?? "∞"} FTP`);
    if (r.customers) parts.push(`${r.customers.total ?? "∞"} cust`);
    // If we didn't match any known keys, show a count
    if (parts.length === 0) {
      parts.push(`${Object.keys(r).length} resources`);
    }
    return parts.join(", ");
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const work = (async () => {
        const result: any = await apiClient.post("/admin/enhance/plans/sync", {});
        await queryClient.invalidateQueries({ queryKey: enhanceAdminKeys.plans() });
        return result;
      })();
      toast.promise(work, {
        loading: "Syncing plans from Enhance…",
        success: (result: any) => {
          if (result?.warning) {
            // Defer warning so promise success toast doesn't claim full success
            queueMicrotask(() => toast.warning(result.warning));
            return "Enhance sync finished with warnings";
          }
          const count = result?.synced ?? 0;
          queueMicrotask(() =>
            toast.successDescribed("Enhance sync complete", `${count} plan${count !== 1 ? "s" : ""} synced`),
          );
          return "Enhance sync complete";
        },
        error: (e: any) => e?.message || "Failed to sync plans",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async (planId: string) => {
    setDeletingId(planId);
    try {
      const work = (async () => {
        await apiClient.delete(`/admin/enhance/plans/${planId}`);
        await queryClient.invalidateQueries({ queryKey: enhanceAdminKeys.plans() });
      })();
      toast.promise(work, {
        loading: "Deleting plan…",
        success: "Plan deleted",
        error: (e: any) => e?.message || "Failed to delete plan",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setDeletingId(null);
    }
  };

  const handlePurgeInactive = async () => {
    setPurgingOrphans(true);
    try {
      const work = (async () => {
        const result: any = await apiClient.delete("/admin/enhance/plans/purge-orphans");
        await queryClient.invalidateQueries({ queryKey: enhanceAdminKeys.plans() });
        return result?.deleted ?? 0;
      })();
      toast.promise(work, {
        loading: "Purging inactive plans…",
        success: (count: number) =>
          `Removed ${count} inactive plan${count !== 1 ? "s" : ""}`,
        error: (e: any) => e?.message || "Failed to purge inactive plans",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setPurgingOrphans(false);
    }
  };

  const handleUpdate = async (
    planId: string,
    payload: Partial<EnhancePlan>
  ) => {
    setSavingId(planId);
    try {
      const work = (async () => {
        await apiClient.put(`/admin/enhance/plans/${planId}`, payload);
        await queryClient.invalidateQueries({ queryKey: enhanceAdminKeys.plans() });
      })();
      toast.promise(work, {
        loading: "Updating plan…",
        success: "Plan updated",
        error: (e: any) => e?.message || "Failed to update plan",
      });
      await work;
    } catch {
      // toast.promise already surfaced the error
    } finally {
      setSavingId(null);
    }
  };

  const columns = useMemo<ColumnDef<EnhancePlan>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
        cell: ({ row }) => (
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">{row.original.name}</span>
            <span className="text-xs text-muted-foreground">ID: {row.original.enhance_plan_id}</span>
          </div>
        ),
      },
      {
        id: "planType",
        accessorFn: (row) => row.features?.planType || row.service_type,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Plan Type" />,
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Badge variant="secondary">{row.original.features?.planType || row.original.service_type}</Badge>
            {row.original.features?.redisAllowed ? (
              <Badge variant="outline" className="text-xs">Redis</Badge>
            ) : null}
            {row.original.features?.persistentAppsAllowed ? (
              <Badge variant="outline" className="text-xs">Node.js</Badge>
            ) : null}
          </div>
        ),
      },
      {
        id: "resources",
        enableSorting: false,
        header: () => <span>Resources</span>,
        cell: ({ row }) => (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help text-sm text-muted-foreground">
                  {resourceSummary(row.original.features)}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <div className="space-y-1 text-xs">
                  {row.original.features?.resources &&
                    Object.entries(row.original.features.resources).map(([key, val]) => (
                      <div key={key} className="flex justify-between gap-4">
                        <span>{key}</span>
                        <span className="font-mono">{val.total ?? "unlimited"}</span>
                      </div>
                    ))}
                  {row.original.features?.defaultPhpVersion ? (
                    <div className="mt-1 border-t pt-1">
                      PHP {row.original.features.defaultPhpVersion}
                      {row.original.features.allowedPhpVersions &&
                      row.original.features.allowedPhpVersions.length > 1 ? (
                        <span className="text-muted-foreground">
                          {" "}
                          (also:{" "}
                          {row.original.features.allowedPhpVersions
                            .filter((v) => v !== row.original.features?.defaultPhpVersion)
                            .join(", ")}
                          )
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ),
      },
      {
        accessorKey: "price_monthly",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Price (monthly)" />,
        cell: ({ row }) => {
          const plan = row.original;
          return (
            <div onClick={(event) => event.stopPropagation()}>
              <Input
                type="number"
                min={0}
                step={0.01}
                defaultValue={plan.price_monthly}
                className="w-28"
                disabled={savingId === plan.id}
                onBlur={(e) => {
                  const value = parseFloat(e.target.value);
                  if (!Number.isNaN(value) && value !== plan.price_monthly) {
                    handleUpdate(plan.id, { price_monthly: value });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
            </div>
          );
        },
      },
      {
        accessorKey: "trial_days",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Trial (days)" />,
        cell: ({ row }) => {
          const plan = row.original;
          return (
            <div onClick={(event) => event.stopPropagation()}>
              <Input
                type="number"
                min={0}
                step={1}
                defaultValue={plan.trial_days ?? 0}
                className="w-20"
                disabled={savingId === plan.id}
                onBlur={(e) => {
                  const value = Number.parseInt(e.target.value, 10);
                  if (!Number.isNaN(value) && value >= 0 && value !== (plan.trial_days ?? 0)) {
                    handleUpdate(plan.id, { trial_days: value });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
            </div>
          );
        },
      },
      {
        accessorKey: "is_active",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Active" />,
        cell: ({ row }) => {
          const plan = row.original;
          return (
            <div className="flex items-center gap-2" onClick={(event) => event.stopPropagation()}>
              <Switch
                checked={plan.is_active}
                disabled={savingId === plan.id}
                onCheckedChange={(checked) => handleUpdate(plan.id, { is_active: checked })}
              />
              {savingId === plan.id ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : null}
            </div>
          );
        },
      },
      {
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const plan = row.original;
          return (
            <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                title="Configure resources, allowances, and selections"
                onClick={() => setConfiguringPlanId(plan.id)}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    disabled={deletingId === plan.id}
                  >
                    {deletingId === plan.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete "{plan.name}"?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This permanently removes the plan from the local catalog. Plans with active subscriptions cannot be deleted.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => handleDelete(plan.id)}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          );
        },
      },
    ],
    [savingId, deletingId],
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold">Enhance Plans</h2>
        <div className="flex items-center gap-2">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" disabled={purgingOrphans}>
                {purgingOrphans ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="mr-2 h-4 w-4" />
                )}
                Purge Inactive
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Purge inactive plans?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently delete all inactive plans and orphaned plans that have no active subscriptions. Plans with active subscriptions will not be removed. This cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handlePurgeInactive} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                  Delete inactive
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button onClick={handleSync} disabled={syncing} size="sm">
            {syncing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Sync from Enhance
          </Button>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={plans}
        isLoading={isLoading}
        getRowId={(row) => row.id}
        searchPlaceholder="Search plans…"
        getSearchText={(plan) =>
          `${plan.name} ${plan.enhance_plan_id} ${plan.features?.planType || plan.service_type}`
        }
        filters={PLAN_STATUS_FILTERS}
        emptyState={
          <span className="text-sm text-muted-foreground">
            No plans found. Click "Sync from Enhance" to import plans.
          </span>
        }
      />

      {configuringPlan && (
        <EnhancePlanResourcesDialog
          planId={configuringPlan.id}
          planName={configuringPlan.name}
          features={configuringPlan.features}
          open={!!configuringPlan}
          onOpenChange={(open) => {
            if (!open) setConfiguringPlanId(null);
          }}
        />
      )}
    </div>
  );
}
