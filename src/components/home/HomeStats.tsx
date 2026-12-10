"use client";

import { useRef } from "react";
import { motion, useInView } from "framer-motion";
import type { LucideIcon } from "lucide-react";

import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
} from "@/components/home/motion";
import { AnimatedStatValue } from "@/components/shared/animated-stat-value";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { HomePlatformCallout } from "@/components/home/HomePlatformCallout";

type Stat = {
  value: string;
  label: string;
  context: string;
  icon: LucideIcon;
};

type PlatformPricing = { name: string; from: string };

export function HomeStats({
  stats,
  platform,
}: {
  stats: Stat[];
  platform?: PlatformPricing | null;
}) {
  const reduced = usePrefersReducedMotion();
  const ref = useRef<HTMLElement | null>(null);
  const inView = useInView(ref, {
    once: true,
    amount: 0.35,
    margin: "0px 0px -10% 0px",
  });
  const container = revealContainer(reduced);
  const item = revealItem(reduced);

  return (
    <motion.section
      ref={ref}
      className="w-full border-b border-border bg-background px-6 py-20 text-foreground md:py-24"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto w-full max-w-7xl">
        <motion.p
          variants={item}
          className="storefront-kicker mb-10 text-primary"
        >
          Live catalog
        </motion.p>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4 md:gap-8">
          {stats.map(({ value, label, context, icon: StatIcon }) => (
            <motion.div key={label} variants={item} className="min-w-0">
              <Card className="w-full border-l-2 border-l-primary/40">
                <CardContent className="flex flex-col gap-5">
                  <div className="bg-primary rounded-md [&_svg]:text-primary-foreground flex size-11 shrink-0 items-center justify-center [&_svg]:size-5">
                    <StatIcon aria-hidden="true" />
                  </div>
                  <h3 className="text-muted-foreground text-sm font-medium">
                    {label}
                  </h3>
                  <div className="space-y-2.5">
                    <span className="block text-foreground text-2xl font-medium tracking-tight tabular-nums sm:text-3xl lg:text-4xl">
                      <AnimatedStatValue
                        value={value}
                        reduced={reduced}
                        active={inView}
                      />
                    </span>
                    <Separator />
                    <div className="text-muted-foreground text-xs">
                      {context}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
        {platform && (
          <motion.div variants={item} className="mt-6 md:mt-8">
            <HomePlatformCallout
              name={platform.name}
              from={platform.from}
            />
          </motion.div>
        )}
      </div>
    </motion.section>
  );
}

export default HomeStats;
