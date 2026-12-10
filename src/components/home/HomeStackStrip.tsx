"use client";

import { motion } from "framer-motion";

import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { HOME_VIEWPORT, revealContainer, revealItem } from "@/components/home/motion";

export function HomeStackStrip({ marks }: { marks: string[] }) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);

  if (marks.length === 0) return null;

  return (
    <motion.section
      className="w-full border-b border-border bg-background px-6 py-8 text-foreground"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <motion.p
          variants={item}
          className="storefront-kicker text-muted-foreground"
        >
          Runs on
        </motion.p>
        <motion.ul variants={item} className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {marks.map((mark) => (
            <li
              key={mark}
              className="text-xs font-medium tracking-wide text-foreground uppercase"
            >
              {mark}
            </li>
          ))}
        </motion.ul>
      </div>
    </motion.section>
  );
}

export default HomeStackStrip;
