/**
 * Pricing Page
 *
 * Public-facing pricing page that displays available VPS plans with transparent pricing
 * information. Includes plan specifications, hourly/monthly rates, and feature comparisons.
 * Plans are grouped by category tabs derived from type_class.
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion, type Variants } from 'framer-motion';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Check,
  AlertCircle,
  ArrowRight,
  Sparkles,
  Globe,
  Server,
  LayoutGrid,
  Boxes,
} from 'lucide-react';
import type { VPSPlan } from '@/types/vps';
import { useEnabledCategoryMappings } from '@/hooks/useCategoryMappings';
import { APP_PLATFORM_NAME, BRAND_NAME } from '@/lib/brand';
import MarketingPageShell from '@/components/MarketingPageShell';
import { MarketingHero } from '@/components/marketing/MarketingHero';
import { Skeleton } from '@/components/ui/skeleton';
import { IconStack } from '@/components/shared/icon-stack';
import { apiClient } from '@/lib/api';
import type { HostingPlan } from '@/hooks/useHosting';
import { HostingPlanTable } from '@/components/marketing/HostingPlanTable';
import { PlatformPlanTable } from '@/components/marketing/PlatformPlanTable';
import { VpsPlanTable } from '@/components/marketing/VpsPlanTable';
import type { PublicPlatformPlan } from '@/lib/publicPlatformPlan';

type PricingProduct = 'vps' | 'hosting' | 'platform';

function pricingHeroSubtitle(
  vpsEnabled: boolean,
  hostingEnabled: boolean,
  platformEnabled: boolean,
): string {
  const surfaces = [
    vpsEnabled ? 'VPS' : null,
    hostingEnabled ? 'hosting' : null,
    platformEnabled ? APP_PLATFORM_NAME : null,
  ].filter(Boolean);

  if (surfaces.length >= 2) {
    return `Choose from ${surfaces.join(', ').replace(/, ([^,]*)$/, ' and $1')} plans. Pay only for what you use with transparent billing.`;
  }
  if (vpsEnabled) {
    return 'Choose from our VPS instances. Pay only for what you use with transparent hourly and monthly billing.';
  }
  if (hostingEnabled) {
    return 'Choose from managed hosting plans with transparent monthly billing.';
  }
  if (platformEnabled) {
    return `${APP_PLATFORM_NAME} is monthly prepaid from a dedicated wallet. Cancel at period end.`;
  }
  return 'Review available product catalogs and transparent billing options.';
}

function pricingCatalogBlurb(
  vpsEnabled: boolean,
  hostingEnabled: boolean,
  platformEnabled: boolean,
): string {
  const parts: string[] = [];
  if (vpsEnabled) parts.push('VPS compute');
  if (hostingEnabled) parts.push('Enhance hosting');
  if (platformEnabled) parts.push(APP_PLATFORM_NAME);
  if (parts.length >= 2) {
    return `Switch between ${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`;
  }
  if (vpsEnabled) {
    return 'Choose from our VPS instances with transparent hourly and monthly billing.';
  }
  if (hostingEnabled) {
    return 'Enhance hosting packages available on this platform.';
  }
  if (platformEnabled) {
    return `${APP_PLATFORM_NAME} monthly prepaid plans available on this platform.`;
  }
  return 'Product pricing will appear here when offerings are enabled for this deployment.';
}

/* ─── Animation Variants ─────────────────────────────────────────── */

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


const DEFAULT_CATEGORY_META: Record<string, { label: string; order: number }> = {
  nanode:      { label: 'Nanode',         order: 0 },
  standard:    { label: 'Standard',       order: 1 },
  dedicated:   { label: 'Dedicated CPU',  order: 2 },
  premium:     { label: 'Premium',        order: 3 },
  highmem:     { label: 'High Memory',    order: 4 },
  gpu:         { label: 'GPU',            order: 5 },
  accelerated: { label: 'Accelerated',    order: 6 },
};




