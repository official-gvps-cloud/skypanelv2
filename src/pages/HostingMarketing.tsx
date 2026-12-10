import { useEffect, useState } from "react";
import { motion, type Variants } from "framer-motion";
import {
  Archive,
  Bell,
  Blocks,
  Check,
  Cloud,
  Globe,
  Mail,
  PanelsTopLeft,
  ShieldCheck,
} from "lucide-react";

import MarketingPageShell from "@/components/MarketingPageShell";
import { MarketingHero } from "@/components/marketing/MarketingHero";
import { HostingPlanCard } from "@/components/marketing/HostingPlanCard";
import { CPFenceSecuredBadge } from "@/components/marketing/CPFenceSecuredBadge";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { apiClient } from "@/lib/api";
import { BRAND_NAME } from "@/lib/brand";
import type { HostingPlan } from "@/hooks/useHosting";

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
    icon: PanelsTopLeft,
    title: "Website control panel",
    description:
      "Manage purchased websites from the dashboard and open the hosting panel when your account has an active subscription.",
  },
  {
    icon: Mail,
    title: "Email and domains",
    description:
      "Use the configured hosting integration for website, DNS, SSL, email, database, and application workflows.",
  },
  {
    icon: ShieldCheck,
    title: "cPFence security included",
    description:
      "Every Enhance hosting plan includes cPFence at no extra charge — WAF, malware, DDoS, and IP reputation on our hosting platform, free on all plans.",
  },
  {
    icon: Archive,
    title: "Backups and restore",
    description:
      "On-demand backups of files, databases, and email — browse, download, upload, and restore snapshots whenever you need to roll back.",
  },
  {
    icon: Cloud,
    title: "Cloudflare integration",
    description:
      "Connect your own Cloudflare API token to manage your domain's zone and nameservers from the hosting panel. Bring your own token — full control, your account.",
  },
  {
    icon: Bell,
    title: "Slack notifications",
    description:
      "Route your hosting account's notifications to a Slack incoming webhook from the hosting panel so your team sees alerts where they work.",
  },
  {
    icon: Blocks,
    title: "WordPress and apps",
    description:
      "One-click WordPress and Node.js apps, MySQL and PostgreSQL databases, cron jobs, SSH keys, and FTP users — everything to build and run your site.",
  },
];

const cpfenceBullets = [
  "Included free on every Enhance web hosting plan",
  "Server-side protection on our hosting platform",
  "Not a paid add-on — built into your plan",
  `No separate cPFence setup required in ${BRAND_NAME}`,
];

const normalizePrice = (amount: number | string | null | undefined): number => {
  const value = typeof amount === "string" ? Number.parseFloat(amount) : amount;

  if (!Number.isFinite(value) || value === undefined || value < 0) {
    return 0;
  }

  return value;
};

const getFeaturedHostingPlan = (plans: HostingPlan[]): HostingPlan | null => {
  if (plans.length === 0) return null;

  const sorted = plans
    .map((plan) => ({
      plan,
      price: normalizePrice(plan.price_monthly),
    }))
    .filter(({ price }) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a.price - b.price);

  return sorted[0]?.plan ?? plans[0] ?? null;
};

interface HostingCatalogState {
  enabled: boolean;
  plans: HostingPlan[];
  isLoading: boolean;
}

const useHostingCatalog = (): HostingCatalogState => {
  const [enabled, setEnabled] = useState(false);
  const [plans, setPlans] = useState<HostingPlan[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    const loadPlans = async () => {
      try {
        const response = await apiClient.get<{
          enabled?: boolean;
          plans?: HostingPlan[];
        }>("/pricing/hosting");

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

const HostingHero = ({ enabled, plans, isLoading }: HostingCatalogState) => {
  const featuredPlan = getFeaturedHostingPlan(plans);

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
              Enhance web hosting
            </Badge>
          }
          title={`Website hosting in the ${BRAND_NAME} console`}
          subtitle="Fast, reliable web hosting with everything you need — websites, domains, email, SSL certificates, databases, backups, Cloudflare integration, and expert support. Every plan includes cPFence security free."
        />
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, delay: 0.15 }}
      >
        {featuredPlan ? (
          <HostingPlanCard
            plan={featuredPlan}
            compact
            eyebrow="Featured hosting plan"
            ctaLabel="View Hosting Pricing"
            ctaTo="/pricing"
          />
        ) : (
          <Card className="home-glass-panel home-animated-border">
            <CardContent className="space-y-3 p-6">
              <p className="text-xs uppercase tracking-[0.3em] text-primary">
                Featured hosting plan
              </p>
              <h3 className="text-lg font-semibold">
                {isLoading
                  ? "Loading live hosting catalog"
                  : enabled
                    ? "No active plans yet"
                    : "Hosting catalog not configured"}
              </h3>
              <p className="text-sm text-muted-foreground">
                {isLoading
                  ? "Fetching the latest Enhance-backed plans from the API."
                  : enabled
                    ? "The Enhance integration is enabled, but no active plans are available yet."
                    : "Enable the Enhance integration to surface live hosting plans here."}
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
            <Card className="home-gradient-border-top home-feature-card h-full">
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

const CPFenceSecurityStrip = () => (
  <section className="pb-8 sm:pb-12">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 22 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <Card className="home-glass-panel">
          <CardContent className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
            <div className="space-y-4">
              <Badge
                variant="outline"
                className="rounded-none border-primary/30 px-3 py-1 text-primary"
              >
                Platform security
              </Badge>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                cPFence security on every hosting plan
              </h2>
              <p className="max-w-xl text-muted-foreground">
                All Enhance web hosting plans include cPFence at no extra charge —
                WAF, malware protection, DDoS mitigation, and IP reputation on our
                hosting platform — free with your plan, not a paid add-on.
              </p>
              <ul className="space-y-2">
                {cpfenceBullets.map((bullet) => (
                  <li key={bullet} className="flex gap-2 text-sm text-muted-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col items-center justify-center gap-4 rounded-sm border border-border/60 bg-card p-6 sm:p-8">
              <CPFenceSecuredBadge size="md" linkToCpfence />
              <p className="text-center text-sm text-muted-foreground">
                Included free · All Enhance plans
              </p>
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </div>
  </section>
);

export default function HostingMarketing() {
  const catalog = useHostingCatalog();

  return (
    <MarketingPageShell background="aurora">
      <HostingHero {...catalog} />
      <CapabilityGrid />
      <CPFenceSecurityStrip />
    </MarketingPageShell>
  );
}
