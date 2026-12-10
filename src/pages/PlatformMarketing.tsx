import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion, type Variants } from "framer-motion";
import {
  ArrowRight,
  Boxes,
  Check,
  Container,
  Github,
  Globe,
  HardDrive,
  ShieldCheck,
  Store,
  Wallet,
} from "lucide-react";

import MarketingPageShell from "@/components/MarketingPageShell";
import { MarketingHero } from "@/components/marketing/MarketingHero";
import { PlatformPlanTable } from "@/components/marketing/PlatformPlanTable";
import { PlatformPlanCard } from "@/components/marketing/PlatformPlanCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { IconStack } from "@/components/shared/icon-stack";
import { apiClient } from "@/lib/api";
import { APP_PLATFORM_NAME, BRAND_NAME } from "@/lib/brand";
import {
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

const capabilities = [
  {
    icon: Container,
    title: "Dedicated Docker host",
    description:
      "A private app server for your organization — not shared PaaS, not hourly VPS. Docker and Caddy come up on first boot.",
  },
  {
    icon: Github,
    title: "GitHub App deploys",
    description:
      "Connect the GitHub App once. Push a Dockerfile or compose file and deploy without storing a customer personal access token.",
  },
  {
    icon: Globe,
    title: "Caddy TLS on :443",
    description:
      "Automatic HTTPS for your apps. Point a hostname, verify DNS, and Caddy terminates TLS on the dedicated host.",
  },
  {
    icon: Wallet,
    title: "Separate platform wallet",
    description:
      "Monthly prepaid from its own balance. Keep App Platform spend off the hourly VPS wallet — fund with crypto or transfer from the main wallet.",
  },
  {
    icon: ShieldCheck,
    title: "Cancel at period end",
    description:
      "Cancel anytime. The host stays until the paid month ends.",
  },
  {
    icon: Store,
    title: "App store templates",
    description:
      "After the host is ready, install compose templates — WordPress, n8n, Ghost, and more — from the in-console store.",
  },
  {
    icon: HardDrive,
    title: "Volumes and firewalls",
    description:
      "Attach block storage and Cloud Firewalls from the same console used for VPS. Egress still meters on the VPS wallet.",
  },
  {
    icon: Boxes,
    title: "One operator surface",
    description:
      `Logs, domains, deploys, SSH, and settings live next to VPS and hosting in the ${BRAND_NAME} console — no extra panel to buy.`,
  },
];

const billingBullets = [
  "Monthly prepaid from a dedicated platform wallet",
  "Cancel at period end — the host stays until the paid month ends",
  "Optional backups billed as a monthly add-on",
];

const normalizePrice = (amount: number | string | null | undefined): number => {
  const value = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(value) || value === undefined || value < 0) return 0;
  return value;
};

const getFeaturedPlatformPlan = (plans: PublicPlatformPlan[]): PublicPlatformPlan | null => {
  if (plans.length === 0) return null;
  const sorted = plans
    .map((plan) => ({ plan, price: normalizePrice(plan.price_monthly) }))
    .filter(({ price }) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a.price - b.price);
  return sorted[0]?.plan ?? plans[0] ?? null;
};

interface PlatformCatalogState {
  enabled: boolean;
  plans: PublicPlatformPlan[];
  isLoading: boolean;
}

