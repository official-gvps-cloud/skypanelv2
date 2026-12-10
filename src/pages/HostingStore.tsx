import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  useHostingNameservers,
  useHostingPlans,
  useHostingRegions,
  useHostingStatus,
  useHostingStagingDomain,
  hostingKeys,
  type HostingPlan,
  type HostingRegion,
} from "@/hooks/useHosting";
import { apiClient } from "@/lib/api";
import { billingKeys, useWalletBalance } from "@/components/billing/useBillingData";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ArrowLeft, Copy, Loader2, Server } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { formatCapacity } from "@/lib/hostingPlanFeatures";
import { IconStack } from "@/components/shared/icon-stack";
import {
  CheckoutAdjustments,
  EMPTY_CHECKOUT_ADJUSTMENTS,
  checkoutPayload,
  type OrderPriceBreakdown,
} from "@/components/billing/CheckoutAdjustments";
import {
  CheckoutSection,
  CheckoutShell,
  CheckoutTotal,
} from "@/components/billing/CheckoutShell";
import { Card } from "@/components/ui/card";

const EMPTY_PLANS: HostingPlan[] = [];
const EMPTY_REGIONS: HostingRegion[] = [];

/** Trial length the org can still claim; 0 once a trial was used on this plan. */
const effectiveTrialDays = (plan?: HostingPlan | null) =>
  plan && plan.trial_eligible !== false ? Number(plan.trial_days ?? 0) : 0;

const formatResource = (value: number | null | undefined) => {
  if (value === null || value === undefined || value === -1) return "∞";
  return String(value);
};

const phpDisplay = (version?: string | null) => {
  if (!version) return "—";
  return version.replace("php", "PHP ").replace(/(\d)(\d)/, "$1.$2");
};

/** Max region badges rendered inline; the rest collapse into a "+N" tooltip. */
const MAX_VISIBLE_REGIONS = 2;

function PlanRegionBadges({
  serverGroupIds,
  regions,
}: {
  serverGroupIds?: string[];
  regions?: HostingRegion[];
}) {
  const ids = Array.isArray(serverGroupIds) ? serverGroupIds : [];
  const regionsById = new Map(
    (regions ?? []).map((r) => [String(r.id), r.name || String(r.id)]),
  );
  const names = ids
    .map((id) => regionsById.get(String(id)))
    .filter((n): n is string => Boolean(n));

  if (names.length === 0) {
    return <span className="text-muted-foreground text-xs">—</span>;
  }

  const visible = names.slice(0, MAX_VISIBLE_REGIONS);
  const overflow = names.slice(MAX_VISIBLE_REGIONS);

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex flex-nowrap gap-1 items-center">
        {visible.map((name) => (
          <Badge key={name} variant="outline" className="text-xs font-mono">
            {name}
          </Badge>
        ))}
        {overflow.length > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="secondary"
                className="text-xs font-mono cursor-help tabular-nums"
              >
                +{overflow.length}
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="flex flex-col items-start gap-1 max-w-xs">
              {overflow.map((name) => (
                <span key={name} className="font-mono">
                  {name}
                </span>
              ))}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </TooltipProvider>
  );
}

function SummaryLine({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  );
}

function copyValue(value: string) {
  void navigator.clipboard.writeText(value);
  toast.success("Copied");
}

function NameserverCopyRow({ value }: { value: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 break-all font-mono text-xs">{value}</code>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="shrink-0"
        onClick={() => copyValue(value)}
      >
        <Copy className="mr-1.5 h-3 w-3" />
        Copy
      </Button>
    </div>
  );
}

