"use client";

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { cn } from "@/lib/utils";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
  revealPanel,
} from "@/components/home/motion";

export function HomeStage({
  kicker,
  title,
  sentence,
  ctaLabel,
  ctaHref,
  children,
  flip = false,
  className,
}: {
  kicker: string;
  title: string;
  sentence: string;
  ctaLabel: string;
  ctaHref: string;
  children: ReactNode;
  flip?: boolean;
  className?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);
  const panel = revealPanel(reduced);

  return (
    <motion.section
      className={cn(
        "w-full border-b border-border bg-background px-6 py-20 text-foreground md:py-28",
        className,
      )}
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div
        className={cn(
          "mx-auto grid w-full max-w-7xl items-center gap-12 lg:grid-cols-2 lg:gap-16",
          flip && "lg:[&>*:first-child]:order-2",
        )}
      >
        <motion.div variants={item} className="max-w-xl">
          <p className="storefront-kicker text-primary">
            {kicker}
          </p>
          <h2 className="mt-4 text-4xl leading-[1.05] font-medium tracking-tight text-balance sm:text-5xl">
            {title}
          </h2>
          <p className="mt-5 max-w-[34rem] text-base text-pretty text-muted-foreground sm:text-lg">
            {sentence}
          </p>
          <Button asChild size="lg" className="mt-8 h-11 rounded-[0.5rem]">
            <Link to={ctaHref} className="inline-flex items-center gap-2">
              {ctaLabel}
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </motion.div>
        <motion.div variants={panel} className="min-w-0">
          {children}
        </motion.div>
      </div>
    </motion.section>
  );
}

export default HomeStage;
