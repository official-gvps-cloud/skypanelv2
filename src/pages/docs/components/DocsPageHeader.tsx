import * as React from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

export interface DocsCrumbs {
  /** Label shown for the current page; the last crumb is rendered as the page. */
  crumbs: { label: string; to?: string }[];
  /** Small uppercase label above the title (e.g. category slug). */
  eyebrow?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  /** Right-aligned meta (read time, updated) row, below the subtitle. */
  meta?: ReactNode;
}

/**
 * Clean docs-page header: breadcrumb trail, small eyebrow, an h1, an optional
 * subtitle, and a meta row. Replaces the MarketingHero/TerminalPageHeader
 * treatment across every docs view (index, category, article, API reference)
 * so the whole docs surface shares one calm, readable header pattern.
 */
export function DocsPageHeader({ crumbs, eyebrow, title, subtitle, meta }: DocsCrumbs) {
  return (
    <header className="space-y-3">
      <Breadcrumb>
        <BreadcrumbList className="text-sm text-muted-foreground">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <React.Fragment key={`${c.label}-${i}`}>
                {i > 0 && <BreadcrumbSeparator className="text-muted-foreground/50" />}
                <BreadcrumbItem>
                  {c.to && !last ? (
                    <BreadcrumbLink asChild>
                      <Link to={c.to} className="hover:text-foreground">
                        {c.label}
                      </Link>
                    </BreadcrumbLink>
                  ) : last ? (
                    <BreadcrumbPage className="text-foreground">{c.label}</BreadcrumbPage>
                  ) : (
                    <span>{c.label}</span>
                  )}
                </BreadcrumbItem>
              </React.Fragment>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>

      <div className="space-y-1.5">
        {eyebrow ? (
          <p className="text-sm font-medium text-primary">{eyebrow}</p>
        ) : null}
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        {subtitle ? (
          <p className="max-w-3xl text-base text-muted-foreground">{subtitle}</p>
        ) : null}
        {meta ? <div className="pt-1">{meta}</div> : null}
      </div>
    </header>
  );
}