import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import {
  usePlatformPlans,
  usePlatformRegions,
  usePlatformServers,
} from "@/hooks/usePlatform";
import { useWalletBalance } from "@/components/billing/useBillingData";
import { useAvailableReservedIps, RESERVED_IPS_QUERY_KEY } from "@/hooks/useReservedIps";
import { generateUniquePlatformLabel } from "@/lib/vpsLabelGenerator";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { PlatformWalletFundCard } from "@/components/AppServers/PlatformWalletFundCard";
import { RegionAccordionSelect, type RegionLike } from "@/components/VPS/RegionAccordionSelect";
import { WizardSummary } from "@/components/AppServers/wizard/WizardSummary";
import { StepPlan } from "@/components/AppServers/wizard/StepPlan";
import { StepNetwork } from "@/components/AppServers/wizard/StepNetwork";
import { StepAccess } from "@/components/AppServers/wizard/StepAccess";
import { validatePassword } from "@/lib/passwordStrength";
import {
  CheckoutAdjustments,
  EMPTY_CHECKOUT_ADJUSTMENTS,
  checkoutPayload,
  type OrderPriceBreakdown,
} from "@/components/billing/CheckoutAdjustments";
import {
  CheckoutSection,
  CheckoutShell,
} from "@/components/billing/CheckoutShell";
import { cn } from "@/lib/utils";

