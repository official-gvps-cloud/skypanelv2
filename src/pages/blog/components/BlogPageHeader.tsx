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

export interface BlogCrumbs {
  /** Label shown for the current page; the last crumb is rendered as the page. */
  crumbs: { label: string; to?: string }[];
  /** Small label above the title (e.g. category name). */
  eyebrow?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  /** Meta row below the subtitle (author / date / read time / tags). */
  meta?: ReactNode;
}

/**
 * Clean blog-page header: breadcrumb trail, optional eyebrow, an h1, an
 * optional subtitle, and a meta row. Replaces the old TerminalPageHeader so
 * the blog surface shares docs' calm, readable header pattern.
 */
export function BlogPageHeader({ crumbs, eyebrow, title, subtitle, meta }: BlogCrumbs) {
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
        <h1 className="text-4xl font-bold tracking-tight text-foreground md:text-5xl">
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
