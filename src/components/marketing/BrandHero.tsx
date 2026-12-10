import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface BrandHeroProps {
  eyebrow?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  primaryCta?: { label: string; to: string };
  secondaryCta?: { label: string; to: string };
  className?: string;
  children?: React.ReactNode;
}

/** 7ovr-style marketing hero wired to app routes/branding. */
export function BrandHero({
  eyebrow = "Cloud infrastructure",
  title,
  subtitle,
  primaryCta,
  secondaryCta,
  className,
  children,
}: BrandHeroProps) {
  return (
    <section
      className={cn(
        "relative flex w-full items-center justify-center overflow-hidden border-b border-border bg-background px-6 py-16 text-foreground md:py-24",
        className
      )}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_120%_70%_at_50%_-15%,color-mix(in oklab, var(--primary) 12%, transparent),transparent_55%)]" />
      <div className="relative mx-auto grid w-full max-w-[1600px] grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <div className="flex flex-col">
          {eyebrow ? (
            <Badge variant="outline" className="w-fit">
              {eyebrow}
            </Badge>
          ) : null}
          <h1 className="mt-6 text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl lg:leading-[1.05]">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-5 max-w-xl text-lg text-muted-foreground">{subtitle}</p>
          ) : null}
          {(primaryCta || secondaryCta) && (
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              {primaryCta ? (
                <Button size="lg" asChild>
                  <Link to={primaryCta.to} className="inline-flex items-center">
                    {primaryCta.label}
                    <ArrowRight className="ml-2 size-4" />
                  </Link>
                </Button>
              ) : null}
              {secondaryCta ? (
                <Button size="lg" variant="outline" asChild>
                  <Link to={secondaryCta.to}>{secondaryCta.label}</Link>
                </Button>
              ) : null}
            </div>
          )}
        </div>
        {children ? <div className="relative min-w-0">{children}</div> : null}
      </div>
    </section>
  );
}

export default BrandHero;
