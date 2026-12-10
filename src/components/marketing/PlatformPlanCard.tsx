import { motion, type Variants } from "framer-motion";
import { Cpu, HardDrive, Globe, ShieldCheck, Wallet } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { MarketingPlanCard } from "@/components/marketing/MarketingPlanCard";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { cn } from "@/lib/utils";
import {
  formatTransferGb,
  platformDiskGb,
  platformMemoryGb,
  type PublicPlatformPlan,
} from "@/lib/publicPlatformPlan";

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

function platformPlanFeatures(plan: PublicPlatformPlan) {
  const memoryGb = platformMemoryGb(plan);
  const storageGb = platformDiskGb(plan);
  const features = [];
  if (plan.vcpus > 0) {
    features.push({ key: "vcpu", label: `${plan.vcpus} vCPU`, icon: Cpu });
  }
  if (memoryGb > 0) {
    features.push({ key: "memory", label: `${memoryGb} GB memory`, icon: HardDrive });
  }
  if (storageGb > 0) {
    features.push({ key: "disk", label: `${storageGb} GB SSD`, icon: HardDrive });
  }
  if (plan.transfer_gb > 0) {
    features.push({
      key: "transfer",
      label: `${formatTransferGb(plan.transfer_gb)} transfer`,
      icon: Globe,
    });
  }
  features.push({ key: "prepaid", label: "Monthly prepaid", icon: Wallet });
  return features;
}

export function PlatformPlanCard({
  plan,
  compact = false,
  eyebrow,
  ctaLabel = "Get started",
  ctaTo = "/register",
}: {
  plan: PublicPlatformPlan;
  compact?: boolean;
  eyebrow?: string;
  ctaLabel?: string;
  ctaTo?: string;
}) {
  const { formatCatalogMonthly } = useMoneyFormat();

  return (
    <MarketingPlanCard
      eyebrow={eyebrow}
      name={plan.name}
      badges={
        <Badge variant="secondary" className="text-xs">
          Monthly prepaid
        </Badge>
      }
      price={
        <>
          <span className={compact ? "text-4xl font-bold tracking-tight" : "text-3xl font-bold"}>
            {formatCatalogMonthly(plan.price_monthly)}
          </span>
          <span className="text-muted-foreground">/month</span>
        </>
      }
      features={platformPlanFeatures(plan)}
      footerNote={{
        key: "cancel",
        label: "Cancel at period end",
        icon: ShieldCheck,
      }}
      ctaLabel={ctaLabel}
      ctaTo={ctaTo}
      compact={compact}
    />
  );
}

export function PlatformPlanGrid({
  plans,
  className,
  compact = false,
}: {
  plans: PublicPlatformPlan[];
  className?: string;
  compact?: boolean;
}) {
  return (
    <motion.div
      variants={revealContainer}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true }}
      className={cn("grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3", className)}
    >
      {plans.map((plan) => (
        <motion.div key={plan.id} variants={revealItem} className="h-full">
          <PlatformPlanCard plan={plan} compact={compact} />
        </motion.div>
      ))}
    </motion.div>
  );
}
