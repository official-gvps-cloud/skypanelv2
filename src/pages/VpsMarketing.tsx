import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, type Variants } from "framer-motion";
import {
  ArrowRight,
  Globe,
  HardDrive,
  KeyRound,
  ShieldCheck,
  Terminal,
  Timer,
  Wallet,
} from "lucide-react";

import MarketingPageShell from "@/components/MarketingPageShell";
import { MarketingHero } from "@/components/marketing/MarketingHero";
import { VpsPlanTable } from "@/components/marketing/VpsPlanTable";
import { VpsPlanCard } from "@/components/marketing/VpsPlanCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { IconStack } from "@/components/shared/icon-stack";
import { useEnabledCategoryMappings } from "@/hooks/useCategoryMappings";
import { apiClient } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";
import type { CategoryMapping } from "@/types/categoryMappings";
import type { VPSPlan } from "@/types/vps";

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

const capabilities = [
  {
    icon: KeyRound,
    title: "Full root access",
    description:
      "Every instance ships with root. Install what you need, configure the stack, and keep complete control of the guest.",
  },
  {
    icon: Terminal,
    title: "Browser SSH",
    description:
      "Open a web terminal from the console — no extra client required. SSH keys live on your account and attach at create time.",
  },
  {
    icon: Timer,
    title: "Hourly prepaid metering",
    description:
      "Fund the org wallet and pay only for what you run. Instances bill hourly from the live catalog rate, not a locked monthly contract.",
  },
  {
    icon: ShieldCheck,
    title: "DDoS protection included",
    description:
      "Network-layer protection runs on our infrastructure backend to help keep workloads online during attacks.",
  },
  {
    icon: HardDrive,
    title: "SSD, IPv4, and IPv6",
    description:
      "High-performance SSD storage with dual-stack networking on every plan. Attach block volumes when you need more disk.",
  },
  {
    icon: Globe,
    title: "Global regions",
    description:
      "Deploy close to users. The regions page lists live locations and a latency guide so you can pick the right site.",
  },
  {
    icon: Wallet,
    title: "Prepaid org wallet",
    description:
      "Add funds with crypto. The same wallet covers VPS compute, block storage, and egress — no surprise invoice at month end.",
  },
  {
    icon: ShieldCheck,
    title: "99.9% uptime SLA",
    description:
      "Production-grade virtual servers with a published SLA, instant deploy, and a web console for power, networking, and rescue.",
  },
];

const normalizePrice = (amount: number | string | null | undefined): number => {
  const value = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(value) || value === undefined || value < 0) return 0;
  return value;
};

const soldMonthly = (plan: VPSPlan): number => {
  if (typeof plan.price_monthly === "number" && Number.isFinite(plan.price_monthly)) {
    return plan.price_monthly;
  }
  return (Number(plan.base_price) || 0) + (Number(plan.markup_price) || 0);
};

const getFeaturedVpsPlan = (plans: VPSPlan[]): VPSPlan | null => {
  if (plans.length === 0) return null;
  const sorted = plans
    .map((plan) => ({ plan, price: normalizePrice(soldMonthly(plan)) }))
    .filter(({ price }) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a.price - b.price);
  return sorted[0]?.plan ?? plans[0] ?? null;
};

const categoryLabelFor = (
  mappings: CategoryMapping[],
  typeClass: string,
): string => {
  const key = typeClass.toLowerCase();
  const mapping = mappings.find(
    (item) => item.original_category.toLowerCase() === key,
  );
  return mapping?.custom_name || typeClass;
};

interface VpsCatalogState {
  enabled: boolean;
  plans: VPSPlan[];
  isLoading: boolean;
}

const useVpsCatalog = (): VpsCatalogState => {
  const [enabled, setEnabled] = useState(false);
  const [plans, setPlans] = useState<VPSPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const loadPlans = async () => {
      try {
        const response = await apiClient.get<{
          enabled?: boolean;
          plans?: VPSPlan[];
        }>("/pricing/vps");

        if (!mounted) return;
        setEnabled(response.enabled !== false);
        setPlans(response.plans ?? []);
      } catch {
        if (!mounted) return;
        setEnabled(false);
        setPlans([]);
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    void loadPlans();
    return () => {
      mounted = false;
    };
  }, []);

  return { enabled, plans, isLoading };
};