export default function HostingStore() {
  const { formatPrice } = useMoneyFormat();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: statusData } = useHostingStatus();
  const { data: plansData, isLoading: plansLoading } = useHostingPlans();
  const { data: regionsData } = useHostingRegions();
  const { data: stagingDomainData } = useHostingStagingDomain();
  const wallet = useWalletBalance();

  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [domain, setDomain] = useState("");
  const [allocatedStagingDomain, setAllocatedStagingDomain] = useState("");
  const [allocatingStaging, setAllocatingStaging] = useState(false);
  const [stagingRequestId, setStagingRequestId] = useState(0);
  const [useStagingMode, setUseStagingMode] = useState(false);
  const [regionId, setRegionId] = useState("");
  const [purchasing, setPurchasing] = useState(false);
  const [checkoutAdjustments, setCheckoutAdjustments] = useState(
    EMPTY_CHECKOUT_ADJUSTMENTS,
  );
  const [checkoutBreakdown, setCheckoutBreakdown] =
    useState<OrderPriceBreakdown | null>(null);

  const plans = plansData?.plans ?? EMPTY_PLANS;
  const regions = regionsData?.regions ?? EMPTY_REGIONS;
  const selectedPlan = plans.find((p) => p.id === selectedPlanId);
  const features = selectedPlan?.features;
  const isReseller = selectedPlan?.is_reseller_plan === true;
  const customerLimit = isReseller
    ? formatResource(features?.resources?.customers?.total)
    : null;

  // Staging subdomains are only offered when the plan includes the
  // stagingWebsites resource and the platform has a staging suffix configured.
  const stagingSuffix = stagingDomainData?.stagingDomain
    ? String(stagingDomainData.stagingDomain).toLowerCase()
    : null;
  const stagingAllowed =
    !isReseller &&
    Boolean(stagingSuffix) &&
    Number(features?.resources?.stagingWebsites?.total ?? 0) > 0;
  const stagingMode = stagingAllowed && useStagingMode;
  const showOwnDomainDnsHints = Boolean(selectedPlan) && !stagingMode;
  const {
    data: nameserverData,
    isLoading: nameserversLoading,
  } = useHostingNameservers({ enabled: showOwnDomainDnsHints });
  const brandingNameservers = nameserverData?.nameservers ?? [];

  // Memoized per the Select-in-overflow freeze rule: never allocate a fresh
  // list per render for table input.
  const stagingDomainItems = useMemo(
    () => [
      { value: "own", label: "My own domain" },
      ...(stagingAllowed && stagingSuffix
        ? [{ value: "staging", label: `Free staging subdomain (.${stagingSuffix})` }]
        : []),
    ],
    [stagingAllowed, stagingSuffix],
  );

  const finalDomain = stagingMode ? allocatedStagingDomain : domain.trim();
  const hasDomain = finalDomain.length > 0 && !allocatingStaging;

  const trialDays = effectiveTrialDays(selectedPlan);
  const monthlyPrice = Number(selectedPlan?.price_monthly) || 0;
  // Trials start free: the wallet is only owed money once the org's trial
  // eligibility for the selected plan is used up.
  const dueNow = trialDays > 0 ? 0 : (checkoutBreakdown?.total ?? monthlyPrice);
  const walletBalance = wallet.data ?? 0;
  const needsFunds = Boolean(selectedPlan) && dueNow > 0 && walletBalance < dueNow;
  const fundWalletUrl = `/billing?reason=insufficient_hosting_funds&required=${dueNow.toFixed(6)}`;

  useEffect(() => {
    if (!stagingMode) {
      setAllocatedStagingDomain("");
      setAllocatingStaging(false);
      return;
    }

    let cancelled = false;
    setAllocatingStaging(true);
    setAllocatedStagingDomain("");
    apiClient
      .get<{ domain?: string }>("/hosting/staging-subdomain")
      .then((res) => {
        if (cancelled) return;
        const assigned = String(res?.domain ?? "").trim().toLowerCase();
        setAllocatedStagingDomain(assigned);
      })
      .catch((error: any) => {
        if (cancelled) return;
        setAllocatedStagingDomain("");
        toast.error(error?.message || "Could not assign a staging domain");
      })
      .finally(() => {
        if (!cancelled) setAllocatingStaging(false);
      });

    return () => {
      cancelled = true;
    };
  }, [stagingMode, stagingRequestId]);

  // Regions the selected plan can actually use, resolved to display names.
  const planServerGroupIds = features?.serverGroupIds ?? [];
  const planRegions: HostingRegion[] =
    planServerGroupIds.length > 0
      ? regions.filter((r) => planServerGroupIds.includes(r.id))
      : [];
  const selectedRegionName =
    planRegions.find((region) => region.id === regionId)?.name || "";

  // The picker is only meaningful when the plan offers more than one region
  // AND Enhance lets customers choose (allowServerGroupSelection) — Enhance
  // rejects a picked group with 403 not_allowed/plan otherwise. With a single
  // region the choice is automatic; with selection disallowed Enhance places
  // the website itself via the plan's defaults.
  const showRegionPicker =
    planRegions.length > 1 && features?.allowServerGroupSelection === true;
  const autoRegionId =
    !showRegionPicker && planRegions.length === 1 ? planRegions[0].id : "";

  useEffect(() => {
    // Auto-select the lone region (or clear a stale pick when the picker is
    // hidden). While the picker is visible the customer's choice is kept.
    setRegionId((current) => (showRegionPicker ? current : autoRegionId));
  }, [showRegionPicker, autoRegionId]);

  const handlePurchase = async () => {
    if (!selectedPlanId) {
      toast.error("Please select a plan");
      return;
    }
    if (!finalDomain) {
      toast.error(
        stagingMode
          ? "A staging domain is still being assigned"
          : "Please enter a domain",
      );
      return;
    }
    if (needsFunds) {
      navigate(fundWalletUrl);
      return;
    }

    setPurchasing(true);
    try {
      const purchasePromise = apiClient.post<{
        credentialsCreated?: boolean;
        credentialsEmailed?: boolean;
        ownerAssigned?: boolean;
        isTrial?: boolean;
      }>("/hosting/purchase", {
        planId: selectedPlanId,
        domain: finalDomain,
        useStagingDomain: stagingMode || undefined,
        regionId: regionId || undefined,
        ...checkoutPayload(checkoutAdjustments),
      });

      toast.promise(purchasePromise, {
        loading: `Provisioning hosting for ${finalDomain}…`,
        success: (r) => {
          if (r?.isTrial) {
            return "Hosting trial started successfully";
          }
          if (r?.credentialsCreated && r?.credentialsEmailed) {
            return "Hosting subscription purchased. Panel credentials emailed.";
          }
          if (r?.credentialsCreated) {
            return "Hosting subscription purchased. Account created — use panel password reset if email does not arrive.";
          }
          return "Hosting subscription purchased successfully";
        },
        error: (e: any) => e?.message || "Failed to purchase hosting",
      });

      const result = await purchasePromise;

      if (result?.ownerAssigned === false) {
        toast.warningDescribed(
          "Owner role not assigned",
          "Hosting purchased, but your panel Owner role could not be assigned automatically. Support has been notified.",
        );
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: hostingKeys.services() }),
        queryClient.invalidateQueries({ queryKey: hostingKeys.plans() }),
        queryClient.invalidateQueries({ queryKey: billingKeys.wallet() }),
      ]);
      navigate("/hosting");
    } catch (error: any) {
      // Balance dropped between load and submit — the server rejects with a
      // 409 code the store can act on even in production.
      if (error?.status === 409 && error?.code === "insufficient_balance") {
        navigate(fundWalletUrl);
        return;
      }
      if (stagingMode && error?.status === 409) {
        setStagingRequestId((id) => id + 1);
      }
    } finally {
      setPurchasing(false);
    }
  };

  const backButton = (
    <Button variant="ghost" size="sm" onClick={() => navigate("/hosting")}>
      <ArrowLeft data-icon="inline-start" />
      Back to Hosting
    </Button>
  );

  if (!statusData?.enabled) {
    return (
      <CheckoutShell
        title="Web hosting"
        description="Web hosting is not currently available."
        actions={backButton}
      >
        {null}
      </CheckoutShell>
    );
  }

  return (
    <CheckoutShell
      title="Web hosting"
      description="Select a web hosting plan and configure your subscription."
      actions={backButton}
      summary={
        <CheckoutSection title="Order" description="Charged to your wallet.">
          <SummaryLine label="Plan">
            {selectedPlan?.name || (
              <span className="text-muted-foreground">Choose a plan</span>
            )}
          </SummaryLine>
          <SummaryLine label="Domain">
            {finalDomain || <span className="text-muted-foreground">—</span>}
          </SummaryLine>
          <SummaryLine label="Region">
            {selectedRegionName || (
              <span className="text-muted-foreground">—</span>
            )}
          </SummaryLine>
          {selectedPlan && trialDays <= 0 ? (
            <CheckoutAdjustments
              className="border-0 bg-transparent p-0 shadow-none"
              subtotal={monthlyPrice}
              kind="hosting"
              value={checkoutAdjustments}
              onChange={setCheckoutAdjustments}
              onBreakdown={setCheckoutBreakdown}
            />
          ) : null}
          {selectedPlan && dueNow > 0 ? (
            <SummaryLine label="Wallet balance">
              {formatPrice(walletBalance)}
            </SummaryLine>
          ) : null}
          <CheckoutTotal
            label="Monthly total"
            value={
              selectedPlan
                ? formatPrice(
                    trialDays > 0
                      ? monthlyPrice
                      : (checkoutBreakdown?.total ?? monthlyPrice),
                  )
                : "—"
            }
            context={
              trialDays > 0
                ? `${trialDays}-day trial, then billed monthly`
                : "Billed monthly from your wallet"
            }
          />
          <Button
            onClick={
              needsFunds ? () => navigate(fundWalletUrl) : handlePurchase
            }
            disabled={purchasing || !selectedPlanId || !hasDomain}
          >
            {purchasing ? (
              <>
                <Loader2 data-icon="inline-start" className="animate-spin" />
                Processing
              </>
            ) : needsFunds ? (
              "Fund wallet"
            ) : trialDays > 0 ? (
              "Start trial"
            ) : (
              "Purchase"
            )}
          </Button>
        </CheckoutSection>
      }
    >
      {plansLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : plans.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed border-border p-12 text-center">
          <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
            <Server className="size-5 text-primary" />
          </IconStack>
          <h3 className="mb-2 text-lg font-medium">No plans available</h3>
          <p className="text-muted-foreground">
            There are no active hosting plans at the moment. Please check back later.
          </p>
        </div>
      ) : (
        <>
          <CheckoutSection
            title="Plan"
            description="Monthly price is charged to your wallet."
          >
            <RadioGroup
              value={selectedPlanId}
              onValueChange={(next) => {
                setSelectedPlanId(next);
                setRegionId("");
              }}
              className="grid gap-3 sm:grid-cols-2"
            >
              {plans.map((plan) => {
                const selected = plan.id === selectedPlanId;
                const planFeatures = plan.features;
                const planTrial = effectiveTrialDays(plan);
                const disk = planFeatures?.resources?.diskspace?.total;
                const transfer = planFeatures?.resources?.transfer?.total;
                const specs = [
                  `${formatResource(planFeatures?.resources?.websites?.total)} websites`,
                  disk != null ? formatCapacity(disk) + " disk" : "∞ disk",
                  `${formatResource(planFeatures?.resources?.mailboxes?.total)} mailboxes`,
                  `${formatResource(planFeatures?.resources?.mysqlDbs?.total)} databases`,
                  transfer != null ? formatCapacity(transfer) + " transfer" : "∞ transfer",
                  phpDisplay(planFeatures?.defaultPhpVersion),
                ];
                return (
                  <Card
                    key={plan.id}
                    className={cn(
                      "border-l-2 border-l-primary/40",
                      selected && "ring-primary",
                    )}
                  >
                    <label className="flex cursor-pointer flex-col gap-3 px-(--card-spacing)">
                      <span className="flex items-start justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <RadioGroupItem value={plan.id} id={`plan-${plan.id}`} />
                          <span className="font-medium">{plan.name}</span>
                        </span>
                        <span className="flex flex-wrap justify-end gap-1">
                          {planTrial > 0 ? (
                            <Badge variant="secondary" className="text-xs font-normal">
                              {planTrial}-day trial
                            </Badge>
                          ) : null}
                          {plan.is_reseller_plan ? (
                            <Badge variant="secondary">Reseller</Badge>
                          ) : planFeatures?.planType ? (
                            <Badge variant="outline" className="capitalize">
                              {planFeatures.planType}
                            </Badge>
                          ) : null}
                          {planFeatures?.redisAllowed ? (
                            <Badge variant="secondary" className="text-xs">
                              Redis
                            </Badge>
                          ) : null}
                          {planFeatures?.persistentAppsAllowed ? (
                            <Badge variant="secondary" className="text-xs">
                              Node.js
                            </Badge>
                          ) : null}
                        </span>
                      </span>
                      <span className="text-lg font-medium tabular-nums">
                        {formatPrice(Number(plan.price_monthly) || 0)}
                        <span className="text-sm font-normal text-muted-foreground">
                          {" "}
                          / month
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {specs.join(" · ")}
                      </span>
                      <PlanRegionBadges
                        serverGroupIds={planFeatures?.serverGroupIds}
                        regions={regions}
                      />
                    </label>
                  </Card>
                );
              })}
            </RadioGroup>
          </CheckoutSection>

          {selectedPlan ? (
            <CheckoutSection
              title="Domain"
              description={
                isReseller
                  ? "Primary domain for the reseller organization."
                  : "The site is created on this domain."
              }
            >
              {isReseller && customerLimit ? (
                <p className="text-sm text-muted-foreground">
                  This plan lets you host up to{" "}
                  <span className="font-medium text-foreground">{customerLimit}</span>{" "}
                  customer{customerLimit === "1" ? "" : "s"}.
                </p>
              ) : null}
              {stagingAllowed ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="domain-mode">Domain type</Label>
                  <Select
                    items={stagingDomainItems}
                    value={useStagingMode ? "staging" : "own"}
                    onValueChange={(v) => setUseStagingMode(v === "staging")}
                  >
                    <SelectTrigger id="domain-mode" aria-label="Domain type">
                      <SelectValue placeholder="Choose a domain type" />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {stagingDomainItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              {stagingMode ? (
                <div className="flex h-8 min-w-0 items-center rounded-md border border-input bg-muted px-3 font-mono text-sm">
                  {allocatingStaging ? (
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" />
                      Assigning a staging domain…
                    </span>
                  ) : (
                    <span className="truncate text-foreground">
                      {allocatedStagingDomain || "Staging domain unavailable"}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="domain">
                    {isReseller ? "Primary reseller domain" : "Domain"}
                  </Label>
                  <Input
                    id="domain"
                    placeholder="example.com"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                  />
                </div>
              )}
              {stagingMode ? (
                <p className="text-xs text-muted-foreground">
                  A test website on our staging domain. You can make it live on
                  your own domain later from the hosting page.
                </p>
              ) : (
                <div className="space-y-2 rounded-lg border-l-2 border-l-primary/40 bg-card p-3 ring-1 ring-foreground/10">
                  <p className="text-sm font-medium">
                    At your registrar, set these nameservers
                  </p>
                  {nameserversLoading ? (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" />
                      Loading DNS targets…
                    </p>
                  ) : brandingNameservers.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Nameservers are not configured yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {brandingNameservers.map((ns) => (
                        <NameserverCopyRow key={ns} value={ns} />
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    After the site is provisioned, you can instead point an A
                    record at the site primary IP.
                  </p>
                </div>
              )}
            </CheckoutSection>
          ) : null}

          {showRegionPicker ? (
            <CheckoutSection
              title="Region"
              description="Where this subscription is provisioned."
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="region">Datacenter</Label>
                <Select
                  items={selectItems(
                    planRegions,
                    (region) => region.id,
                    (region) => region.name,
                  )}
                  value={regionId}
                  onValueChange={setRegionId}
                >
                  <SelectTrigger id="region">
                    <SelectValue placeholder="Select a region" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {planRegions.map((region) => (
                      <SelectItem key={region.id} value={region.id}>
                        {region.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CheckoutSection>
          ) : null}
        </>
      )}
    </CheckoutShell>
  );
}