export default function AppServerNew() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const {
    data: plansData,
    isLoading: plansLoading,
    isError: plansError,
    refetch: refetchPlans,
  } = usePlatformPlans();
  const { data: serversData } = usePlatformServers();
  const wallet = useWalletBalance();

  const [planId, setPlanId] = useState("");
  const [region, setRegion] = useState("");
  const [reservedIpId, setReservedIpId] = useState("");
  const [backupsEnabled, setBackupsEnabled] = useState(false);
  const [label, setLabel] = useState("");
  const [rootPassword, setRootPassword] = useState("");
  const [sshKeys, setSshKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [checkoutAdjustments, setCheckoutAdjustments] = useState(
    EMPTY_CHECKOUT_ADJUSTMENTS,
  );
  const [checkoutBreakdown, setCheckoutBreakdown] =
    useState<OrderPriceBreakdown | null>(null);

  const {
    data: regionsData,
    isLoading: regionsLoading,
    error: regionsError,
  } = usePlatformRegions(planId);
  const { available: availableReservedIps } = useAvailableReservedIps(region);

  const plans = plansData?.plans ?? [];
  const regions: RegionLike[] = useMemo(
    () =>
      (regionsData?.regions ?? []).map((r: any) => ({
        id: String(r.id || ""),
        label: String(r.label || r.id || ""),
        country: r.country ? String(r.country) : undefined,
        status: r.status ? String(r.status) : undefined,
      })),
    [regionsData?.regions],
  );

  const selectedPlan = plans.find((p) => p.id === planId);
  const price = Number(selectedPlan?.price_monthly || 0);
  const backupPrice = Number(selectedPlan?.backup_price_monthly || 0);
  const catalogTotal = price + (backupsEnabled ? backupPrice : 0);
  const dueNow = checkoutBreakdown?.total ?? catalogTotal;
  const walletBalance = wallet.data ?? 0;
  const funded = walletBalance >= dueNow && dueNow > 0;
  const selectedIpAddress =
    availableReservedIps.find((ip) => ip.id === reservedIpId)?.address || null;
  const passwordValid = Boolean(rootPassword) && !validatePassword(rootPassword);

  useEffect(() => {
    if (label) return;
    const existing = (serversData?.servers ?? []).map((s: { label?: string }) =>
      String(s.label || ""),
    );
    setLabel(generateUniquePlatformLabel(existing));
  }, [label, serversData?.servers]);

  // Regions are plan-gated and reservations are region-gated, so a change
  // upstream invalidates everything downstream of it.
  const changePlan = (next: string) => {
    if (next === planId) return;
    setPlanId(next);
    setRegion("");
    setReservedIpId("");
  };
  const changeRegion = (next: string) => {
    if (next === region) return;
    setRegion(next);
    setReservedIpId("");
  };

  const blockedReason = (() => {
    if (!planId) return "Choose a plan to continue.";
    if (!region) return "Choose a region to continue.";
    if (!passwordValid) return "Set a valid root password to continue.";
    if (!label) return "Assigning a server name…";
    if (!funded) return "Add funds to your wallet to continue.";
    return null;
  })();

  const submit = async () => {
    if (!planId || !region) {
      toast.error("Choose a plan and region");
      return;
    }
    if (!passwordValid) {
      toast.error("Set a valid root password");
      return;
    }
    if (!funded) {
      toast.error("Add funds to your wallet first");
      return;
    }
    setBusy(true);
    try {
      const res = (await apiClient.post("/platform/servers", {
        planId,
        region,
        deployType: "docker",
        label,
        backupsEnabled,
        reservedIpId: reservedIpId || undefined,
        rootPassword,
        sshKeys: sshKeys.length > 0 ? sshKeys : undefined,
        ...checkoutPayload(checkoutAdjustments),
      })) as { server: { id: string } };
      toast.success("Server purchase started");
      if (reservedIpId) {
        void queryClient.invalidateQueries({ queryKey: RESERVED_IPS_QUERY_KEY });
      }
      navigate(`/app-platform/${res.server.id}/overview`);
    } catch (error: any) {
      const code = String(error?.code || "");
      if (code === "RESERVED_IP_GONE" || code === "ALREADY_IN_USE") {
        // Someone else took it, or it vanished at the provider. Refresh the
        // list and drop the selection so they can pick again.
        await queryClient.invalidateQueries({ queryKey: RESERVED_IPS_QUERY_KEY });
        setReservedIpId("");
      }
      toast.error(error?.message || "Failed to create server");
    } finally {
      setBusy(false);
    }
  };

  return (
    <CheckoutShell
      title="New app server"
      description="Choose a plan and region. The server name is assigned automatically, like a VPS. Hostname appears after the server gets an IP. After the server is ready, install apps from its Applications tab."
      summary={
        <CheckoutSection title="Order" description="Prepaid from your wallet.">
          <WizardSummary
            label={label}
            planName={selectedPlan?.name}
            planPrice={price}
            regionId={region}
            regionLabel={regions.find((r) => r.id === region)?.label}
            reservedIpAddress={selectedIpAddress}
            backupsEnabled={backupsEnabled}
            backupPrice={backupPrice}
            rootPasswordSet={passwordValid}
            sshKeyCount={sshKeys.length}
            total={dueNow}
            walletBalance={walletBalance}
            funded={funded}
          >
            {catalogTotal > 0 ? (
              <CheckoutAdjustments
                className="border-0 bg-transparent p-0 shadow-none"
                subtotal={catalogTotal}
                kind="platform"
                value={checkoutAdjustments}
                onChange={setCheckoutAdjustments}
                onBreakdown={setCheckoutBreakdown}
              />
            ) : null}
          </WizardSummary>
          {!funded && dueNow > 0 ? (
            <PlatformWalletFundCard needed={dueNow} />
          ) : null}
          <Button type="button" disabled={busy || Boolean(blockedReason)} onClick={() => void submit()}>
            {busy ? (
              <>
                <Loader2 data-icon="inline-start" className="animate-spin" />
                Purchasing
              </>
            ) : (
              "Pay month and provision"
            )}
          </Button>
          {blockedReason ? (
            <p className="text-xs text-muted-foreground">{blockedReason}</p>
          ) : null}
        </CheckoutSection>
      }
    >
      <CheckoutSection title="Plan" description="Size the server.">
        <StepPlan
          plans={plans}
          isLoading={plansLoading}
          isError={plansError}
          onRetry={() => void refetchPlans()}
          value={planId}
          onChange={changePlan}
        />
      </CheckoutSection>

      <CheckoutSection
        title="Region"
        description={planId ? "Pick a datacenter." : "Choose a plan first."}
      >
        <fieldset
          disabled={!planId}
          className={cn("min-w-0 border-0 p-0", !planId && "opacity-50")}
        >
          <RegionAccordionSelect
            regions={regions}
            selectedRegion={region}
            onSelect={changeRegion}
            loading={Boolean(planId) && regionsLoading}
            error={regionsError ? "Failed to load regions" : null}
            disabled={!planId}
          />
        </fieldset>
      </CheckoutSection>

      <CheckoutSection
        title="Network"
        description={region ? "IP and backups." : "Choose a region first."}
      >
        <fieldset
          disabled={!region}
          className={cn("min-w-0 border-0 p-0", !region && "opacity-50")}
        >
          <StepNetwork
            region={region}
            reservedIpId={reservedIpId}
            onReservedIpChange={setReservedIpId}
            backupsEnabled={backupsEnabled}
            onBackupsChange={setBackupsEnabled}
            backupPrice={backupPrice}
          />
        </fieldset>
      </CheckoutSection>

      <CheckoutSection
        title="Access"
        description={region ? "Root password and SSH keys." : "Choose a region first."}
      >
        <fieldset
          disabled={!region}
          className={cn("min-w-0 border-0 p-0", !region && "opacity-50")}
        >
          <StepAccess
            rootPassword={rootPassword}
            onRootPasswordChange={setRootPassword}
            sshKeys={sshKeys}
            onSshKeysChange={setSshKeys}
          />
        </fieldset>
      </CheckoutSection>
    </CheckoutShell>
  );
}
