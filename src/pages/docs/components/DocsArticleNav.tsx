import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

import { cn } from "@/lib/utils";
import type { DocumentationArticle } from "@/types/documentation";

interface DocsArticleNavProps {
  categorySlug: string;
  prev: DocumentationArticle | null;
  next: DocumentationArticle | null;
  className?: string;
}

export function DocsArticleNav({
  categorySlug,
  prev,
  next,
  className,
}: DocsArticleNavProps) {
  if (!prev && !next) return null;

  return (
    <nav
      aria-label="Article navigation"
      className={cn(
        "mt-10 grid grid-cols-1 gap-3 border-t border-border/40 pt-6 sm:grid-cols-2",
        className,
      )}
    >
      {prev ? (
        <Link
          to={`/docs/${categorySlug}/${prev.slug}`}
          className="group flex flex-col gap-1.5 rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4 transition-colors hover:border-primary/40"
        >
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Previous
          </span>
          <span className="truncate text-sm font-medium text-foreground group-hover:text-primary">
            {prev.title}
          </span>
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}

      {next ? (
        <Link
          to={`/docs/${categorySlug}/${next.slug}`}
          className="group flex flex-col gap-1.5 rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4 text-right transition-colors hover:border-primary/40 sm:items-end"
        >
          <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
            Next
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
          <span className="truncate text-sm font-medium text-foreground group-hover:text-primary">
            {next.title}
          </span>
        </Link>
      ) : (
        <span aria-hidden="true" />
      )}
    </nav>
  );
}
