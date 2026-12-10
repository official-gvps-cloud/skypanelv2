import { Cpu, HardDrive, Globe, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { MarketingPlanCard } from "@/components/marketing/MarketingPlanCard";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import type { VPSPlan } from "@/types/vps";

function soldMonthly(plan: VPSPlan): number {
  if (typeof plan.price_monthly === "number" && Number.isFinite(plan.price_monthly)) {
    return plan.price_monthly;
  }
  return (Number(plan.base_price) || 0) + (Number(plan.markup_price) || 0);
}

function soldHourly(plan: VPSPlan): number {
  if (typeof plan.price_hourly === "number" && Number.isFinite(plan.price_hourly)) {
    return plan.price_hourly;
  }
  return soldMonthly(plan) / 730;
}

function vpsPlanFeatures(plan: VPSPlan) {
  const specs = plan.specifications || {};
  const memoryGb = specs.memory_gb ?? (specs.memory ? Math.round(Number(specs.memory) / 1024) : 0);
  const storageGb = specs.storage_gb ?? (specs.disk ? Math.round(Number(specs.disk) / 1024) : 0);
  const transferGb = specs.transfer_gb || specs.bandwidth_gb || specs.transfer || 0;
  const features = [];
  if (Number(specs.vcpus) > 0) {
    features.push({ key: "vcpu", label: `${specs.vcpus} vCPU`, icon: Cpu });
  }
  if (memoryGb > 0) {
    features.push({ key: "memory", label: `${memoryGb} GB memory`, icon: HardDrive });
  }
  if (storageGb > 0) {
    features.push({ key: "disk", label: `${storageGb} GB SSD`, icon: HardDrive });
  }
  if (Number(transferGb) > 0) {
    const gb = Number(transferGb);
    const transferLabel = gb >= 1000 ? `${gb / 1000} TB transfer` : `${gb} GB transfer`;
    features.push({ key: "transfer", label: transferLabel, icon: Globe });
  }
  return features;
}

export function VpsPlanCard({
  plan,
  categoryLabel,
  compact = false,
  eyebrow,
  ctaLabel = "Get started",
  ctaTo = "/register",
}: {
  plan: VPSPlan;
  categoryLabel?: string;
  compact?: boolean;
  eyebrow?: string;
  ctaLabel?: string;
  ctaTo?: string;
}) {
  const { formatCatalogHourly, formatCatalogMonthly } = useMoneyFormat();
  const monthly = soldMonthly(plan);
  const hourly = soldHourly(plan);

  return (
    <MarketingPlanCard
      eyebrow={eyebrow}
      name={plan.name}
      badges={
        categoryLabel ? (
          <Badge variant="secondary" className="text-xs capitalize">
            {categoryLabel}
          </Badge>
        ) : null
      }
      price={
        <>
          <span className={compact ? "text-4xl font-bold tracking-tight" : "text-3xl font-bold"}>
            {formatCatalogHourly(hourly)}
          </span>
          <span className="text-muted-foreground">/hr</span>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatCatalogMonthly(monthly)}/mo equivalent
          </p>
        </>
      }
      features={vpsPlanFeatures(plan)}
      footerNote={{
        key: "included",
        label: "Root access · DDoS · 99.9% SLA",
        icon: ShieldCheck,
      }}
      ctaLabel={ctaLabel}
      ctaTo={ctaTo}
      compact={compact}
    />
  );
}