const usePlatformCatalog = (): PlatformCatalogState => {
  const [enabled, setEnabled] = useState(false);
  const [plans, setPlans] = useState<PublicPlatformPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const loadPlans = async () => {
      try {
        const response = await apiClient.get<{
          enabled?: boolean;
          plans?: PublicPlatformPlan[];
        }>("/pricing/platform");

        if (!mounted) return;
        setEnabled(response.enabled === true);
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

const PlatformHero = ({ enabled, plans, isLoading }: PlatformCatalogState) => {
  const featuredPlan = getFeaturedPlatformPlan(plans);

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
                <Boxes className="mr-2 h-3.5 w-3.5" />
                {APP_PLATFORM_NAME}
              </Badge>
            }
            title="Dedicated Docker hosts. Monthly prepaid."
            subtitle="GitHub deploys, Caddy TLS, and a private Docker host for your org. Cancel at period end — billed from a separate platform wallet, not hourly VPS metering."
            actions={
              <>
                <Button size="lg" className="h-12 px-7 home-btn-glow group" asChild>
                  <Link to="/register">
                    Create Account
                    <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" className="h-12 px-7" asChild>
                  <Link to="/pricing">View Platform Pricing</Link>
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
            <PlatformPlanCard
              plan={featuredPlan}
              compact
              eyebrow="Featured platform plan"
              ctaLabel="View Platform Pricing"
              ctaTo="/pricing"
            />
          ) : (
            <Card className="home-glass-panel home-animated-border border-primary/25">
              <CardContent className="space-y-3 p-6">
                <p className="text-xs uppercase tracking-[0.3em] text-primary">
                  Featured platform plan
                </p>
                <h3 className="text-lg font-semibold">
                  {isLoading
                    ? `Loading ${APP_PLATFORM_NAME} catalog`
                    : enabled
                      ? "No active plans yet"
                      : `${APP_PLATFORM_NAME} catalog not configured`}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {isLoading
                    ? "Fetching the latest monthly prepaid plans from the API."
                    : enabled
                      ? `${APP_PLATFORM_NAME} is enabled, but no active plans are available yet.`
                      : `Enable ${APP_PLATFORM_NAME} to surface live plans here.`}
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

const BillingStrip = () => (
  <section className="pb-8 sm:pb-12">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 22 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <Card className="home-glass-panel border-primary/25">
          <CardContent className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
            <div className="space-y-4">
              <Badge
                variant="outline"
                className="rounded-none border-primary/30 px-3 py-1 text-primary"
              >
                Billing
              </Badge>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Monthly prepaid. Cancel at period end.
              </h2>
              <p className="max-w-xl text-muted-foreground">
                {APP_PLATFORM_NAME} is not hourly VPS metering. You fund a
                dedicated platform wallet, pay the plan for the month, and keep
                the host until the period ends if you cancel.
              </p>
              <ul className="space-y-2">
                {billingBullets.map((bullet) => (
                  <li key={bullet} className="flex gap-2 text-sm text-muted-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col items-center justify-center gap-4 rounded-sm border border-border/60 bg-card p-6 sm:p-8">
              <Wallet className="h-10 w-10 text-primary" />
              <p className="text-center text-sm text-muted-foreground">
                Separate wallet
              </p>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  </section>
);

const PlatformCatalogSection = ({
  enabled,
  plans,
}: Pick<PlatformCatalogState, "enabled" | "plans">) => (
  <section className="border-y border-border/40 bg-muted/20 py-24 sm:py-28">
    <div className="mx-auto max-w-7xl space-y-10 px-4 sm:px-6 lg:px-8">
      <div className="text-center">
        <Badge
          variant="outline"
          className="mb-4 rounded-none border-primary/30 px-4 py-1.5 text-primary"
        >
          Monthly plans
        </Badge>
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Pick a host size. Deploy from GitHub.
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">
          Plans are dedicated Docker hosts billed monthly in advance. Backups are
          an optional add-on. Cancel stops at the period end.
        </p>
      </div>

      {!enabled ? (
        <Card className="border-primary/25 border-l-2 border-l-primary/40">
          <CardContent className="flex flex-col items-center py-12 text-center">
            <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
              <Boxes className="size-5 text-primary" />
            </IconStack>
            <h3 className="mb-2 text-lg font-medium">{APP_PLATFORM_NAME} is not enabled</h3>
            <p className="mx-auto max-w-xl text-muted-foreground">
              App Platform can be enabled by turning on the product and publishing active plans.
            </p>
          </CardContent>
        </Card>
      ) : plans.length === 0 ? (
        <Card className="border-primary/25 border-l-2 border-l-primary/40">
          <CardContent className="flex flex-col items-center py-12 text-center">
            <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
              <Container className="size-5 text-primary" />
            </IconStack>
            <h3 className="mb-2 text-lg font-medium">No active platform plans yet</h3>
            <p className="mx-auto max-w-xl text-muted-foreground">
              {APP_PLATFORM_NAME} is enabled, but no active plans are configured for checkout.
            </p>
          </CardContent>
        </Card>
      ) : (
        <PlatformPlanTable plans={plans} />
      )}
    </div>
  </section>
);

export default function PlatformMarketing() {
  const catalog = usePlatformCatalog();

  return (
    <MarketingPageShell background="aurora">
      <PlatformHero {...catalog} />
      <CapabilityGrid />
      <BillingStrip />
      <PlatformCatalogSection enabled={catalog.enabled} plans={catalog.plans} />
    </MarketingPageShell>
  );
}
