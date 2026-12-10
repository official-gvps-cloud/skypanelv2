import * as React from "react";
import type { LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface PageHeroBadge {
  text: string;
  icon?: LucideIcon;
}

export interface PageHeroCta {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  disabled?: boolean;
}

export interface PageHeroProps {
  /**
   * Optional category badge. Prefer omitting on AppLayout portal pages —
   * the TerminalPanel h2 is the sole page title.
   */
  badge?: PageHeroBadge;
  /**
   * Optional page title. Prefer omitting inside AppLayout — title comes from
   * the route-aware TerminalPanel chrome. Pass only when not wrapped by that panel.
   */
  title?: React.ReactNode;
  description?: React.ReactNode;
  /**
   * Omit entirely to render no CTA slot (no dead empty wrapper). When provided,
   * renders a single `size="sm"` primary Button — the consistent CTA size
   * across portal hero blocks (matches `/vps` toolbar + empty-state CTAs).
   */
  cta?: PageHeroCta;
  /**
   * Optional row rendered below the description/CTA — e.g. OrganizationDetailView's
   * status-badge row.
   */
  footer?: React.ReactNode;
  /**
   * Faint background glyph(s) rendered in the top-right of the hero (e.g. a
   * rotated lucide icon at opacity-5). Standard across portal list pages —
   * /vps, /volumes, /ssh-keys all pass one. Wrap the icon in:
   *   <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
   *     <Icon className="absolute right-10 top-10 h-32 w-32 rotate-12" />
   *   </div>
   */
  decoration?: React.ReactNode;
  className?: string;
}

/**
 * Compact portal lead strip. Page title lives in AppLayout's TerminalPanel h2;
 * this block carries description (+ optional badge/title/CTA/decoration).
 */
export function PageHero({
  badge,
  title,
  description,
  cta,
  footer,
  decoration,
  className,
}: PageHeroProps) {
  const BadgeIcon = badge?.icon;
  const hasPrimaryCopy = Boolean(badge || title || description);

  if (!hasPrimaryCopy && !cta && !footer && !decoration) {
    return null;
  }

  return (
    <div
      className={cn(
        "relative flex flex-col gap-3 border-b border-border/60 pb-4",
        className,
      )}
    >
      <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 flex-1">
          {badge ? (
            <Badge variant="secondary" className="mb-2">
              {BadgeIcon ? <BadgeIcon className="mr-2 h-3 w-3" /> : null}
              {badge.text}
            </Badge>
          ) : null}
          {title ? (
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
              {title}
            </h1>
          ) : null}
          {description ? (
            <p
              className={cn(
                "max-w-2xl text-sm text-muted-foreground",
                title || badge ? "mt-1.5" : null,
              )}
            >
              {description}
            </p>
          ) : null}
          {footer ? (
            <div className="mt-3 flex flex-wrap gap-3">{footer}</div>
          ) : null}
        </div>
        {cta ? (
          <div className="flex shrink-0 flex-wrap gap-3">
            <Button size="sm" onClick={cta.onClick} disabled={cta.disabled}>
              {cta.icon ? <cta.icon className="mr-2 h-4 w-4" /> : null}
              {cta.label}
            </Button>
          </div>
        ) : null}
      </div>
      {decoration}
    </div>
  );
}

export default PageHero;
