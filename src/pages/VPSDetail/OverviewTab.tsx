import { useEffect, useMemo, useState } from "react";
import {
	Activity,
	AlertTriangle,
	ArrowRight,
	Cloud,
	Cpu,
	HardDrive,
	LayoutDashboard,
	Loader2,
	Network,
	RefreshCw,
	Shield,
	TrendingUp,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { ActiveHoursDisplay } from "@/components/VPS/ActiveHoursDisplay";
import { PlanAccordionSelect, type VPSPlan } from "@/components/VPS/PlanAccordionSelect";
import { Button } from "@/components/ui/button";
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
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiClient } from "@/lib/api";
import type { PlanSpecs, VpsInstanceDetail } from "./types";

interface OverviewTabProps {
  detail: VpsInstanceDetail | null;
  watchdogSaving: boolean;
  onToggleWatchdog: (enabled: boolean) => void;
  isTransitionalState: (status: string) => boolean;
  formatMemory: (memoryMb: number) => string;
  formatStorage: (disk: number) => string;
  formatTransferAllowance: (transferGb: number) => string;
  formatCurrency: (value: number) => string;
  formatHourlyCurrency: (value: number) => string;
  formatDateTime: (value: string | null) => string;
  onRefresh?: () => void;
}

interface PendingServiceRequest {
  id: string;
  kind: string;
  status: string;
}

const EMPTY_PENDING_REQUESTS: PendingServiceRequest[] = [];

