"use client";

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  AppWindow,
  ArrowRight,
  Check,
  DatabaseBackup,
  Globe,
  Mail,
  Network,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { HeroMouseGrid } from "@/components/home/HeroMouseGrid";
import { HomeHeroMarquee } from "@/components/home/HomeHeroMarquee";
import type { HomeHeroChip } from "@/components/home/HomeHeroGlobe";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { HOME_EASE, heroFadeUp } from "@/components/home/motion";

interface HomeHeroHostingProps {
  headline?: ReactNode;
  subcopy?: string;
  ctaLabel?: string;
  secondaryCta?: { label: string; href: string } | null;
  chips?: HomeHeroChip[];
  marquee?: string[];
  priceFrom?: string | null;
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

const INCLUDED = [
  { icon: Globe, title: "Websites & domains", copy: "Host multiple sites on one plan." },
  { icon: Mail, title: "Email", copy: "Mailboxes, webmail, and forwarding." },
  { icon: Network, title: "DNS management", copy: "Edit zones and records from the console." },
  { icon: ShieldCheck, title: "Free SSL certificates", copy: "HTTPS issued and renewed for you." },
  { icon: DatabaseBackup, title: "Automated backups", copy: "Restore a site when you need to." },
  { icon: AppWindow, title: "One-click apps", copy: "WordPress and OpenClaw in a few clicks." },
];

function IncludedPanel({ priceFrom }: { priceFrom: string | null }) {
  return (
    <div className="rounded-lg border border-border bg-card/90 shadow-sm backdrop-blur-sm border-l-2 border-l-primary/40">
      <div className="border-b border-border px-6 py-5">
        <p className="storefront-kicker text-muted-foreground">
          {priceFrom ? "Starting at" : "Monthly plans"}
        </p>
        {priceFrom ? (
          <p className="mt-2 flex items-baseline gap-1">
            <span className="text-4xl font-medium tracking-tight tabular-nums">{priceFrom}</span>
            <span className="text-sm text-muted-foreground">/mo</span>
          </p>
        ) : null}
        <p className="mt-1 text-sm text-muted-foreground">Billed monthly from your prepaid wallet</p>
      </div>

      <ul className="grid gap-4 px-6 py-5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {INCLUDED.map(({ icon: Icon, title, copy }) => (
          <li key={title} className="flex gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium leading-tight">{title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{copy}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="border-t border-border px-6 py-4">
        <Link
          to="/web-hosting"
          className="group inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary"
        >
          Compare all plans
          <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" />
        </Link>
      </div>
    </div>
  );
}

/**
 * HomeHeroHosting
 *
 * Split hero for the hosting-led homepage: brand copy and CTAs on the left,
 * a live "what's included" panel (catalog starting price + features) on the
 * right. Stacks below `lg`. Marquee strip stays at the section's bottom edge.
 */
export function HomeHeroHosting({
  headline,
  subcopy,
  ctaLabel = "Launch hosting",
  secondaryCta = null,
  chips,
  marquee,
  priceFrom = null,
  className,
}: HomeHeroHostingProps) {
  const reduced = usePrefersReducedMotion();

  const title = headline ?? (
    <>
      Web hosting
      <br />
      that just <span className="font-light italic">works</span>.
    </>
  );

  const body =
    subcopy ??
    `Websites, email, and DNS on managed infrastructure from ${BRAND_NAME}. Free SSL, backups, and one-click apps, billed monthly from a prepaid wallet.`;

  const trustItems =
    chips && chips.length > 0
      ? chips
      : [{ label: "No contracts" }, { label: "Prepaid wallet" }, { label: "Cancel anytime" }];

  return (
    <section
      className={cn(
        "home-globe-section relative flex min-h-[100cqh] w-full flex-col overflow-hidden bg-background pt-[var(--topbar-height,5rem)] text-foreground",
        className,
      )}
    >
      <div aria-hidden className="home-hero-bloom pointer-events-none absolute inset-0" />
      <HeroMouseGrid />
      <div aria-hidden className="home-hero-read-left pointer-events-none absolute inset-0" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent"
      />

      <div className="relative z-10 flex flex-1 flex-col justify-center px-6 pb-12 pt-14 sm:px-10">
        <motion.div
          initial={!reduced ? "hidden" : false}
          animate="show"
          variants={{
            hidden: {},
            show: { transition: { staggerChildren: 0.08, delayChildren: 0.06 } },
          }}
          className="mx-auto grid w-full max-w-7xl items-center gap-12 lg:grid-cols-[1.1fr_0.9fr]"
        >
          <div className="flex max-w-2xl flex-col">
            <motion.p variants={fadeUp} className="storefront-kicker mb-5 text-primary">
              {BRAND_NAME} · Managed web hosting
            </motion.p>
            <motion.h1
              variants={fadeUp}
              className="text-[clamp(2.75rem,6vw,5.5rem)] leading-[0.92] font-medium tracking-[-0.045em] text-balance"
            >
              {title}
            </motion.h1>
            <motion.p
              variants={fadeUp}
              className="mt-6 max-w-[36rem] text-base text-pretty text-muted-foreground sm:text-lg"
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
            <motion.ul
              variants={fadeUp}
              className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground"
            >
              {trustItems.map((item) => (
                <li key={item.label} className="inline-flex items-center gap-2">
                  <Check className="size-4 shrink-0 text-primary" aria-hidden />
                  {item.label}
                </li>
              ))}
            </motion.ul>
          </div>

          <motion.div variants={fadeUp} className="w-full">
            <IncludedPanel priceFrom={priceFrom} />
          </motion.div>
        </motion.div>
      </div>

      <HomeHeroMarquee marquee={marquee} reduced={reduced} />
    </section>
  );
}

export default HomeHeroHosting;
