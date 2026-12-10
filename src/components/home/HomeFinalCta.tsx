"use client";

import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";

import { Button } from "@/components/ui/button";
import { BRAND_NAME } from "@/lib/brand";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
} from "@/components/home/motion";

export function HomeFinalCta({
  ctaLabel = "Create account",
}: {
  ctaLabel?: string;
}) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);

  return (
    <motion.section
      className="w-full bg-background p-3 sm:p-4 lg:p-6"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="w-full rounded-4xl bg-primary px-6 py-24 text-primary-foreground md:py-32">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-10 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <motion.p
              variants={item}
              className="storefront-kicker mb-4 text-primary-foreground/80"
            >
              Get started
            </motion.p>
            <motion.h2
              variants={item}
              className="text-[clamp(2.5rem,7vw,5.5rem)] leading-[0.92] font-medium tracking-[-0.04em] text-balance"
            >
              Start building
              <br />
              with {BRAND_NAME}.
            </motion.h2>
          </div>

          <motion.div variants={item} className="flex flex-col gap-3 sm:flex-row">
            <Button
              asChild
              size="lg"
              variant="secondary"
              className="h-12 rounded-[0.5rem] px-7"
            >
              <Link to="/register" className="inline-flex items-center gap-2">
                {ctaLabel}
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 rounded-[0.5rem] border-primary-foreground/30 bg-transparent text-primary-foreground hover:border-primary-foreground/30 hover:bg-primary-foreground/10 hover:text-primary-foreground dark:border-primary-foreground/30 dark:bg-transparent dark:hover:border-primary-foreground/30 dark:hover:bg-primary-foreground/10 dark:hover:text-primary-foreground"
            >
              <Link to="/pricing">Compare plans</Link>
            </Button>
          </motion.div>
        </div>
      </div>
    </motion.section>
  );
}

export default HomeFinalCta;