const HostingPricingSection = ({ plans }: { plans: HostingPlan[] }) => {
  const content = plans.length === 0 ? (
    <EmptyHostingPlans />
  ) : (
    <div className="space-y-8">
      <HostingPlanTable plans={plans} />
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-10"
    >
      <HostingPricingHeader />
      {content}
      <EnhanceHostingInfo />
    </motion.div>
  );
};

const HostingPricingHeader = () => (
  <div className="text-center">
    <Badge
      variant="outline"
      className="mb-4 rounded-[0.5rem] border-primary/30 px-4 py-1.5 text-primary"
    >
      Enhance Web Hosting
    </Badge>
    <h2 className="mb-4 text-3xl font-semibold">Managed Hosting Plans</h2>
    <p className="mx-auto max-w-2xl text-lg text-muted-foreground">
      Hosting prices and features are loaded from the configured hosting catalog, so this page reflects the plans available in the panel.
    </p>
    <p className="mx-auto mt-2 max-w-2xl text-sm text-muted-foreground">
      Plans marked with a trial badge can be started free for the trial period — pay to continue or cancel anytime.
    </p>
  </div>
);

const EnhanceHostingInfo = () => (
  <Card className="rounded-[0.5rem] home-glass-panel">
    <CardContent className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
      <div>
        <Badge
          variant="outline"
          className="mb-4 rounded-[0.5rem] border-primary/30 px-3 py-1 text-primary"
        >
          Control panel layer
        </Badge>
        <h3 className="text-2xl font-semibold">GVPS.Cloud hosting with Enhance panel controls</h3>
        <p className="mt-3 text-muted-foreground">
          Hosting runs on GVPS.Cloud-operated servers. Enhance is the control panel
          software we use, similar in purpose to Plesk or cPanel, for managing
          websites, databases, mailboxes, FTP users, backups, and resource limits
          after checkout. Every hosting plan includes cPFence security free.
        </p>
      </div>
      <div className="rounded-[0.5rem] border border-border/60 bg-card p-5">
        <p className="text-sm font-medium text-foreground">How hosting works</p>
        <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
          <li className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>You create an account and fund your GVPS.Cloud wallet</span>
          </li>
          <li className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>You buy a GVPS.Cloud hosting plan from the catalog</span>
          </li>
          <li className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>We provision it on GVPS.Cloud servers with panel access</span>
          </li>
          <li className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>cPFence security is included free on every plan</span>
          </li>
        </ul>
      </div>
    </CardContent>
  </Card>
);

const EmptyHostingPlans = () => (
  <Card className="border-primary/25 border-l-2 border-l-primary/40">
    <CardContent className="flex flex-col items-center py-12 text-center">
      <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
        <Globe className="size-5 text-primary" />
      </IconStack>
      <h3 className="mb-2 text-lg font-medium">No Hosting Plans Available</h3>
      <p className="mb-4 text-muted-foreground">
        Enhance hosting is enabled, but no active hosting plans are configured yet.
      </p>
      <Button asChild variant="outline">
        <Link to="/contact">Contact Support</Link>
      </Button>
    </CardContent>
  </Card>
);

const PlatformPricingHeader = () => (
  <div className="text-center">
    <Badge
      variant="outline"
      className="mb-4 rounded-[0.5rem] border-primary/30 px-4 py-1.5 text-primary"
    >
      {APP_PLATFORM_NAME}
    </Badge>
    <h2 className="mb-4 text-3xl font-semibold">Dedicated Docker hosts</h2>
    <p className="mx-auto max-w-2xl text-lg text-muted-foreground">
      Monthly prepaid from a separate platform wallet. Cancel at period end — no refund and no proration after the host exists.
    </p>
  </div>
);

