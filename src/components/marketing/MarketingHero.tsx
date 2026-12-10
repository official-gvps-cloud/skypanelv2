import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface MarketingHeroProps {
  eyebrow?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Wrap content in an ASCII frame (stronger terminal cue). */
  framed?: boolean;
  asciiTitle?: string;
  className?: string;
}

/**
 * Marketing page hero: headline with optional eyebrow, subtitle, and actions.
 * Intentionally avoids continuous glitch animation on titles — it harms legibility on long lines.
 */
export function MarketingHero({
  eyebrow,
  title,
  subtitle,
  actions,
  framed = false,
  asciiTitle,
  className,
}: MarketingHeroProps) {
  const titleBlock = (
    <h1 className="text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
      {title}
    </h1>
  );

  const inner = (
    <div className={cn("space-y-4", framed && "px-1 py-1")}>
      {eyebrow ? <div className="flex flex-wrap items-center gap-2">{eyebrow}</div> : null}
      {titleBlock}
      {subtitle ? (
        <div className="max-w-3xl text-base text-muted-foreground sm:text-lg">{subtitle}</div>
      ) : null}
      {actions ? <div className="flex flex-wrap gap-3 pt-1">{actions}</div> : null}
    </div>
  );

  return (
    <section className={cn("relative", className)}>
      {framed ? (
        <div title={asciiTitle ?? "signal"} className="max-w-4xl">
          {inner}
        </div>
      ) : (
        inner
      )}
    </section>
  );
}
