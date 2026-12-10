import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { Cpu, Globe, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import { useEnabledCategoryMappings } from "@/hooks/useCategoryMappings";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { BRAND_NAME } from "@/lib/brand";

import type {
  DocumentationArticle,
  DocumentationArticleWithFiles,
  DocumentationCategoriesResponse,
  DocumentationCategory,
  DocumentationCategoryWithArticles,
} from "@/types/documentation";

import { DocsArticleContent } from "./components/DocsArticleContent";
import { DocsArticleMeta } from "./components/DocsArticleMeta";
import { DocsArticleNav } from "./components/DocsArticleNav";
import { DocsAttachments } from "./components/DocsAttachments";
import { DocsCategoryArticleList } from "./components/DocsCategoryArticleList";
import { DocsCategoryStats } from "./components/DocsCategoryStats";
import {
  DocsCategoryGrid,
} from "./components/DocsCategoryGrid";
import { DocsArticleNotFound } from "./components/DocsArticleNotFound";
import { DocsShell } from "./DocsShell";
import { DocsLoading } from "./components/DocsLoading";
import { DocsPageError } from "./components/DocsPageError";
import { DocsPageHeader } from "./components/DocsPageHeader";
import {
  DocsPlanGroups,
  type VpsPlan,
} from "./components/DocsPlanTable";
import { DocsQuickLinks } from "./components/DocsQuickLinks";
import { buildDefaultQuickLinks } from "./lib/docsQuickLinks";
import { DocsSearchCommand } from "./components/DocsSearchCommand";
import { DocsSearchTrigger } from "./components/DocsSearchTrigger";
import { DocsSidebar } from "./components/DocsSidebar";
import { DocsToc } from "./components/DocsToc";
import { getCategoryIcon } from "./lib/docsShared";
import {
  extractHeadings,
  renderDocHtml,
} from "./lib/docsContent";
import type { DocHeading } from "./lib/docsContent";

const DEFAULT_CATEGORY_META: Record<
  string,
  { label: string; order: number }
> = {
  nanode: { label: "Nanode", order: 0 },
  standard: { label: "Standard", order: 1 },
  dedicated: { label: "Dedicated CPU", order: 2 },
  premium: { label: "Premium", order: 3 },
  highmem: { label: "High Memory", order: 4 },
  gpu: { label: "GPU", order: 5 },
  accelerated: { label: "Accelerated", order: 6 },
};

interface PublicRegion {
  id: string;
  label: string;
  country: string;
  status: string;
  site_type: string;
  displayLabel?: string;
  displayCountry?: string;
}

const VpsArticleSlugs = new Set([
  "plans-regions",
  "creating-your-first-vps",
]);

function useDocsVisibility() {
  const hostingStatusQuery = useHostingStatus();
  const vpsStatusQuery = useVpsProductStatus();
  const platformStatusQuery = usePlatformStatus();
  return {
    hostingEnabled: hostingStatusQuery.data?.enabled === true,
    vpsEnabled: vpsStatusQuery.data?.enabled === true,
    platformEnabled: platformStatusQuery.data?.enabled === true,
    statusesLoading:
      hostingStatusQuery.isLoading ||
      vpsStatusQuery.isLoading ||
      platformStatusQuery.isLoading,
  };
}

export default function Documentation() {
  const { categorySlug, articleSlug } = useParams<{
    categorySlug?: string;
    articleSlug?: string;
  }>();
  const location = useLocation();
  const navigate = useNavigate();

  const [categories, setCategories] = useState<
    DocumentationCategoryWithArticles[]
  >([]);
  const [selectedArticle, setSelectedArticle] =
    useState<DocumentationArticleWithFiles | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingArticle, setIsLoadingArticle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [articleNotFound, setArticleNotFound] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [vpsPlans, setVpsPlans] = useState<VpsPlan[]>([]);
  const [publicRegions, setPublicRegions] = useState<PublicRegion[]>([]);
  const [loadingPlansRegions, setLoadingPlansRegions] = useState(false);
  const { data: enabledCategoryMappings = [] } = useEnabledCategoryMappings();
  const {
    hostingEnabled,
    vpsEnabled,
    platformEnabled,
    statusesLoading,
  } = useDocsVisibility();

  const isCategoryVisible = useCallback(
    (cat: Pick<DocumentationCategory, "slug" | "name">) => {
      if (
        (cat.slug === "vps-guide" || cat.name === "VPS Guide") &&
        !vpsEnabled
      )
        return false;
      if (
        (cat.slug === "volumes" || cat.name === "Volumes") &&
        !vpsEnabled
      )
        return false;
      if (
        (cat.slug === "web-hosting" || cat.name === "Web Hosting") &&
        !hostingEnabled
      )
        return false;
      if (
        (cat.slug === "app-platform" || cat.name === "App Platform") &&
        !platformEnabled
      )
        return false;
      return true;
    },
    [vpsEnabled, hostingEnabled, platformEnabled],
  );

  const handleNavigate = useCallback(
    (path: string) => {
      navigate(path);
    },
    [navigate],
  );

  useEffect(() => {
    let cancelled = false;
    const fetchCategories = async () => {
      try {
        setIsLoading(true);
        setError(null);
        const response = await apiClient.get<DocumentationCategoriesResponse>(
          "/documentation/categories?include=articles",
        );
        if (!cancelled) {
          setCategories(response.categories || []);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to fetch documentation categories:", err);
          setError(
            err instanceof Error
              ? err.message
              : "Failed to load documentation",
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    fetchCategories();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!categorySlug) return;
    const existing = categories.find((c) => c.slug === categorySlug);
    // The index endpoint returns a 3-article preview plus `article_count`.
    // If the cached list is partial (or missing), fetch the full category.
    const hasFullList =
      existing?.articles &&
      existing.articles.length > 0 &&
      (!existing.article_count ||
        existing.articles.length >= existing.article_count);
    if (hasFullList) return;
    let cancelled = false;
    const fetchCategory = async () => {
      try {
        const response = await apiClient.get<{
          category: DocumentationCategoryWithArticles;
        }>(`/documentation/categories/${categorySlug}`);
        if (cancelled) return;
        const cat = response.category;
        setCategories((prev) =>
          prev.map((c) =>
            c.slug === categorySlug
              ? {
                  ...c,
                  articles: cat.articles || [],
                  // The single-category endpoint doesn't return article_count
                  // but we can derive it from the full list we just got.
                  article_count:
                    cat.article_count ?? (cat.articles || []).length,
                }
              : c,
          ),
        );
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to fetch category:", err);
        }
      }
    };
    fetchCategory();
    return () => {
      cancelled = true;
    };
  }, [categorySlug, categories]);

  // Direct URLs into a category whose product is disabled are blocked once
  // the product statuses settle; while loading, the API filter decides.
  const targetCategoryHidden = useMemo(() => {
    if (!categorySlug) return false;
    const cat = categories.find((c) => c.slug === categorySlug);
    if (!cat) return false;
    return !isCategoryVisible(cat);
  }, [categories, categorySlug, isCategoryVisible]);

  useEffect(() => {
    if (!articleSlug) {
      setSelectedArticle(null);
      setArticleNotFound(false);
      return;
    }
    if (!statusesLoading && targetCategoryHidden) {
      setSelectedArticle(null);
      setArticleNotFound(true);
      return;
    }
    let cancelled = false;
    const fetchArticle = async () => {
      try {
        setIsLoadingArticle(true);
        setArticleNotFound(false);
        const response = await apiClient.get<{
          article: DocumentationArticleWithFiles;
        }>(
          `/documentation/articles/${articleSlug}?category_slug=${categorySlug}`,
        );
        if (!cancelled) setSelectedArticle(response.article);
      } catch {
        if (!cancelled) {
          setSelectedArticle(null);
          setArticleNotFound(true);
        }
      } finally {
        if (!cancelled) setIsLoadingArticle(false);
      }
    };
    fetchArticle();
    return () => {
      cancelled = true;
    };
  }, [articleSlug, categorySlug, statusesLoading, targetCategoryHidden]);

  useEffect(() => {
    if (!articleSlug || !VpsArticleSlugs.has(articleSlug)) return;
    let cancelled = false;
    const fetchPlansAndRegions = async () => {
      try {
        setLoadingPlansRegions(true);
        const [plansData, regionsData] = await Promise.all([
          apiClient.get<{ plans?: VpsPlan[] }>("/pricing/vps"),
          apiClient.get<{ regions?: PublicRegion[] }>(
            "/pricing/public-regions",
          ),
        ]);
        if (cancelled) return;
        setVpsPlans(plansData.plans || []);
        setPublicRegions(regionsData.regions || []);
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to fetch plans/regions for docs:", err);
        }
      } finally {
        if (!cancelled) setLoadingPlansRegions(false);
      }
    };
    fetchPlansAndRegions();
    return () => {
      cancelled = true;
    };
  }, [articleSlug]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Close the palette on navigation.
  useEffect(() => {
    setSearchOpen(false);
  }, [location.pathname]);

  const visibleCategories = useMemo(
    () => categories.filter((cat) => isCategoryVisible(cat)),
    [categories, isCategoryVisible],
  );

  const currentCategory = useMemo(
    () =>
      categorySlug
        ? visibleCategories.find((c) => c.slug === categorySlug)
        : undefined,
    [categorySlug, visibleCategories],
  );

  const articleNav = useMemo(() => {
    if (!selectedArticle || !categorySlug) return null;
    const cat = visibleCategories.find((c) => c.slug === categorySlug);
    if (!cat?.articles || cat.articles.length === 0) return null;
    const idx = cat.articles.findIndex((a) => a.id === selectedArticle.id);
    if (idx === -1) return null;
    return {
      prev: idx > 0 ? cat.articles[idx - 1] : null,
      next: idx < cat.articles.length - 1 ? cat.articles[idx + 1] : null,
    } satisfies { prev: DocumentationArticle | null; next: DocumentationArticle | null };
  }, [selectedArticle, categorySlug, visibleCategories]);

  const articleHeadings: DocHeading[] = useMemo(() => {
    if (!selectedArticle?.content) return [];
    return extractHeadings(renderDocHtml(selectedArticle.content));
  }, [selectedArticle?.content]);

  const quickLinks = useMemo(
    () => buildDefaultQuickLinks(visibleCategories),
    [visibleCategories],
  );

  /* ── Plan / region helpers ──────────────────────────────────────────── */

  const getCategoryLabel = useCallback(
    (category: string): string => {
      const mapping = enabledCategoryMappings.find(
        (item) => item.original_category === category,
      );
      if (mapping?.custom_name) return mapping.custom_name;
      return (
        DEFAULT_CATEGORY_META[category]?.label ??
        category.charAt(0).toUpperCase() + category.slice(1)
      );
    },
    [enabledCategoryMappings],
  );

  const groupedPlans = useMemo(() => {
    const groups: Record<string, VpsPlan[]> = {};
    for (const plan of vpsPlans) {
      const cat = plan.type_class || "standard";
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(plan);
    }
    return Object.entries(groups).sort((a, b) => {
      const mappingA = enabledCategoryMappings.find(
        (m) => m.original_category === a[0],
      );
      const mappingB = enabledCategoryMappings.find(
        (m) => m.original_category === b[0],
      );
      const orderA =
        mappingA?.display_order ?? DEFAULT_CATEGORY_META[a[0]]?.order ?? 99;
      const orderB =
        mappingB?.display_order ?? DEFAULT_CATEGORY_META[b[0]]?.order ?? 99;
      return orderA - orderB;
    });
  }, [vpsPlans, enabledCategoryMappings]);

  /* ── Renderers ──────────────────────────────────────────────────────── */

  const renderIndex = () => (
    <div className="space-y-10">
      <div className="space-y-5">
        <DocsPageHeader
          crumbs={[{ label: "Docs" }]}
          title="Documentation"
          subtitle={`Guides, tutorials, and API reference to help you get the most out of ${BRAND_NAME}.`}
        />
        <div className="max-w-2xl">
          <DocsSearchTrigger onClick={() => setSearchOpen(true)} />
        </div>
      </div>

      <DocsQuickLinks links={quickLinks} onNavigate={handleNavigate} />

      <section className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">Browse by category</h2>
        <DocsCategoryGrid
          categories={visibleCategories}
          onNavigate={handleNavigate}
        />
      </section>
    </div>
  );

  const renderCategoryView = (
    cat: DocumentationCategoryWithArticles,
  ) => (
    <div className="space-y-6">
      <DocsPageHeader
        crumbs={[
          { label: "Docs", to: "/docs" },
          { label: cat.name },
        ]}
        eyebrow={cat.slug}
        title={cat.name}
        subtitle={cat.description || undefined}
      />
      <DocsCategoryStats articles={cat.articles || []} />
      <DocsCategoryArticleList
        categorySlug={cat.slug}
        articles={cat.articles || []}
        onNavigate={handleNavigate}
        icon={getCategoryIcon(cat.icon) as LucideIcon}
      />
    </div>
  );

  const articleBreadcrumbs = (article: DocumentationArticleWithFiles) => {
    const catSlug = article.category?.slug;
    return [
      { label: "Docs", to: "/docs" },
      ...(catSlug
        ? [{ label: article.category?.name ?? catSlug, to: `/docs/${catSlug}` }]
        : []),
      { label: article.title },
    ];
  };

  const renderArticle = (article: DocumentationArticleWithFiles) => {
    const html = renderDocHtml(article.content);
    return (
      <div className="space-y-8">
        <DocsPageHeader
          crumbs={articleBreadcrumbs(article)}
          title={article.title}
          subtitle={article.summary}
          meta={<DocsArticleMeta article={article} />}
        />
        <div className="min-w-0 space-y-6">
          <DocsArticleContent html={html} />
          <DocsAttachments files={article.files} />
          <DocsArticleNav
            categorySlug={categorySlug!}
            prev={articleNav?.prev ?? null}
            next={articleNav?.next ?? null}
          />
        </div>
      </div>
    );
  };

  const renderCreatingVpsArticle = (
    article: DocumentationArticleWithFiles,
  ) => {
    const MARKER = "<!-- VPS_PLANS_TABLE -->";
    const parts = article.content ? article.content.split(MARKER) : ["", ""];
    return (
      <div className="space-y-8">
        <DocsPageHeader
          crumbs={articleBreadcrumbs(article)}
          title={article.title}
          subtitle={article.summary}
          meta={<DocsArticleMeta article={article} />}
        />
        <div className="min-w-0 space-y-6">
          {parts[0] ? (
            <DocsArticleContent html={renderDocHtml(parts[0])} />
          ) : null}
          <DocsPlanGroups
            groups={groupedPlans}
            resolveLabel={getCategoryLabel}
            loading={loadingPlansRegions}
          />
          {parts[1] ? (
            <DocsArticleContent html={renderDocHtml(parts[1])} />
          ) : null}
          <DocsAttachments files={article.files} />
          <DocsArticleNav
            categorySlug={categorySlug!}
            prev={articleNav?.prev ?? null}
            next={articleNav?.next ?? null}
          />
        </div>
      </div>
    );
  };

  const renderPlansRegionsArticle = (
    article: DocumentationArticleWithFiles,
  ) => {
    return (
      <div className="space-y-8">
        <DocsPageHeader
          crumbs={articleBreadcrumbs(article)}
          title={article.title}
          subtitle={article.summary}
          meta={<DocsArticleMeta article={article} />}
        />
        <div className="min-w-0 space-y-6">
          <DocsArticleContent html={renderDocHtml(article.content)} />

          <section className="space-y-3">
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15">
                  <Cpu className="h-4 w-4 text-primary" />
                </span>
                <h2 className="text-lg font-semibold">Plan tiers</h2>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Available VPS plans configured by your administrator.
              </p>
            </div>
            <DocsPlanGroups
              groups={groupedPlans}
              resolveLabel={getCategoryLabel}
              loading={loadingPlansRegions}
            />
          </section>

          <section className="space-y-3">
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/15">
                  <Globe className="h-4 w-4 text-primary" />
                </span>
                <h2 className="text-lg font-semibold">Regions</h2>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Available data center locations.
              </p>
            </div>

            {loadingPlansRegions ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-16 rounded-lg border border-border/40 bg-card/30"
                  />
                ))}
              </div>
            ) : publicRegions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border/60 bg-card/30 py-8 text-center text-sm text-muted-foreground">
                No regions are currently configured.
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {publicRegions.map((region) => {
                  const label = region.displayLabel || region.label;
                  const country =
                    region.displayCountry ||
                    region.country?.toUpperCase() ||
                    "";
                  return (
                    <div
                      key={region.id}
                      className="flex items-center gap-3 rounded-lg border border-border/60 border-l-2 border-l-primary/40 bg-card p-4"
                    >
                      <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {country}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <DocsAttachments files={article.files} />
          <DocsArticleNav
            categorySlug={categorySlug!}
            prev={articleNav?.prev ?? null}
            next={articleNav?.next ?? null}
          />
        </div>
      </div>
    );
  };

  // Belt-and-braces: never render an article whose category is product-hidden,
  // even if it was fetched before the statuses resolved (the API also 404s it).
  const hiddenArticle =
    !!selectedArticle &&
    !statusesLoading &&
    !!selectedArticle.category &&
    !isCategoryVisible(selectedArticle.category);

  const content = isLoading ? (
    <DocsLoading />
  ) : error ? (
    <DocsPageError message={error} />
  ) : isLoadingArticle ? (
    <DocsLoading />
  ) : articleNotFound || hiddenArticle ? (
    <DocsArticleNotFound onBack={() => handleNavigate("/docs")} />
  ) : selectedArticle && articleSlug === "plans-regions" ? (
    renderPlansRegionsArticle(selectedArticle)
  ) : selectedArticle && articleSlug === "creating-your-first-vps" ? (
    renderCreatingVpsArticle(selectedArticle)
  ) : selectedArticle ? (
    renderArticle(selectedArticle)
  ) : currentCategory ? (
    renderCategoryView(currentCategory)
  ) : (
    renderIndex()
  );

  return (
    <DocsShell
      onOpenSearch={() => setSearchOpen(true)}
      sidebar={
        <DocsSidebar
          categories={visibleCategories}
          categorySlug={categorySlug}
          articleSlug={articleSlug}
          onNavigate={handleNavigate}
        />
      }
      toc={
        selectedArticle && articleHeadings.length > 1 ? (
          <DocsToc headings={articleHeadings} />
        ) : null
      }
    >
      <div className="mx-auto w-full max-w-4xl">
        {content}
      </div>

      <DocsSearchCommand
        categories={visibleCategories}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onNavigate={handleNavigate}
      />
    </DocsShell>
  );
}