const PlatformBillingInfo = () => (
  <Card className="rounded-[0.5rem] home-glass-panel">
    <CardContent className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.2fr_0.8fr] lg:items-center">
      <div>
        <Badge
          variant="outline"
          className="mb-4 rounded-[0.5rem] border-primary/30 px-3 py-1 text-primary"
        >
          How billing works
        </Badge>
        <h3 className="text-2xl font-semibold">{APP_PLATFORM_NAME} is monthly prepaid</h3>
        <p className="mt-3 text-muted-foreground">
          Each plan is a dedicated Docker host with GitHub deploys and Caddy TLS.
          You fund the platform wallet, pay the month up front, and keep the host
          until the period ends if you cancel.
        </p>
      </div>
      <div className="rounded-[0.5rem] border border-border/60 bg-card p-5">
        <p className="text-sm font-medium text-foreground">Included with every plan</p>
        <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
          {[
            'Private Docker host — not shared PaaS',
            'GitHub App deploys, no customer PAT',
            'Caddy automatic TLS on :443',
            'Cancel at period end · no refund',
          ].map((item) => (
            <li key={item} className="flex gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </CardContent>
  </Card>
);

const EmptyPlatformPlans = () => (
  <Card className="border-primary/25 border-l-2 border-l-primary/40">
    <CardContent className="flex flex-col items-center py-12 text-center">
      <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
        <Globe className="size-5 text-primary" />
      </IconStack>
      <h3 className="mb-2 text-lg font-medium">No App Platform Plans Available</h3>
      <p className="mb-4 text-muted-foreground">
        {APP_PLATFORM_NAME} is enabled, but no active plans are configured yet.
      </p>
      <Button asChild variant="outline">
        <Link to="/contact">Contact Support</Link>
      </Button>
    </CardContent>
  </Card>
);

const PlatformPricingSection = ({ plans }: { plans: PublicPlatformPlan[] }) => {
  const content = plans.length === 0 ? (
    <EmptyPlatformPlans />
  ) : (
    <div className="space-y-8">
      <PlatformPlanTable plans={plans} />
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-10"
    >
      <PlatformPricingHeader />
      {content}
      <PlatformBillingInfo />
    </motion.div>
  );
};

const PricingPage: React.FC = () => {
  const [vpsPlans, setVpsPlans] = useState<VPSPlan[]>([]);
  const [vpsProductEnabled, setVpsProductEnabled] = useState(false);
  const [hostingEnabled, setHostingEnabled] = useState(false);
  const [hostingPlans, setHostingPlans] = useState<HostingPlan[]>([]);
  const [platformEnabled, setPlatformEnabled] = useState(false);
  const [platformPlans, setPlatformPlans] = useState<PublicPlatformPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [activeProduct, setActiveProduct] = useState<PricingProduct>('vps');
  const { data: enabledCategoryMappings = [] } = useEnabledCategoryMappings();

  useEffect(() => {
    const enabled = {
      vps: vpsProductEnabled,
      hosting: hostingEnabled,
      platform: platformEnabled,
    };
    if (!enabled[activeProduct]) {
      setActiveProduct(
        vpsProductEnabled ? 'vps' : hostingEnabled ? 'hosting' : platformEnabled ? 'platform' : 'vps',
      );
    }
  }, [vpsProductEnabled, hostingEnabled, platformEnabled, activeProduct]);

  useEffect(() => {
    loadPricingData();
  }, []);

  const loadPricingData = async () => {
    setLoading(true);
    setError(null);

    try {
      const [vpsResult, hostingResult, platformResult] = await Promise.allSettled([
        apiClient.get<{ plans?: VPSPlan[]; error?: string }>('/pricing/vps'),
        apiClient.get<{ enabled?: boolean; plans?: HostingPlan[]; error?: string }>('/pricing/hosting'),
        apiClient.get<{ enabled?: boolean; plans?: PublicPlatformPlan[]; error?: string }>('/pricing/platform'),
      ]);

      if (vpsResult.status === 'fulfilled') {
        const vpsPayload = vpsResult.value as { enabled?: boolean; plans?: VPSPlan[] };
        const vpsOn = vpsPayload.enabled !== false;
        setVpsProductEnabled(vpsOn);
        setVpsPlans(vpsPayload.plans || []);
      } else {
        console.error('Failed to load VPS pricing data:', vpsResult.reason);
        setError(vpsResult.reason instanceof Error ? vpsResult.reason.message : 'Failed to load pricing information');
        setVpsPlans([]);
        setVpsProductEnabled(false);
      }

      if (hostingResult.status === 'fulfilled') {
        setHostingEnabled(hostingResult.value.enabled === true);
        setHostingPlans(hostingResult.value.plans || []);
      } else {
        console.warn('Failed to load hosting pricing data:', hostingResult.reason);
        setHostingEnabled(false);
        setHostingPlans([]);
      }

      if (platformResult.status === 'fulfilled') {
        setPlatformEnabled(platformResult.value.enabled === true);
        setPlatformPlans(platformResult.value.plans || []);
      } else {
        console.warn('Failed to load App Platform pricing data:', platformResult.reason);
        setPlatformEnabled(false);
        setPlatformPlans([]);
      }
    } catch (err) {
      console.error('Failed to load pricing data:', err);
      setError(err instanceof Error ? err.message : 'Failed to load pricing information');
      setVpsPlans([]);
      setVpsProductEnabled(false);
      setHostingEnabled(false);
      setHostingPlans([]);
      setPlatformEnabled(false);
      setPlatformPlans([]);
    } finally {
      setLoading(false);
    }
  };

  const getCategoryLabel = (category: string): string => {
    const mapping = enabledCategoryMappings.find(
      (item) => item.original_category === category,
    );

    if (mapping?.custom_name) {
      return mapping.custom_name;
    }

    return (
      DEFAULT_CATEGORY_META[category]?.label ??
      category.charAt(0).toUpperCase() + category.slice(1)
    );
  };

  // Derive active categories from available plans (only show tabs for categories that have plans)
  const categories = useMemo(() => {
    const seen = new Set<string>();
    for (const plan of vpsPlans) {
      seen.add(plan.type_class || 'standard');
    }

    return Array.from(seen)
      .sort((a, b) => {
        const mappingA = enabledCategoryMappings.find((item) => item.original_category === a);
        const mappingB = enabledCategoryMappings.find((item) => item.original_category === b);

        const orderA = mappingA?.display_order ?? DEFAULT_CATEGORY_META[a]?.order ?? 99;
        const orderB = mappingB?.display_order ?? DEFAULT_CATEGORY_META[b]?.order ?? 99;

        return orderA - orderB;
      });
  }, [enabledCategoryMappings, vpsPlans]);

  // Filter plans by active category
  const filteredPlans = useMemo(() => {
    if (activeCategory === 'all') return vpsPlans;
    return vpsPlans.filter((p) => (p.type_class || 'standard') === activeCategory);
  }, [vpsPlans, activeCategory]);





  if (loading) {
    return (
      <MarketingPageShell background="aurora">
        {/* ── HERO (structural twin of the real hero — same padding, container, decorative layers) ── */}
        <section className="relative overflow-hidden border-b border-border/40 pt-[var(--topbar-height,5rem)]">
          <div className="home-orb home-orb--1" aria-hidden="true" />
          <div className="home-orb home-orb--2" aria-hidden="true" />
          <div className="home-orb home-orb--3" aria-hidden="true" />
          <div className="home-grid-mask absolute inset-0" aria-hidden="true" />

          <div className="relative z-[2] mx-auto max-w-7xl px-4 pb-16 pt-24 sm:px-6 lg:px-8 lg:pb-20 lg:pt-28">
            <div className="space-y-6">
              <Skeleton className="h-7 w-44 rounded-[0.5rem]" />
              <Skeleton className="h-12 w-full max-w-3xl" />
              <Skeleton className="h-12 w-full max-w-3xl" />
              <div className="flex flex-wrap gap-3">
                <Skeleton className="h-12 w-36" />
                <Skeleton className="h-12 w-36" />
              </div>
            </div>
          </div>
        </section>

        {/* ── PRICING CONTENT (same padding + container as the real section) ── */}
        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-16">
            {/* Product-catalog tab-switcher card */}
            <div className="mx-auto max-w-3xl rounded-[0.5rem] border border-primary/25 bg-card p-3 shadow-none">
              <div className="flex flex-col items-center gap-4 sm:flex-row sm:justify-center sm:gap-12">
                <div className="max-w-sm space-y-2">
                  <Skeleton className="h-3 w-28" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
                <div className="w-full sm:w-auto">
                  <div className="h-12 w-full min-w-44 rounded-[0.5rem] border border-border/60 bg-muted/50 p-1.5 grid grid-cols-2 gap-1.5">
                    <Skeleton className="h-full w-full" />
                    <Skeleton className="h-full w-full" />
                  </div>
                </div>
              </div>
            </div>

            {/* "VPS Instances" section header */}
            <div className="mb-12 text-center space-y-4">
              <Skeleton className="h-9 w-56 mx-auto" />
              <Skeleton className="h-5 w-full max-w-2xl mx-auto" />
              <Skeleton className="h-5 w-2/3 max-w-2xl mx-auto" />
            </div>

            {/* Plan grid — 3-wide to match the real lg:grid-cols-3 grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="rounded-[0.5rem] border border-primary/25 bg-card overflow-hidden">
                  <div className="p-6 space-y-4">
                    <Skeleton className="h-5 w-24" />
                    <Skeleton className="h-8 w-28" />
                    <div className="space-y-2 pt-2">
                      <Skeleton className="h-3 w-full" />
                      <Skeleton className="h-3 w-5/6" />
                      <Skeleton className="h-3 w-3/4" />
                      <Skeleton className="h-3 w-2/3" />
                    </div>
                  </div>
                  <div className="border-t border-border/60 p-6">
                    <Skeleton className="h-10 w-full" />
                  </div>
                </div>
              ))}
            </div>

            {/* "All Plans Include" + CTA cards — mirrors the real page's lower region */}
            <div className="mt-16 home-glass-panel rounded-[0.5rem]">
              <div className="p-6 space-y-6">
                <Skeleton className="h-6 w-40" />
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-4 w-48" />
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-20 overflow-hidden rounded-[0.5rem]">
              <div className="home-cta-shell border-border/40 border-primary/25">
                <div className="py-16 text-center space-y-6">
                  <Skeleton className="h-7 w-40 mx-auto rounded-[0.5rem]" />
                  <Skeleton className="h-9 w-64 mx-auto" />
                  <Skeleton className="h-5 w-full max-w-3xl mx-auto" />
                  <Skeleton className="h-5 w-2/3 max-w-3xl mx-auto" />
                  <div className="flex flex-wrap justify-center gap-4 pt-2">
                    <Skeleton className="h-12 w-40" />
                    <Skeleton className="h-12 w-40" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Footer info strip — matches the real border-t strip height */}
        <div className="border-t border-border/60 bg-muted/20">
          <div className="container mx-auto px-4 py-8 text-center space-y-2">
            <Skeleton className="h-3 w-full max-w-3xl mx-auto" />
            <Skeleton className="h-3 w-72 mx-auto" />
          </div>
        </div>
      </MarketingPageShell>
    );
  }

  return (
    <MarketingPageShell background="aurora">
        {/* ─── HERO ─────────────────────────────────────────────────────── */}
        <section className="relative overflow-hidden border-b border-border/40 pt-[var(--topbar-height,5rem)]">
          <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
            </div>
          <div className="home-orb home-orb--1" aria-hidden="true" />
          <div className="home-orb home-orb--2" aria-hidden="true" />
          <div className="home-orb home-orb--3" aria-hidden="true" />
          <div className="home-grid-mask absolute inset-0" aria-hidden="true" />

          <div className="relative z-[2] mx-auto max-w-7xl px-4 pb-16 pt-24 sm:px-6 lg:px-8 lg:pb-20 lg:pt-28">
            <motion.div
              initial={{ opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65 }}
              className="space-y-6"
            >
              <MarketingHero
                eyebrow={
                  <Badge
                    variant="outline"
                    className="home-shimmer-badge w-fit rounded-[0.5rem] border-primary/30 bg-primary/5 px-4 py-1.5 text-primary"
                  >
                    <Sparkles className="mr-2 h-3.5 w-3.5" />
                    Transparent pricing
                  </Badge>
                }
                title="Simple, predictable pricing"
                subtitle={pricingHeroSubtitle(
                  vpsProductEnabled,
                  hostingEnabled,
                  platformEnabled,
                )}
                actions={
                  <>
                    <Button size="lg" className="h-12 px-7 rounded-[0.5rem] home-btn-glow group" asChild>
                      <Link to="/register">
                        Get Started
                        <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                      </Link>
                    </Button>
                    <Button size="lg" variant="outline" className="h-12 px-7 rounded-[0.5rem]" asChild>
                      <Link to="/contact">Contact Sales</Link>
                    </Button>
                  </>
                }
              />
            </motion.div>
          </div>
        </section>

        {/* ─── PRICING CONTENT ──────────────────────────────────────────── */}
        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            {error && (
              <Alert className="mb-8" variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {!vpsProductEnabled && !hostingEnabled && !platformEnabled ? (
              <Card className="mx-auto max-w-2xl border-primary/25 border-l-2 border-l-primary/40">
                <CardContent className="py-12 text-center text-muted-foreground">
                  No public pricing catalogs are enabled on this deployment.
                </CardContent>
              </Card>
            ) : (
            <Tabs
              value={activeProduct}
              onValueChange={(value) => setActiveProduct(value as PricingProduct)}
              className="space-y-8"
            >
               <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-4 rounded-[0.625rem] border border-border border-l-2 border-l-primary/40 bg-card p-4 text-center shadow-[0_1px_2px_color-mix(in_oklab,var(--foreground)_5%,transparent)] sm:flex-row sm:justify-between sm:text-left">
                 <p className="max-w-xl text-sm text-muted-foreground">
                   {pricingCatalogBlurb(vpsProductEnabled, hostingEnabled, platformEnabled)}
                 </p>
                 <TabsList variant="raised" size="comfortable" className="w-fit justify-center gap-1 rounded-[0.5rem] border border-border p-1">
                   {vpsProductEnabled && (
                     <TabsTrigger value="vps" className="gap-2 px-4 py-1">
                       <Server className="size-4" />
                       VPS
                     </TabsTrigger>
                   )}
                   {hostingEnabled && (
                     <TabsTrigger value="hosting" className="gap-2 px-4 py-1">
                       <LayoutGrid className="size-4" />
                       Hosting
                     </TabsTrigger>
                   )}
                   {platformEnabled && (
                     <TabsTrigger value="platform" className="gap-2 px-4 py-1">
                       <Boxes className="size-4" />
                       App Platform
                     </TabsTrigger>
                   )}
                 </TabsList>
               </div>

              {vpsProductEnabled && (
              <TabsContent value="vps" className="mt-0">

            {/* VPS Instances header */}
            <motion.div
              initial={{ opacity: 0, y: 22 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="mb-12 text-center"
            >
              <Badge
                variant="outline"
                className="mb-4 rounded-[0.5rem] border-primary/30 px-4 py-1.5 text-primary"
              >
                Cloud VPS
              </Badge>
              <h2 className="text-3xl font-semibold mb-4">VPS Instances</h2>
              <p className="text-lg text-muted-foreground max-w-2xl mx-auto">
                High-performance virtual private servers powered by AMD EPYC CPUs with full root access and SSH console
              </p>
            </motion.div>

            {/* Category Tabs */}
            {categories.length > 1 && (
              <motion.div
                variants={revealContainer}
                initial="hidden"
                whileInView="show"
                viewport={{ once: true }}
                className="flex flex-wrap justify-center gap-2 mb-12"
              >
                {['all', ...categories].map((cat) => (
                  <motion.div key={cat} variants={revealItem}>
                    <button
                      onClick={() => setActiveCategory(cat)}
                      className={`px-5 py-2.5 rounded-[0.5rem] text-sm font-medium transition-colors ${
                        activeCategory === cat
                          ? 'bg-primary text-primary-foreground shadow-none'
                          : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {cat === 'all' ? 'All Plans' : getCategoryLabel(cat)}
                    </button>
                  </motion.div>
                ))}
              </motion.div>
            )}

            <VpsPlanTable plans={filteredPlans} categoryLabelFor={getCategoryLabel} />

            {/* All Plans Include */}
            <motion.div
              initial={{ opacity: 0, y: 22 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="mt-16"
            >
              <Card className="rounded-[0.5rem] home-gradient-border-top home-glass-panel">
                <CardContent className="pt-6">
                  <h3 className="font-semibold mb-6 text-lg">All Plans Include:</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {[
                      'Full root access',
                      'Web-based SSH console',
                      'Multiple Linux distributions',
                      'Instant deployment (45 seconds)',
                      'High-performance SSD storage',
                      'DDoS protection',
                      'IPv4 and IPv6 support',
                      '99.9% uptime SLA',
                      '40 Gbps inbound network per VPS',
                    ].map((feature) => (
                      <div key={feature} className="flex items-center gap-2">
                        <Check className="h-4 w-4 text-primary" />
                        <span className="text-sm">{feature}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </motion.div>

            {/* Call to Action */}
            <motion.div
              initial={{ opacity: 0, y: 22 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="relative mt-20 overflow-hidden rounded-[0.5rem]"
            >
              <div className="home-orb home-orb--1 pointer-events-none" aria-hidden="true" />
              <div className="home-orb home-orb--2 pointer-events-none" aria-hidden="true" />

              <Card className="rounded-[0.5rem] home-cta-shell border-border/40 border-primary/25 border-l-2 border-l-primary/40">
                <CardContent className="py-16">
                  <div className="text-center relative">
                    <Badge
                      variant="outline"
                      className="home-shimmer-badge w-fit rounded-[0.5rem] px-4 py-1.5 border-primary/30 bg-primary/5 text-primary mx-auto mb-6"
                    >
                      <Sparkles className="mr-2 h-3.5 w-3.5" />
                      Ready to Deploy?
                    </Badge>
                    <h2 className="text-3xl font-semibold mb-6">Ready to Get Started?</h2>
                    <p className="text-lg text-muted-foreground mb-8 max-w-3xl mx-auto leading-relaxed">
                      Create your {BRAND_NAME} account today and start deploying your infrastructure in minutes.
                      Add funds to your wallet and pay only for what you use.
                    </p>
                    <div className="flex flex-wrap justify-center gap-4">
                      <Button size="lg" asChild className="px-8 rounded-[0.5rem] home-btn-glow group">
                        <Link to="/register">
                          Create Account
                          <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
                        </Link>
                      </Button>
                      <Button size="lg" variant="outline" asChild className="px-8 rounded-[0.5rem]">
                        <Link to="/contact">Contact Sales</Link>
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
              </TabsContent>
              )}

              {hostingEnabled && (
                <TabsContent value="hosting" className="mt-0">
                  <HostingPricingSection plans={hostingPlans} />
                </TabsContent>
              )}

              {platformEnabled && (
                <TabsContent value="platform" className="mt-0">
                  <PlatformPricingSection plans={platformPlans} />
                </TabsContent>
              )}
            </Tabs>
            )}
          </div>
        </section>

        {/* Pricing Footer Info */}
        <div className="border-t border-border/60 bg-muted/20 mt-0">
          <div className="container mx-auto px-4 py-8">
            <div className="text-center text-sm text-muted-foreground">
              <p>
                {vpsProductEnabled && 'All prices are in USD. VPS instances are billed hourly.'}
                {vpsProductEnabled && (hostingEnabled || platformEnabled) && ' '}
                {hostingEnabled && 'Hosting plans are monthly subscriptions on GVPS.Cloud-operated servers; Enhance is the control panel used to manage websites, databases, mailboxes, and FTP users.'}
                {hostingEnabled && platformEnabled && ' '}
                {platformEnabled && `${APP_PLATFORM_NAME} is monthly prepaid from a dedicated wallet; cancel at period end with no refund.`}
                {!vpsProductEnabled && !hostingEnabled && !platformEnabled && 'Product pricing will appear here when offerings are enabled for this deployment.'}
              </p>
              <p className="mt-2">
                Questions about pricing? <Link to="/contact" className="text-primary hover:underline">Contact our team</Link>
              </p>
            </div>
          </div>
</div>
    </MarketingPageShell>
  );
};

export default PricingPage;
