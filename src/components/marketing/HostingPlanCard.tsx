import { motion, type Variants } from "framer-motion";
import { ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { MarketingPlanCard } from "@/components/marketing/MarketingPlanCard";
import { getHostingFeatureSpecRows, isResellerHostingPlan } from "@/lib/hostingPlanFeatures";
import type { HostingPlan } from "@/hooks/useHosting";
import { cn } from "@/lib/utils";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";

const revealContainer: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.08 } },
};

const revealItem: Variants = {
  hidden: { opacity: 0, y: 22 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] },
  },
};

const GRID_CLASS_BY_COLUMNS: Record<number, string> = {
  1: "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-1",
  2: "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-2",
  3: "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3",
  4: "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4",
  5: "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-5",
  6: "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-6",
};

const pickColumnCount = (planCount: number): number => {
  if (planCount <= 0) return 1;

  const exact: Record<number, number> = {
    1: 1,
    2: 2,
    3: 3,
    4: 2,
    5: 3,
    6: 3,
    7: 4,
    8: 4,
    9: 3,
    10: 5,
    11: 4,
    12: 4,
  };

  const mapped = exact[planCount];
  if (mapped) return mapped;

  const cols = Math.round(Math.sqrt(planCount));
  return Math.max(2, Math.min(6, cols));
};

function hostingTypeLabel(plan: HostingPlan): string {
  return plan.features?.planType || plan.service_type || "hosting";
}

export function HostingPlanCard({
  plan,
  compact = false,
  eyebrow,
  ctaLabel = "Start Hosting",
  ctaTo = "/register",
}: {
  plan: HostingPlan;
  compact?: boolean;
  eyebrow?: string;
  ctaLabel?: string;
  ctaTo?: string;
}) {
  const { formatCatalogMonthly } = useMoneyFormat();
  const specRows = getHostingFeatureSpecRows(plan, compact ? 6 : undefined);
  const features = specRows.length > 0
    ? specRows
    : [{ key: "fallback", label: "Managed website hosting", icon: ShieldCheck }];

  const trialDays = Number(plan.trial_days ?? 0);

  return (
    <MarketingPlanCard
      eyebrow={eyebrow}
      name={plan.name}
      badges={
        <>
          {trialDays > 0 ? (
            <Badge variant="outline" className="text-xs">
              {trialDays}-day trial
            </Badge>
          ) : null}
          <Badge variant="secondary" className="text-xs capitalize">
            {hostingTypeLabel(plan)}
          </Badge>
          {isResellerHostingPlan(plan) ? (
            <Badge variant="secondary" className="text-xs">
              Reseller
            </Badge>
          ) : null}
        </>
      }
      description={plan.description || undefined}
      price={
        <>
          <span className={compact ? "text-4xl font-bold tracking-tight" : "text-3xl font-bold"}>
            {formatCatalogMonthly(plan.price_monthly)}
          </span>
          <span className="text-muted-foreground">{compact ? "/month" : "/month"}</span>
        </>
      }
      features={features}
      footerNote={{
        key: "cpfence",
        label: "cPFence security included",
        icon: ShieldCheck,
      }}
      ctaLabel={ctaLabel}
      ctaTo={ctaTo}
      compact={compact}
    />
  );
}

export function HostingPlanGrid({
  plans,
  className,
  compact = false,
}: {
  plans: HostingPlan[];
  className?: string;
  compact?: boolean;
}) {
  const cols = pickColumnCount(plans.length);
  const gridClasses = GRID_CLASS_BY_COLUMNS[cols] ?? GRID_CLASS_BY_COLUMNS[6];

  return (
    <motion.div
      variants={revealContainer}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true }}
      className={cn(gridClasses, className)}
    >
      {plans.map((plan) => (
        <motion.div key={plan.id} variants={revealItem} className="h-full">
          <HostingPlanCard plan={plan} compact={compact} />
        </motion.div>
      ))}
    </motion.div>
  );
}