export default function OverviewTab({
  detail,
  watchdogSaving,
  onToggleWatchdog,
  isTransitionalState,
  formatMemory,
  formatStorage,
  formatTransferAllowance,
  formatCurrency,
  formatHourlyCurrency,
  formatDateTime,
  onRefresh,
}: OverviewTabProps) {
  // --- Change-plan (resize) dialog state -------------------------------
  const [changePlanOpen, setChangePlanOpen] = useState(false);
  const [plansLoading, setPlansLoading] = useState(false);
  const [availablePlans, setAvailablePlans] = useState<VPSPlan[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [migrationType, setMigrationType] = useState<"warm" | "cold">("warm");
  const [allowAutoDiskResize, setAllowAutoDiskResize] = useState(true);
  const [resizing, setResizing] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [pendingRequests, setPendingRequests] = useState<PendingServiceRequest[]>(EMPTY_PENDING_REQUESTS);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelNote, setCancelNote] = useState("");

  // Load active plans when the dialog opens. Filters out the current plan so
  // the client can't no-op onto the plan they're already on.
  useEffect(() => {
    if (!changePlanOpen) return;
    let cancelled = false;
    (async () => {
      setPlansLoading(true);
      setSelectedPlanId("");
      setMigrationType("warm");
      setAllowAutoDiskResize(true);
      try {
        const payload = await apiClient.get<{ plans: any[]; error?: string }>(
          "/api/vps/plans",
        );
        if (cancelled) return;
        const currentProviderPlanId = detail?.plan.providerPlanId ?? null;
        const mapped: VPSPlan[] = (payload.plans || [])
          .filter((p: any) => p.active !== false)
          .filter(
            (p: any) =>
              !currentProviderPlanId ||
              String(p.provider_plan_id ?? "") !== currentProviderPlanId,
          )
          .map((plan: any) => {
            const specs = plan.specifications || {};
            const basePrice = Number(plan.base_price || 0);
            const markupPrice = Number(plan.markup_price || 0);
            const totalPrice = basePrice + markupPrice;
            const disk =
              (typeof specs.disk === "number" ? specs.disk : undefined) ??
              (typeof specs.storage_gb === "number" ? specs.storage_gb : undefined) ??
              0;
            const memoryMb =
              (typeof specs.memory === "number" ? specs.memory : undefined) ??
              (typeof specs.memory_gb === "number" ? specs.memory_gb * 1024 : undefined) ??
              0;
            const vcpus =
              (typeof specs.vcpus === "number" ? specs.vcpus : undefined) ??
              (typeof specs.cpu_cores === "number" ? specs.cpu_cores : undefined) ??
              0;
            const transferGb =
              (typeof specs.transfer === "number" ? specs.transfer : undefined) ??
              (typeof specs.transfer_gb === "number" ? specs.transfer_gb : undefined) ??
              0;
            return {
              id: String(plan.id),
              label: String(plan.name ?? plan.provider_plan_id ?? "Plan"),
              disk,
              memory: memoryMb,
              vcpus,
              transfer: transferGb,
              type: String(plan.provider_plan_id ?? ""),
              price: {
                hourly: totalPrice / 730,
                monthly: totalPrice,
              },
            } satisfies VPSPlan;
          });
        if (cancelled) return;
        setAvailablePlans(mapped);
      } catch (err: any) {
        if (!cancelled) {
          toast.errorDescribed("Failed to load available plans.", err?.message || "Unknown error");
        }
      } finally {
        if (!cancelled) setPlansLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [changePlanOpen, detail?.plan.providerPlanId]);

  useEffect(() => {
    if (!detail?.id) {
      setPendingRequests(EMPTY_PENDING_REQUESTS);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const payload = await apiClient.get<{ requests?: PendingServiceRequest[] }>(
          `/api/vps/${detail.id}/service-requests?status=pending`,
        );
        if (cancelled) return;
        setPendingRequests(
          Array.isArray(payload.requests) ? payload.requests : EMPTY_PENDING_REQUESTS,
        );
      } catch {
        if (!cancelled) setPendingRequests(EMPTY_PENDING_REQUESTS);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [detail?.id]);

  const pendingList = useMemo(() => pendingRequests, [pendingRequests]);
  const pendingCancellation = pendingList.some((row) => row.kind === "cancellation");
  const pendingPlanChange = pendingList.some(
    (row) => row.kind === "upgrade" || row.kind === "downgrade",
  );

  const selectedPlan = useMemo(
    () => availablePlans.find((p) => p.id === selectedPlanId) ?? null,
    [availablePlans, selectedPlanId],
  );

  // A downgrade is when the target plan's disk is smaller than the current.
  // Auto-disk-resize can't shrink a disk, so disable it (and let Linode
  // surface a clear error if the data won't fit).
  const isDowngrade = useMemo(() => {
    if (!selectedPlan || !detail?.plan.specs.disk) return false;
    return selectedPlan.disk < detail.plan.specs.disk;
  }, [selectedPlan, detail?.plan.specs.disk]);

  // Keep allowAutoDiskResize consistent when the selection crosses the
  // upgrade/downgrade boundary.
  useEffect(() => {
    if (isDowngrade) setAllowAutoDiskResize(false);
  }, [isDowngrade]);

  const monthlyDelta = selectedPlan
    ? selectedPlan.price.monthly - (detail?.plan.pricing.monthly ?? 0)
    : 0;
  const isUpgrading = monthlyDelta > 0;
  const warmBlocked =
    migrationType === "warm" && detail?.status && detail.status !== "running";

  async function confirmChangePlan() {
    if (!detail || !selectedPlan) return;
    if (!selectedPlan.type) {
      toast.error("The selected plan is missing its provider plan id.");
      return;
    }
    if (warmBlocked) {
      toast.error("Warm migration requires the server to be powered on. Choose cold migration or power it on first.");
      return;
    }
    setResizing(true);
    try {
      await apiClient.post(`/api/vps/${detail.id}/resize`, {
        type: selectedPlan.type,
        migrationType,
        allowAutoDiskResize,
      });
      toast.successDescribed(`Plan change started`, `migrating to ${selectedPlan.label}.`);
      setChangePlanOpen(false);
      onRefresh?.();
    } catch (err: any) {
      toast.errorDescribed("Failed to change plan. The provider may have rejected the resize.", err?.message || "Unknown error");
    } finally {
      setResizing(false);
    }
  }

  async function submitPlanChangeRequest() {
    if (!detail || !selectedPlan) return;
    setQueueing(true);
    try {
      await apiClient.post(`/api/vps/${detail.id}/service-requests`, {
        kind: monthlyDelta < 0 ? "downgrade" : "upgrade",
        payload: {
          source: "customer",
          target_plan_id: selectedPlan.id,
          target_plan_type: selectedPlan.type,
          target_plan_name: selectedPlan.label,
          current_plan_name: detail.plan.name,
          monthly_delta: monthlyDelta,
        },
      });
      toast.successDescribed(
        "Plan change requested",
        "Staff will review this before resizing the server. Immediate Change Plan still runs now if you need it.",
      );
      setChangePlanOpen(false);
      setPendingRequests((prev) => [
        ...prev,
        {
          id: `local-${Date.now()}`,
          kind: monthlyDelta < 0 ? "downgrade" : "upgrade",
          status: "pending",
        },
      ]);
    } catch (err: any) {
      toast.errorDescribed("Failed to queue plan-change request", err?.message || "Unknown error");
    } finally {
      setQueueing(false);
    }
  }

  async function submitCancellationRequest() {
    if (!detail) return;
    setQueueing(true);
    try {
      await apiClient.post(`/api/vps/${detail.id}/service-requests`, {
        kind: "cancellation",
        payload: {
          source: "customer",
          note: cancelNote.trim() || undefined,
        },
      });
      toast.successDescribed(
        "Cancellation requested",
        "Staff will review this. The server stays running until they complete the work.",
      );
      setCancelOpen(false);
      setCancelNote("");
      setPendingRequests((prev) => [
        ...prev,
        { id: `local-${Date.now()}`, kind: "cancellation", status: "pending" },
      ]);
    } catch (err: any) {
      toast.errorDescribed("Failed to queue cancellation request", err?.message || "Unknown error");
    } finally {
      setQueueing(false);
    }
  }

  // During a plan change (resize) the row's `plan_id` has already flipped to
  // the NEW plan (so `detail.plan.specs` is the NEW size, and Linode's live
  // `provider.specs` may also already reflect the NEW type), but the box
  // hasn't actually been resized yet. We captured the OLD specs server-side at
  // resize-request time into `configuration.pre_resize_specs`. Prefer that
  // snapshot while `status === 'migrating'`; the resize-completion poller
  // clears the snapshot once the migration truly completes, at which point the
  // NEW `plan.specs` becomes truthful.
  const preResizeSpecs = detail?.status === "migrating"
    ? (detail?.configuration?.pre_resize_specs as PlanSpecs | undefined)
    : undefined;
  const displaySpecs =
    preResizeSpecs ?? detail?.plan.specs;

  return (
    <>
      <section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card">
        <div className="px-4 py-4 space-y-1">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="flex items-center gap-2 text-base sm:text-lg font-semibold text-foreground">
                <LayoutDashboard className="h-4 w-4 sm:h-5 sm:w-5 text-primary flex-shrink-0" />
                <span>Instance Overview</span>
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground mt-1">
                Metadata and quick actions for this server.
              </p>
            </div>
          </div>
        </div>
        <div className="px-4 py-4">
          <div className="space-y-6 sm:space-y-8">
            <div className="grid gap-4 sm:gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <div className="flex items-center justify-between text-xs sm:text-sm text-muted-foreground">
                  <span>vCPUs</span>
                  <Cpu className="h-3.5 w-3.5 sm:h-4 sm:w-4 flex-shrink-0 text-primary dark:text-primary" />
                </div>
                <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-semibold text-foreground">
                  {displaySpecs?.vcpus ?? 0}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <div className="flex items-center justify-between text-xs sm:text-sm text-muted-foreground">
                  <span>Memory</span>
                  <Activity className="h-3.5 w-3.5 sm:h-4 sm:w-4 flex-shrink-0 text-primary dark:text-primary" />
                </div>
                <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-semibold text-foreground">
                  {formatMemory(displaySpecs?.memory ?? 0)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <div className="flex items-center justify-between text-xs sm:text-sm text-muted-foreground">
                  <span>Storage</span>
                  <HardDrive className="h-3.5 w-3.5 sm:h-4 sm:w-4 flex-shrink-0 text-primary dark:text-primary" />
                </div>
                <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-semibold text-foreground">
                  {formatStorage(displaySpecs?.disk ?? 0)}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <div className="flex items-center justify-between text-xs sm:text-sm text-muted-foreground">
                  <span>Transfer</span>
                  <Network className="h-3.5 w-3.5 sm:h-4 sm:w-4 flex-shrink-0 text-primary dark:text-primary" />
                </div>
                <p className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-semibold text-foreground">
                  {formatTransferAllowance(displaySpecs?.transfer ?? 0)}
                </p>
              </div>
            </div>

            <div className="grid gap-4 sm:gap-6 grid-cols-1 sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm text-muted-foreground">Plan</p>
                    <p className="mt-1 text-sm sm:text-base font-semibold text-foreground">
                      {detail?.plan.name || "Custom Plan"}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 px-3 text-xs flex-shrink-0"
                      disabled={isTransitionalState(detail?.status ?? "")}
                      onClick={() => setChangePlanOpen(true)}
                    >
                      Change Plan
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-3 text-xs flex-shrink-0"
                      disabled={
                        isTransitionalState(detail?.status ?? "") ||
                        pendingCancellation ||
                        queueing
                      }
                      onClick={() => setCancelOpen(true)}
                    >
                      {pendingCancellation ? "Cancellation requested" : "Request cancellation"}
                    </Button>
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <p className="text-xs sm:text-sm text-muted-foreground">Pricing</p>
                <p className="mt-1 text-sm sm:text-base font-semibold text-foreground">
                  {formatCurrency(detail?.plan.pricing.monthly ?? 0)}{" "}
                  <span className="text-xs sm:text-sm font-normal text-muted-foreground">
                    / month
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatHourlyCurrency(detail?.plan.pricing.hourly ?? 0)} hourly billable
                </p>
              </div>
            </div>
          </div>

          <dl className="mt-6 sm:mt-8 grid gap-4 sm:gap-6 grid-cols-1 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Instance ID</dt>
              <dd className="mt-1 text-xs sm:text-sm font-medium text-foreground  break-all">
                {detail?.id}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Provider Reference</dt>
              <dd className="mt-1 text-xs sm:text-sm font-medium text-foreground  break-all">
                {detail?.providerInstanceId}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Cloud Provider</dt>
              <dd className="mt-1 flex items-center gap-2">
                <Cloud className="h-4 w-4 text-primary" />
                <span className="text-xs sm:text-sm font-medium text-foreground">
                  {detail?.providerName || "Cloud"}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Public IPv4</dt>
              <dd className="mt-1 text-xs sm:text-sm font-medium text-foreground ">
                {detail?.ipAddress || "Not yet assigned"}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Region</dt>
              <dd className="mt-1 text-xs sm:text-sm font-medium text-foreground ">
                {detail?.regionLabel || detail?.region || "Unknown"}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Created</dt>
              <dd className="mt-1 text-xs sm:text-sm text-foreground text-muted-foreground">
                {formatDateTime(detail?.createdAt || null)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Active Hours</dt>
              <dd className="mt-1">
                <ActiveHoursDisplay
                  createdAt={detail?.createdAt || null}
                  deletedAt={detail?.deletedAt || null}
                  hourlyRate={detail?.plan?.pricing?.hourly}
                  context="detail"
                  className="text-xs sm:text-sm"
                />
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-muted-foreground">Last Updated</dt>
              <dd className="mt-1 text-xs sm:text-sm text-foreground text-muted-foreground">
                {formatDateTime(detail?.updatedAt || null)}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {(detail?.providerType === "linode" || !detail?.providerType) && (
        <section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card">
          <div className="px-4 py-4 space-y-1">
            <h2 className="flex items-center gap-2 text-base sm:text-lg font-semibold text-foreground">
              <Shield className="h-4 w-4 sm:h-5 sm:w-5 text-primary flex-shrink-0" />
              <span>Shutdown Watchdog</span>
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Lassie monitors your server and automatically reboots it if it powers off unexpectedly.
            </p>
          </div>
          <div className="px-4 py-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground">Shutdown Watchdog (Lassie)</p>
                <p className="mt-1 text-xs sm:text-sm text-muted-foreground">
                  Automatically reboots your server if it powers off without a shutdown job. Lassie stops retrying after 5 boot attempts within 15 minutes.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={detail?.provider?.watchdog_enabled ?? false}
                onClick={() => onToggleWatchdog(!(detail?.provider?.watchdog_enabled ?? false))}
                disabled={watchdogSaving || isTransitionalState(detail?.status ?? "")}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${(detail?.provider?.watchdog_enabled ?? false) ? "bg-primary" : "bg-muted"}`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${(detail?.provider?.watchdog_enabled ?? false) ? "translate-x-6" : "translate-x-1"}`}
                />
              </button>
            </div>
            {watchdogSaving && (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Saving...
              </p>
            )}
          </div>
        </section>
      )}

      {/* Change Plan (resize) Dialog */}
      <Dialog
        open={changePlanOpen}
        onOpenChange={(open) => {
          if (!resizing) setChangePlanOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-primary" />
              Change Plan
            </DialogTitle>
            <DialogDescription>
              Resize this server to a different plan. Billing is prorated — the
              partial period since the last charge is settled at your current
              plan's rate, then future hours bill at the new rate.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 max-h-[60vh] overflow-y-auto">
            {/* Current vs selected comparison */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-xs font-medium text-muted-foreground">Current</p>
                <p className="mt-1 text-sm font-semibold text-foreground truncate">
                  {detail?.plan.name || "Custom Plan"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatCurrency(detail?.plan.pricing.monthly ?? 0)}/mo
                </p>
              </div>
              <div
                className={`rounded-lg border p-3 ${selectedPlan ? "border-primary/40 bg-primary/5" : "border-border bg-muted/30"}`}
              >
                <p className="text-xs font-medium text-muted-foreground">Selected</p>
                {selectedPlan ? (
                  <>
                    <p className="mt-1 text-sm font-semibold text-foreground truncate">
                      {selectedPlan.label}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatCurrency(selectedPlan.price.monthly)}/mo
                    </p>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground italic">
                    Pick a plan below
                  </p>
                )}
              </div>
            </div>

            {selectedPlan && (
              <div
                className={`flex items-center gap-2 rounded-md px-3 py-2 text-xs ${isUpgrading ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span>
                  {isUpgrading ? "Upgrade" : "Downgrade"}:{" "}
                  {monthlyDelta >= 0 ? "+" : ""}
                  {formatCurrency(Math.abs(monthlyDelta))}/mo (
                  {(selectedPlan.price.hourly - (detail?.plan.pricing.hourly ?? 0) >= 0 ? "+" : "")}
                  {formatHourlyCurrency(
                    selectedPlan.price.hourly - (detail?.plan.pricing.hourly ?? 0),
                  )}/hr)
                </span>
              </div>
            )}

            {/* Plan picker */}
            <div className="space-y-2">
              <Label>Available plans</Label>
              <PlanAccordionSelect
                plans={availablePlans}
                selectedPlanId={selectedPlanId}
                onSelect={setSelectedPlanId}
                loading={plansLoading}
              />
            </div>

            {/* Migration type */}
            <div className="space-y-2">
              <Label>Migration method</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMigrationType("warm")}
                  disabled={resizing}
                  className={`rounded-lg border p-3 text-left transition-colors ${migrationType === "warm" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}
                >
                  <span className="text-sm font-medium text-foreground">Warm</span>
                  <span className="block mt-0.5 text-xs text-muted-foreground">
                    Stays online, reboots once. ~5x faster. Requires the server to
                    be powered on.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setMigrationType("cold")}
                  disabled={resizing}
                  className={`rounded-lg border p-3 text-left transition-colors ${migrationType === "cold" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}
                >
                  <span className="text-sm font-medium text-foreground">Cold</span>
                  <span className="block mt-0.5 text-xs text-muted-foreground">
                    Offline for the whole migration (20 min – hours). Works in any
                    power state and is more reliable.
                  </span>
                </button>
              </div>
              {warmBlocked && (
                <p className="flex items-center gap-1.5 text-xs text-warning">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Warm migration needs the server powered on. Power it on or
                  switch to Cold.
                </p>
              )}
            </div>

            {/* Auto disk resize toggle (upgrades only) */}
            <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  Auto-resize disk
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Automatically grow your disk to fill the new plan. Not available
                  when shrinking.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={allowAutoDiskResize}
                disabled={resizing || isDowngrade}
                onClick={() => setAllowAutoDiskResize((v) => !v)}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50 disabled:cursor-not-allowed ${allowAutoDiskResize ? "bg-primary" : "bg-muted"}`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${allowAutoDiskResize ? "translate-x-6" : "translate-x-1"}`}
                />
              </button>
            </div>

            {isDowngrade && (
              <div className="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-xs text-warning">
                <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                <span>
                  You're shrinking to a smaller plan. Your data must fit within the
                  smaller disk, and auto-resize is off. Shrink your disk first via
                  the Disks tab if needed, or the provider will reject this change.
                </span>
              </div>
            )}
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setChangePlanOpen(false)}
              disabled={resizing || queueing}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!selectedPlan || resizing || queueing || pendingPlanChange}
              onClick={() => void submitPlanChangeRequest()}
            >
              {queueing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Queuing…
                </>
              ) : pendingPlanChange ? (
                "Plan change requested"
              ) : (
                "Request staff review"
              )}
            </Button>
            <Button
              type="button"
              disabled={!selectedPlan || resizing || queueing || warmBlocked}
              onClick={confirmChangePlan}
            >
              {resizing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Changing plan...
                </>
              ) : (
                "Change Plan"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Request cancellation?</AlertDialogTitle>
            <AlertDialogDescription>
              This queues a staff review. The server keeps running and billing until an admin completes the request. Instant delete is unchanged if you already use that flow.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="vps-cancel-note">Note (optional)</Label>
            <Textarea
              id="vps-cancel-note"
              value={cancelNote}
              onChange={(event) => setCancelNote(event.target.value)}
              placeholder="Why you want this server cancelled"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={queueing}>Keep server</AlertDialogCancel>
            <AlertDialogAction disabled={queueing} onClick={() => void submitCancellationRequest()}>
              Queue cancellation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
