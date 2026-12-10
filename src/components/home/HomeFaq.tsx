"use client";

import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { BRAND_NAME } from "@/lib/brand";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import {
  HOME_VIEWPORT,
  revealContainer,
  revealItem,
  revealItemSoft,
} from "@/components/home/motion";

export type HomeFaqItem = { question: string; answer: string };

export function HomeFaq({ faqs }: { faqs: HomeFaqItem[] }) {
  const reduced = usePrefersReducedMotion();
  const container = revealContainer(reduced);
  const item = revealItem(reduced);
  const soft = revealItemSoft(reduced);

  if (faqs.length === 0) return null;

  return (
    <motion.section
      className="w-full border-b border-border bg-background px-6 py-20 text-foreground md:py-28"
      variants={container}
      initial="hidden"
      whileInView="show"
      viewport={HOME_VIEWPORT}
    >
      <div className="mx-auto grid w-full max-w-7xl gap-12 lg:grid-cols-[1.2fr_0.8fr]">
        <div>
          <motion.div variants={item}>
            <p className="storefront-kicker text-primary">
              FAQ
            </p>
            <h2 className="mt-4 text-4xl font-medium tracking-tight sm:text-5xl">
              Before you deploy
            </h2>
          </motion.div>

          <Accordion type="single" collapsible className="mt-10 w-full">
            {faqs.map((faq, i) => (
              <motion.div key={faq.question} variants={soft}>
                <AccordionItem value={`faq-${i}`} className="border-border">
                  <AccordionTrigger className="text-left text-sm font-medium hover:text-primary">
                    {faq.question}
                  </AccordionTrigger>
                  <AccordionContent className="text-sm leading-relaxed text-muted-foreground">
                    {faq.answer}
                  </AccordionContent>
                </AccordionItem>
              </motion.div>
            ))}
          </Accordion>
        </div>

        <motion.div variants={item} className="home-stage-frame h-fit p-6 lg:sticky lg:top-6">
          <p className="storefront-kicker text-muted-foreground">
            Support
          </p>
          <h3 className="mt-3 text-2xl font-medium tracking-tight">
            Still have a question?
          </h3>
          <p className="mt-3 text-sm text-muted-foreground">
            Open a ticket or read the docs — most replies land within a few hours.
          </p>
          <div className="mt-6 flex flex-col gap-3">
            <Button asChild className="w-full rounded-[0.5rem]">
              <Link to="/contact">
                Contact support
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" className="w-full rounded-[0.5rem]">
              <Link to="/docs">Browse documentation</Link>
            </Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Everything on this page is about {BRAND_NAME} — live catalog, prepaid wallet.
          </p>
        </motion.div>
      </div>
    </motion.section>
  );
}

export default HomeFaq;
