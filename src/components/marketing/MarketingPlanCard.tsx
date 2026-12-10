import * as React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

export interface MarketingPlanFeature {
  key: string;
  label: string;
  icon: LucideIcon;
}

interface MarketingPlanCardProps {
  eyebrow?: string;
  name: string;
  badges?: React.ReactNode;
  description?: React.ReactNode;
  price: React.ReactNode;
  features: MarketingPlanFeature[];
  footerNote?: MarketingPlanFeature;
  ctaLabel: string;
  ctaTo: string;
  className?: string;
  compact?: boolean;
}

export function MarketingPlanCard({
  eyebrow,
  name,
  badges,
  description,
  price,
  features,
  footerNote,
  ctaLabel,
  ctaTo,
  className,
  compact = false,
}: MarketingPlanCardProps) {
  const visibleFeatures = compact ? features.slice(0, 6) : features;

  return (
    <Card
      className={cn(
        "flex h-full flex-col border-primary/25",
        compact
          ? "home-glass-panel home-animated-border overflow-hidden"
          : "home-gradient-border-top home-animated-border home-feature-card",
        className,
      )}
    >
      <CardHeader className={compact ? "pb-3" : undefined}>
        {eyebrow ? (
          <p className="text-xs uppercase tracking-[0.3em] text-primary">{eyebrow}</p>
        ) : null}
        <div className={cn("flex items-center justify-between gap-3", eyebrow && "mt-2")}>
          <CardTitle className={compact ? "text-lg" : "text-xl"}>{name}</CardTitle>
          {badges ? <div className="flex flex-wrap items-center justify-end gap-1.5">{badges}</div> : null}
        </div>
        {description ? (
          typeof description === "string" ? (
            <CardDescription>{description}</CardDescription>
          ) : (
            description
          )
        ) : null}
        <div className={compact ? "pt-3" : "pt-2"}>{price}</div>
      </CardHeader>
      <CardContent className={cn("flex-1 space-y-2.5", compact && "space-y-2")}>
        {visibleFeatures.map((row) => (
          <div key={row.key} className="flex items-center gap-2.5">
            <row.icon className="h-4 w-4 shrink-0 text-primary/70" />
            <span className="text-sm">{row.label}</span>
          </div>
        ))}
        {footerNote ? (
          <div className="flex items-center gap-2.5 border-t border-border/50 pt-2.5">
            <footerNote.icon className="h-4 w-4 shrink-0 text-primary/70" />
            <span className="text-sm">{footerNote.label}</span>
          </div>
        ) : null}
      </CardContent>
      <CardFooter>
        <Button asChild className="w-full rounded-none" size={compact ? "default" : "lg"}>
          <Link to={ctaTo}>
            {ctaLabel}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      </CardFooter>
    </Card>
  );
}