const VpsHero = ({
  enabled,
  plans,
  isLoading,
  categoryLabelFor: labelFor,
}: VpsCatalogState & { categoryLabelFor: (typeClass: string) => string }) => {
  const featuredPlan = getFeaturedVpsPlan(plans);

  return (
    <section className="relative overflow-hidden border-b border-border/40 pt-[var(--topbar-height,5rem)]">
      <div className="home-orb home-orb--1" aria-hidden />
      <div className="home-orb home-orb--2" aria-hidden />
      <div className="home-grid-mask absolute inset-0" aria-hidden />

      <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-20 pt-24 sm:px-6 lg:grid-cols-[1fr_0.9fr] lg:px-8 lg:pb-24 lg:pt-28">
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.65 }}
          className="space-y-8"
        >
          <MarketingHero
            eyebrow={
              <Badge
                variant="outline"
                className="home-shimmer-badge w-fit rounded-none border-primary/30 bg-primary/5 px-4 py-1.5 text-primary"
              >
                <Globe className="mr-2 h-3.5 w-3.5" />
                Cloud VPS
              </Badge>
            }
            title={`Hourly virtual servers in the ${BRAND_NAME} console`}
            subtitle="Full root, browser SSH, SSD, DDoS protection, and dual-stack networking. Meter what you run from a prepaid wallet — no locked monthly contract."
            actions={
              <>
                <Button size="lg" className="h-12 px-7 home-btn-glow group" asChild>
                  <Link to="/register">
                    Create Account
                    <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" className="h-12 px-7" asChild>
                  <Link to="/pricing">View VPS Pricing</Link>
                </Button>
              </>
            }
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.15 }}
        >
          {featuredPlan ? (
            <VpsPlanCard
              plan={featuredPlan}
              categoryLabel={labelFor(featuredPlan.type_class || "compute")}
              compact
              eyebrow="Featured VPS plan"
              ctaLabel="View VPS Pricing"
              ctaTo="/pricing"
            />
          ) : (
            <Card className="home-glass-panel home-animated-border border-primary/25">
              <CardContent className="space-y-3 p-6">
                <p className="text-xs uppercase tracking-[0.3em] text-primary">
                  Featured VPS plan
                </p>
                <h3 className="text-lg font-semibold">
                  {isLoading
                    ? "Loading live VPS catalog"
                    : enabled
                      ? "No active plans yet"
                      : "VPS catalog not configured"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {isLoading
                    ? "Fetching the latest compute plans from the API."
                    : enabled
                      ? "VPS is enabled, but no active plans are available yet."
                      : "Enable the VPS product to surface live compute plans here."}
                </p>
              </CardContent>
            </Card>
          )}
        </motion.div>
      </div>
    </section>
  );
};

const CapabilityGrid = () => (
  <section className="py-24 sm:py-28">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <motion.div
        variants={revealContainer}
        initial="hidden"
        whileInView="show"
        viewport={{ once: true }}
        className="grid gap-5 md:grid-cols-2 lg:grid-cols-4"
      >
        {capabilities.map((item) => (
          <motion.div key={item.title} variants={revealItem}>
            <Card className="home-gradient-border-top home-feature-card h-full border-primary/25">
              <CardContent className="space-y-4 p-6">
                <div className="flex h-11 w-11 items-center justify-center rounded-sm border border-primary/20 bg-muted">
                  <item.icon className="h-5 w-5 text-primary" />
                </div>
                <h2 className="text-lg font-semibold">{item.title}</h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {item.description}
                </p>
              </CardContent>
            </Card>
          </motion.div>
        ))}
      </motion.div>
    </div>
  </section>
);

const VpsCatalogSection = ({
  enabled,
  plans,
  categoryLabelFor: labelFor,
}: Pick<VpsCatalogState, "enabled" | "plans"> & {
  categoryLabelFor: (typeClass: string) => string;
}) => {
  return (
    <section className="border-y border-border/40 bg-muted/20 py-24 sm:py-28">
      <div className="mx-auto max-w-7xl space-y-10 px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <Badge
            variant="outline"
            className="mb-4 rounded-none border-primary/30 px-4 py-1.5 text-primary"
          >
            Live catalog
          </Badge>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Choose a size. Meter what you run.
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">
            Rates come from the live VPS catalog. Every plan includes root access,
            browser SSH, SSD, DDoS protection, and a 99.9% uptime SLA.
          </p>
        </div>

        {!enabled ? (
          <Card className="border-primary/25 border-l-2 border-l-primary/40">
            <CardContent className="flex flex-col items-center py-12 text-center">
              <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
                <Globe className="size-5 text-primary" />
              </IconStack>
              <h3 className="mb-2 text-lg font-medium">VPS catalog is not enabled</h3>
              <p className="mx-auto max-w-xl text-muted-foreground">
                Virtual servers can be enabled by turning on the VPS product and publishing active plans.
              </p>
            </CardContent>
          </Card>
        ) : plans.length === 0 ? (
          <Card className="border-primary/25 border-l-2 border-l-primary/40">
            <CardContent className="flex flex-col items-center py-12 text-center">
              <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
                <HardDrive className="size-5 text-primary" />
              </IconStack>
              <h3 className="mb-2 text-lg font-medium">No active VPS plans yet</h3>
              <p className="mx-auto max-w-xl text-muted-foreground">
                VPS is enabled, but no active plans are configured for checkout.
              </p>
            </CardContent>
          </Card>
        ) : (
          <VpsPlanTable plans={plans} categoryLabelFor={labelFor} />
        )}
      </div>
    </section>
  );
};

export default function VpsMarketing() {
  const catalog = useVpsCatalog();
  const { data: enabledCategoryMappings = [] } = useEnabledCategoryMappings();
  const labelFor = (typeClass: string) =>
    categoryLabelFor(enabledCategoryMappings, typeClass);

  return (
    <MarketingPageShell background="aurora">
      <VpsHero {...catalog} categoryLabelFor={labelFor} />
      <CapabilityGrid />
      <VpsCatalogSection
        enabled={catalog.enabled}
        plans={catalog.plans}
        categoryLabelFor={labelFor}
      />
    </MarketingPageShell>
  );
}
