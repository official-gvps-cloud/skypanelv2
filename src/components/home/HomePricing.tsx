"use client";

import { Link } from "react-router-dom";
import { ArrowRight, Check, type LucideIcon } from "lucide-react";
import { motion } from "framer-motion";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { BRAND_NAME } from "@/lib/brand";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
  revealItemSoft,
  revealPanel,
} from "@/components/home/motion";

type PricingTier = {
  showVps: boolean;
  showHosting: boolean;
  vpsPriceLabel: string;
  vpsFeatures: { icon: LucideIcon; label: string }[];
  hostingPriceLabel: string;
  hostingFeatures: { key: string; icon: LucideIcon; label: string }[];
};

/** Adapted from @7ovr/pricing-2 — live catalog prices, not hardcoded rates */
export function HomePricing({
  showVps,
  showHosting,
  vpsPriceLabel,
  vpsFeatures,
  hostingPriceLabel,
  hostingFeatures,
}: PricingTier) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);
  const soft = revealItemSoft(reduced);
  const panel = revealPanel(reduced);

  if (!showVps && !showHosting) return null;

  return (
    <motion.section
      id="pricing"
      className="flex w-full justify-center border-b border-border bg-background px-6 py-16 text-foreground md:py-24"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto w-full max-w-6xl">
        <motion.div
          variants={item}
          className="mb-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
        >
          <div>
            <Badge variant="outline" className="rounded-none">
              Pricing
            </Badge>
            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              Live catalog rates.
            </h2>
            <p className="mt-3 max-w-xl text-muted-foreground">
              Fund a prepaid wallet — {BRAND_NAME} meters what you actually run.
            </p>
          </div>
        </motion.div>

        <motion.div
          variants={panel}
          className="grid overflow-hidden border border-border border-l-2 border-l-primary shadow-lg shadow-primary/5 lg:grid-cols-2"
        >
          {showVps ? (
            <div className="relative flex flex-col overflow-hidden bg-primary p-6 text-primary-foreground sm:p-8">
              {!reduced && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 home-banner__sweep opacity-60"
                />
              )}
              <div className="relative">
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold">VPS Compute</h3>
                  <Badge
                    variant="secondary"
                    className="rounded-none bg-primary-foreground/15 text-primary-foreground"
                  >
                    Most popular
                  </Badge>
                </div>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-4xl font-semibold tracking-tight tabular-nums">
                    {vpsPriceLabel}
                  </span>
                  <span className="text-sm text-primary-foreground/75">
                    /hr from
                  </span>
                </div>
                <p className="mt-3 text-sm text-primary-foreground/80">
                  Root access, global regions, hourly wallet metering.
                </p>
                <Separator className="my-6 bg-primary-foreground/20" />
                <ul className="flex flex-1 flex-col gap-2.5">
                  {vpsFeatures.map((f) => (
                    <motion.li
                      key={f.label}
                      variants={soft}
                      className="flex items-center gap-2 text-sm"
                    >
                      <f.icon
                        className="size-4 shrink-0 opacity-80"
                        aria-hidden
                      />
                      {f.label}
                    </motion.li>
                  ))}
                </ul>
                <Button
                  asChild
                  variant="secondary"
                  size="lg"
                  className="mt-8 w-full rounded-none"
                >
                  <Link to="/pricing">
                    See all VPS plans
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>
              </div>
            </div>
          ) : null}

          {showHosting ? (
            <div className="flex flex-col bg-card p-6 sm:p-8">
              <h3 className="text-lg font-semibold">Web Hosting</h3>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-semibold tracking-tight tabular-nums text-foreground">
                  {hostingPriceLabel}
                </span>
                <span className="text-sm text-muted-foreground">/mo from</span>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">
                Enhance-backed sites, apps, mail, and DNS in one panel.
              </p>
              <Separator className="my-6" />
              <ul className="flex flex-1 flex-col gap-2.5">
                {hostingFeatures.map((f) => (
                  <motion.li
                    key={f.key}
                    variants={soft}
                    className="flex items-center gap-2 text-sm text-foreground"
                  >
                    <Check
                      className="size-4 shrink-0 text-primary"
                      aria-hidden
                    />
                    {f.label}
                  </motion.li>
                ))}
              </ul>
              <Button
                asChild
                variant="outline"
                size="lg"
                className="mt-8 w-full rounded-none"
              >
                <Link to="/pricing">See all hosting plans</Link>
              </Button>
            </div>
          ) : null}
        </motion.div>

        <motion.p
          variants={item}
          className="mt-4 text-center text-sm text-muted-foreground"
        >
          No credit card required to explore. Upgrade or cancel anytime.
        </motion.p>
      </div>
    </motion.section>
  );
}

export default HomePricing;
