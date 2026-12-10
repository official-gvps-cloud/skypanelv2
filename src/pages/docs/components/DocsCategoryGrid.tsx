import { ChevronRight, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

import { getCategoryIcon } from "../lib/docsShared";
import type { DocumentationCategoryWithArticles } from "@/types/documentation";

interface DocsCategoryGridProps {
  categories: DocumentationCategoryWithArticles[];
  onNavigate: (path: string) => void;
}

/**
 * Index-page category grid. Clean cards: plain rounded border, bg-card, icon,
 * name, article count, description, and up to three preview article links.
 * Getting-started is pinned first regardless of DB order.
 */
export function DocsCategoryGrid({
  categories,
  onNavigate,
}: DocsCategoryGridProps) {
  if (!categories || categories.length === 0) return null;

  const sorted = [...categories].sort((a, b) => {
    if (a.slug === "getting-started" && b.slug !== "getting-started") return -1;
    if (b.slug === "getting-started" && a.slug !== "getting-started") return 1;
    return (a.display_order ?? 99) - (b.display_order ?? 99);
  });

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {sorted.map((cat) => {
        const Icon: LucideIcon = getCategoryIcon(cat.icon) as LucideIcon;
        const articleCount = cat.article_count || cat.articles?.length || 0;
        const hasArticles = cat.articles && cat.articles.length > 0;

        return (
          <article
            key={cat.id}
            className="flex flex-col overflow-hidden rounded-[0.625rem] border border-border border-l-2 border-l-primary/40 bg-card shadow-[0_1px_2px_color-mix(in_oklab,var(--foreground)_5%,transparent)] transition-colors hover:border-primary/40"
          >
            <Link
              to={`/docs/${cat.slug}`}
              onClick={() => onNavigate(`/docs/${cat.slug}`)}
              className="group flex items-start gap-3.5 p-5"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.5rem] border border-primary/20 bg-muted transition-colors group-hover:border-primary/40">
                <Icon className="h-4 w-4 text-primary" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="flex flex-wrap items-center gap-x-2 text-base font-semibold tracking-tight group-hover:text-primary">
                  <span className="truncate">{cat.name}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {articleCount} {articleCount === 1 ? "article" : "articles"}
                  </span>
                </h2>
                {cat.description ? (
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                    {cat.description}
                  </p>
                ) : null}
              </div>
            </Link>
            {hasArticles ? (
              <div className="space-y-0.5 border-t border-border/60 px-5 pb-4 pt-3">
                {cat.articles!.slice(0, 3).map((article) => (
                  <Link
                    key={article.id}
                    to={`/docs/${cat.slug}/${article.slug}`}
                    onClick={() =>
                      onNavigate(`/docs/${cat.slug}/${article.slug}`)
                    }
                    className="group/article flex items-center gap-2 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ChevronRight className="h-3 w-3 shrink-0 text-primary/40 transition-colors group-hover/article:text-primary" />
                    <span className="truncate">{article.title}</span>
                  </Link>
                ))}
                {articleCount > 3 ? (
                  <Link
                    to={`/docs/${cat.slug}`}
                    onClick={() => onNavigate(`/docs/${cat.slug}`)}
                    className="mt-1 inline-flex items-center gap-1 py-1.5 text-sm font-medium text-primary transition-opacity hover:opacity-80"
                  >
                    View all {articleCount} articles
                    <ChevronRight className="h-3 w-3" />
                  </Link>
                ) : null}
              </div>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}