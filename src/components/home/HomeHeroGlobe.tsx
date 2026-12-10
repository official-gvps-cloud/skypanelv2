"use client";

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { RegionGlobeCanvas } from "@/components/regions/RegionGlobeCanvas";
import { HomeHeroMarquee } from "@/components/home/HomeHeroMarquee";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { HOME_EASE, heroFadeUp } from "@/components/home/motion";

export interface HomeHeroRegion {
  id: string;
  label: string;
  country: string;
  status?: string;
  site_type?: string;
  displayLabel?: string;
  displayCountry?: string;
  capabilities?: string[];
}

export type HomeHeroChip = {
  label: string;
  live?: boolean;
};

interface HomeHeroGlobeProps {
  regions: HomeHeroRegion[];
  headline?: ReactNode;
  subcopy?: string;
  ctaLabel?: string;
  secondaryCta?: { label: string; href: string } | null;
  showGlobe?: boolean;
  chips?: HomeHeroChip[];
  marquee?: string[];
  className?: string;
}

const fadeUp = {
  ...heroFadeUp,
  hidden: { opacity: 0, y: 16 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: HOME_EASE },
  },
};

export function HomeHeroGlobe({
  regions,
  headline,
  subcopy,
  ctaLabel = "Start Building",
  secondaryCta = null,
  showGlobe = false,
  chips,
  marquee,
  className,
}: HomeHeroGlobeProps) {
  const reduced = usePrefersReducedMotion();

  const title = headline ?? (
    <>
      Deploy once.
      <br />
      Meter what you <span className="font-light italic">run</span>.
    </>
  );

  const body =
    subcopy ??
    `${BRAND_NAME} meters compute from a prepaid wallet — root access, live catalog rates, every region we offer.`;

  const chipItems = chips ?? [];

  return (
    <section
      className={cn(
        "home-globe-section relative flex min-h-[100cqh] w-full flex-col overflow-hidden bg-background pt-[var(--topbar-height,5rem)] text-foreground",
        className,
      )}
    >
      <div aria-hidden className="home-hero-bloom pointer-events-none absolute inset-0" />

      {showGlobe ? (
        <div className="pointer-events-none absolute inset-0">
          <RegionGlobeCanvas regions={regions} reduced={reduced} />
        </div>
      ) : null}

      <div aria-hidden className="home-hero-read pointer-events-none absolute inset-0" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent"
      />

      <div className="relative z-10 flex flex-1 flex-col justify-end px-6 pb-8 pt-10 sm:px-10 sm:pb-10 lg:justify-center lg:pb-16">
        <motion.div
          initial={!reduced ? "hidden" : false}
          animate="show"
          variants={{
            hidden: {},
            show: { transition: { staggerChildren: 0.08, delayChildren: 0.06 } },
          }}
          className="mx-auto flex w-full max-w-7xl flex-col gap-8"
        >
          <div className="max-w-3xl">
            <motion.p
              variants={fadeUp}
              className="storefront-kicker mb-5 text-primary"
            >
              {BRAND_NAME}
            </motion.p>
            <motion.h1
              variants={fadeUp}
              className="text-[clamp(3.25rem,10vw,7.25rem)] leading-[0.9] font-medium tracking-[-0.045em] text-balance"
            >
              {title}
            </motion.h1>
            <motion.p
              variants={fadeUp}
              className="mt-6 max-w-[34rem] text-base text-pretty text-muted-foreground sm:text-lg"
            >
              {body}
            </motion.p>
            <motion.div variants={fadeUp} className="mt-8 flex flex-wrap items-center gap-3">
              <Button
                asChild
                size="lg"
                className="group h-12 gap-2 rounded-[0.5rem] px-7 text-base"
              >
                <Link to="/register">
                  {ctaLabel}
                  <ArrowRight className="size-4 shrink-0 transition-transform duration-300 group-hover:translate-x-0.5" />
                </Link>
              </Button>
              {secondaryCta ? (
                <Button asChild size="lg" variant="outline" className="h-12 rounded-[0.5rem]">
                  <Link to={secondaryCta.href}>{secondaryCta.label}</Link>
                </Button>
              ) : null}
            </motion.div>
          </div>

          {chipItems.length > 0 ? (
            <motion.ul variants={fadeUp} className="flex flex-wrap gap-2">
              {chipItems.map((chip) => (
                <li key={chip.label}>
                  <span className="inline-flex items-center gap-2 rounded-[0.5rem] border border-border bg-card/90 px-3 py-1.5 text-xs font-medium tracking-wide text-foreground uppercase backdrop-blur-sm">
                    {chip.live ? (
                      <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
                    ) : null}
                    {chip.label}
                  </span>
                </li>
              ))}
            </motion.ul>
          ) : null}
        </motion.div>
      </div>

      <HomeHeroMarquee marquee={marquee} reduced={reduced} />
    </section>
  );
}

export default HomeHeroGlobe;
