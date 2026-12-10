"use client";

import { type LucideIcon } from "lucide-react";
import { motion } from "framer-motion";

import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
  revealItemSoft,
} from "@/components/home/motion";

type Step = {
  icon: LucideIcon;
  title: string;
  copy: string;
};

export function HomeHowItWorks({ steps }: { steps: Step[] }) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);
  const soft = revealItemSoft(reduced);

  return (
    <motion.section
      className="w-full border-b border-border bg-background px-6 py-20 text-foreground md:py-28"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto w-full max-w-7xl">
        <motion.div variants={item} className="mb-14 max-w-xl">
          <p className="storefront-kicker text-primary">
            How it works
          </p>
          <h2 className="mt-4 text-4xl font-medium tracking-tight sm:text-5xl">
            Four steps. No ticket.
          </h2>
        </motion.div>

        <ol className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ title, copy }, index) => (
            <motion.li key={title} variants={soft} className="flex flex-col gap-4">
              <span className="text-5xl leading-none font-semibold tracking-tight text-primary/80 tabular-nums sm:text-6xl">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <h3 className="text-lg font-medium tracking-tight">{title}</h3>
                <p className="mt-2 max-w-[18rem] text-sm leading-relaxed text-muted-foreground">
                  {copy}
                </p>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </motion.section>
  );
}

export default HomeHowItWorks;
