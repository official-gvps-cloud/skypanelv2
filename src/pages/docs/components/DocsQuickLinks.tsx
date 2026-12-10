import { ExternalLink, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

import type { DocsQuickLink } from "../lib/docsQuickLinks";

interface DocsQuickLinksProps {
  links: DocsQuickLink[];
  onNavigate: (path: string) => void;
}

export function DocsQuickLinks({ links, onNavigate }: DocsQuickLinksProps) {
  if (links.length === 0) return null;
  return (
    <section aria-labelledby="docs-quick-links-heading" className="space-y-3">
      <h3
        id="docs-quick-links-heading"
        className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
      >
        Quick links
      </h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {links.map((link) => {
          const Icon: LucideIcon = link.icon;
          return (
            <Link
              key={`${link.categorySlug}/${link.slug}`}
              to={`/docs/${link.categorySlug}/${link.slug}`}
              onClick={() =>
                onNavigate(`/docs/${link.categorySlug}/${link.slug}`)
              }
              className="group flex items-center gap-3 rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-3 transition-colors hover:border-primary/40"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="truncate text-sm group-hover:text-primary">
                {link.title}
              </span>
              <ExternalLink className="ml-auto h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
