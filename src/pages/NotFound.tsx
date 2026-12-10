import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { RiArrowRightLine, RiSearchLine } from "@remixicon/react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import MarketingPageShell from "@/components/MarketingPageShell";
import { apiClient } from "@/lib/api";

import { DocsSearchCommand } from "@/pages/docs/components/DocsSearchCommand";
import { buildDefaultQuickLinks } from "@/pages/docs/lib/docsQuickLinks";
import type {
  DocumentationCategoriesResponse,
  DocumentationCategoryWithArticles,
} from "@/types/documentation";

/**
 * Static fallback "popular pages" — the canonical seeded doc URLs.
 * Renders instantly while the categories fetch is in flight (or if it
 * fails), so the 404 always looks complete. Once the fetch resolves,
 * `buildDefaultQuickLinks` re-derives the list from real data and these
 * are replaced.
 */
const FALLBACK_POPULAR_PAGES: { title: string; href: string }[] = [
  { title: "Platform Overview", href: "/docs/getting-started/welcome" },
  {
    title: "Create Your First VPS",
    href: "/docs/getting-started/creating-your-first-vps",
  },
  { title: "Connecting to Your VPS", href: "/docs/vps-guide/connecting" },
  {
    title: "Understanding Your Bill",
    href: "/docs/billing-payments/billing-overview",
  },
  {
    title: "API Authentication",
    href: "/docs/api-reference/authentication",
  },
];

/**
 * 404 / catch-all page.
 *
 * Based on the 7ovr `error-2` block: large 404, a docs search trigger,
 * and a list of popular doc pages to recover from. The search input
 * opens the same `⌘K` docs command palette used on `/docs`, and the
 * popular-pages list is sourced from the real `/docs` data via
 * `buildDefaultQuickLinks` (with a static fallback so it always renders).
 * Wrapped in the marketing shell so the nav + footer stay available.
 */
export default function NotFound() {
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);

  const { data: categories } = useQuery({
    queryKey: ["docs-categories", "with-articles"],
    queryFn: async () => {
      const response =
        await apiClient.get<DocumentationCategoriesResponse>(
          "/documentation/categories?include=articles",
        );
      return (response.categories ||
        []) as DocumentationCategoryWithArticles[];
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const popularPages = useMemo(() => {
    if (!categories?.length) return FALLBACK_POPULAR_PAGES;
    const links = buildDefaultQuickLinks(categories);
    if (links.length === 0) return FALLBACK_POPULAR_PAGES;
    return links.map((link) => ({
      title: link.title,
      href: `/docs/${link.categorySlug}/${link.slug}`,
    }));
  }, [categories]);

  return (
    <MarketingPageShell density="calm">
      <section className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-8 px-6 py-12 text-center text-foreground mt-[var(--topbar-height,5rem)]">
        <div className="flex flex-col items-center gap-2">
          <span className="text-6xl font-bold tracking-tight tabular-nums sm:text-7xl">
            404
          </span>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Page not found
          </h1>
          <p className="max-w-md text-sm text-muted-foreground">
            We could not find the page you were looking for. Try searching the
            docs, or pick one of the popular pages below.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearchOpen(true);
          }}
          className="flex w-full max-w-md flex-col gap-2 sm:flex-row"
        >
          <Input
            type="search"
            placeholder="Search the docs..."
            aria-label="Search the docs"
            className="h-9 flex-1 text-sm"
            onFocus={() => setSearchOpen(true)}
            onClick={() => setSearchOpen(true)}
            readOnly
          />
          <Button type="submit" size="lg" className="w-full sm:w-auto">
            <RiSearchLine data-icon="inline-start" aria-hidden="true" />
            Search
          </Button>
        </form>

        <div className="flex w-full max-w-md flex-col gap-3">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Popular pages
          </p>
          <ul className="flex flex-col border-t border-border">
            {popularPages.map((page) => (
              <li key={page.href} className="border-b border-border">
                <a
                  href={page.href}
                  className="group flex items-center justify-between gap-4 py-2.5 text-sm text-foreground"
                >
                  <span>{page.title}</span>
                  <RiArrowRightLine
                    className="size-4 text-muted-foreground transition-colors group-hover:text-foreground"
                    aria-hidden="true"
                  />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <DocsSearchCommand
        categories={categories ?? []}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onNavigate={(path) => navigate(path)}
      />
    </MarketingPageShell>
  );
}
