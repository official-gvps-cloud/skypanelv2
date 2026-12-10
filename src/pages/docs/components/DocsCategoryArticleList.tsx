import { ChevronRight, Clock, FileText, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

import { cn } from "@/lib/utils";
import { IconStack } from "@/components/shared/icon-stack";
import {
  estimateReadingTime,
  formatRelativeDate,
} from "../lib/docsContent";
import type { DocumentationArticle } from "@/types/documentation";

interface DocsCategoryArticleListProps {
  categorySlug: string;
  articles: DocumentationArticle[];
  onNavigate: (path: string) => void;
  /** Category icon rendered in the leading slot of each row (defaults to FileText). */
  icon?: LucideIcon;
  className?: string;
}

export function DocsCategoryArticleList({
  categorySlug,
  articles,
  onNavigate,
  icon: RowIcon = FileText,
  className,
}: DocsCategoryArticleListProps) {
  if (!articles || articles.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/60 bg-card/30 py-10 text-center">
        <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
          <FileText className="size-5 text-primary" />
        </IconStack>
        <p className="text-sm text-muted-foreground">
          No articles in this category yet.
        </p>
      </div>
    );
  }

  return (
    <ul className={cn("space-y-2", className)}>
      {articles.map((article) => {
        const updatedLabel = formatRelativeDate(article.updated_at);
        const readingMinutes = estimateReadingTime(article.summary ?? "");
        return (
          <li key={article.id}>
            <Link
              to={`/docs/${categorySlug}/${article.slug}`}
              onClick={() =>
                onNavigate(`/docs/${categorySlug}/${article.slug}`)
              }
              className="group flex items-center gap-3 rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4 transition-colors hover:border-primary/40"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground transition-colors group-hover:border-primary/40 group-hover:text-primary">
                <RowIcon className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium group-hover:text-primary">
                  {article.title}
                </p>
                {article.summary ? (
                  <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                    {article.summary}
                  </p>
                ) : null}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {updatedLabel ? (
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Updated {updatedLabel}
                    </span>
                  ) : null}
                  {article.summary ? (
                    <span className="flex items-center gap-1">
                      <FileText className="h-3 w-3" />
                      {readingMinutes} min read
                    </span>
                  ) : null}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}