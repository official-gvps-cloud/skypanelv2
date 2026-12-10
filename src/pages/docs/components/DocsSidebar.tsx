import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

import { getCategoryIcon } from "../lib/docsShared";
import type { DocumentationCategoryWithArticles } from "@/types/documentation";

interface DocsSidebarProps {
  categories: DocumentationCategoryWithArticles[];
  categorySlug?: string;
  articleSlug?: string;
  onNavigate: (path: string) => void;
}

/**
 * Plain documentation navigation column. No shadcn Sidebar primitives — works
 * equally well as a sticky desktop rail (inside DocsShell's grid column) and
 * as the body of the mobile Sheet. Category groups are collapsible; the active
 * category auto-expands. Search lives in the top bar (single source of truth).
 */
export function DocsSidebar({
  categories,
  categorySlug,
  articleSlug,
  onNavigate,
}: DocsSidebarProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (categorySlug) {
      setExpanded((prev) => {
        const next: Record<string, boolean> = {};
        for (const key of Object.keys(prev)) next[key] = false;
        next[categorySlug] = true;
        return next;
      });
    }
  }, [categorySlug]);

  const toggle = (slug: string) =>
    setExpanded((prev) => ({ ...prev, [slug]: !prev[slug] }));

  return (
    <div className="space-y-4">
      <nav className="space-y-1">
        <Link
          to="/docs"
          onClick={() => onNavigate("/docs")}
          className={cn(
            "flex items-center rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors",
            !categorySlug
              ? "bg-accent text-accent-foreground"
              : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
          )}
        >
          All docs
        </Link>

        {categories.map((cat) => {
          const Icon = getCategoryIcon(cat.icon);
          const isActive = categorySlug === cat.slug;
          const isExpanded = !!expanded[cat.slug];
          const hasArticles = cat.articles && cat.articles.length > 0;

          return (
            <div key={cat.id}>
              <div className="flex items-center">
                {hasArticles ? (
                  <button
                    type="button"
                    onClick={() => toggle(cat.slug)}
                    aria-label={isExpanded ? "Collapse section" : "Expand section"}
                    className="mr-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                  >
                    <ChevronDown
                      className={cn(
                        "h-3.5 w-3.5 transition-transform duration-200",
                        isExpanded || isActive ? "rotate-0" : "-rotate-90",
                      )}
                    />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onNavigate(`/docs/${cat.slug}`)}
                  className={cn(
                    "flex flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium transition-colors",
                    isActive
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  <Icon
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      isActive && "text-primary",
                    )}
                  />
                  <span className="truncate flex-1">{cat.name}</span>
                </button>
              </div>

              {hasArticles ? (
                <div
                  className={cn(
                    "ml-3 mt-0.5 space-y-0.5 border-l border-border/50 pl-3 overflow-hidden transition-[max-height,opacity] duration-200",
                    isExpanded || isActive
                      ? "max-h-[2000px] opacity-100"
                      : "max-h-0 opacity-0",
                  )}
                >
                  {cat.articles!.map((article) => {
                    const isArticleActive =
                      categorySlug === cat.slug && articleSlug === article.slug;
                    return (
                      <Link
                        key={article.id}
                        to={`/docs/${cat.slug}/${article.slug}`}
                        onClick={() =>
                          onNavigate(`/docs/${cat.slug}/${article.slug}`)
                        }
                        className={cn(
                          "-ml-3 block border-l-2 rounded-r-md py-1 pl-3 pr-2 text-[13px] transition-colors",
                          isArticleActive
                            ? "border-primary bg-accent font-medium text-accent-foreground"
                            : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                        )}
                      >
                        {article.title}
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </nav>
    </div>
  );
}