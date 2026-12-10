"use client";

import { Quote } from "lucide-react";
import { motion } from "framer-motion";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
  revealItemSoft,
} from "@/components/home/motion";

export type HomeTestimonial = {
  quote: string;
  name: string;
  role: string;
  company?: string;
  initials: string;
  metrics?: { value: string; label: string }[];
};

/** Adapted from @7ovr/testimonials-2 */
export function HomeTestimonials({
  testimonial,
}: {
  testimonial: HomeTestimonial;
}) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);
  const soft = revealItemSoft(reduced);
  const metrics = testimonial.metrics ?? [];

  return (
    <motion.section
      className="flex w-full justify-center border-b border-border bg-background px-6 py-16 text-foreground md:py-24"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="relative mx-auto w-full max-w-3xl">
        <motion.div
          variants={item}
          className="absolute top-0 left-0 h-16 w-[3px] bg-primary"
          aria-hidden
        />

        <motion.div variants={item}>
          <Quote className="mb-8 size-8 text-primary/70" aria-hidden />
        </motion.div>

        <motion.blockquote
          variants={item}
          className="text-2xl leading-snug font-medium tracking-tight text-balance sm:text-3xl"
        >
          “{testimonial.quote}”
        </motion.blockquote>

        <motion.div variants={item}>
          <Separator className="my-8" />
        </motion.div>

        <motion.div
          variants={item}
          className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-4">
            <Avatar className="size-14 ring-2 ring-primary/20">
              <AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">
                {testimonial.initials}
              </AvatarFallback>
            </Avatar>
            <div>
              <p className="font-semibold">{testimonial.name}</p>
              <p className="text-sm text-muted-foreground">
                {testimonial.role}
                {testimonial.company ? (
                  <>
                    ,{" "}
                    <span className="text-foreground">
                      {testimonial.company}
                    </span>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          {metrics.length > 0 ? (
            <div className="flex flex-wrap gap-6">
              {metrics.map((m) => (
                <motion.div
                  key={m.label}
                  variants={soft}
                  className="flex flex-col items-start gap-0.5 border-l-2 border-l-primary/40 pl-3 text-left"
                >
                  <span className="text-lg font-semibold tabular-nums">
                    {m.value}
                  </span>
                  <span className="text-xs text-muted-foreground">{m.label}</span>
                </motion.div>
              ))}
            </div>
          ) : null}
        </motion.div>
      </div>
    </motion.section>
  );
}

export default HomeTestimonials;
