import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { FileText } from "lucide-react";
import { RiBookmarkLine } from "@remixicon/react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import Pagination from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/skeleton";
import { IconStack } from "@/components/shared/icon-stack";
import { cn } from "@/lib/utils";
import { BRAND_NAME } from "@/lib/brand";

import { BlogSearchCommand } from "./components/BlogSearchCommand";
import { Blog3Card } from "./components/Blog3Card";
import { Blog3Featured } from "./components/Blog3Featured";
import { BlogShell } from "./BlogShell";
import type {
  BlogCategory,
  BlogPostSummary,
  BlogTagWithCount,
  PaginationInfo,
} from "./lib/blogContent";

/**
 * Public blog LIST page (/blog). blog-3 layout: minimal header (badge +
 * headline + subtitle) → two-column featured card → combined category/tag
 * filter pills → 3-column card grid → pagination. Search lives in the
 * topbar as a ⌘K command palette (BlogSearchCommand). The palette searches
 * a one-shot ?limit=50 fetch; the grid stays on the paginated ?limit=9
 * fetch. Deep-link ?category=/?tag=/?search=/?page= still honored.
 */
const MAX_TOPIC_LINKS = 10;

const GRID_CLASS = "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3";

export default function Blog() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [posts, setPosts] = useState<BlogPostSummary[]>([]);
  const [palettePosts, setPalettePosts] = useState<BlogPostSummary[]>([]);
  const [categories, setCategories] = useState<BlogCategory[]>([]);
  const [tags, setTags] = useState<BlogTagWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [pagination, setPagination] = useState<PaginationInfo>({
    currentPage: 1,
    totalItems: 0,
    itemsPerPage: 9,
  });

  const currentPage = parseInt(searchParams.get("page") || "1", 10);
  const categorySlug = searchParams.get("category") || "";
  const tagSlug = searchParams.get("tag") || "";
  const searchQuery = searchParams.get("search") || "";

  const updateParams = useCallback(
    (updates: Record<string, string>) => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(updates)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      });
    },
    [setSearchParams],
  );

  // ⌘K / Ctrl+K opens the search palette.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Close the palette on route change (mirrors docs).
  useEffect(() => {
    setSearchOpen(false);
  }, [location.pathname]);

  const fetchPosts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: currentPage.toString(),
        limit: "9",
      });
      if (categorySlug) params.set("category", categorySlug);
      if (tagSlug) params.set("tag", tagSlug);
      if (searchQuery) params.set("search", searchQuery);

      const res = await fetch(`/api/blog/posts?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch");
      const data = await res.json();
      setPosts(data.posts || []);
      setPagination(
        data.pagination || { currentPage: 1, totalItems: 0, itemsPerPage: 9 },
      );
    } catch {
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }, [currentPage, categorySlug, tagSlug, searchQuery]);

  // One-shot wider fetch for the ⌘K palette (client-side fuzzy match).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/blog/posts?limit=50&page=1");
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setPalettePosts(data.posts || []);
      } catch {
        /* palette data is optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchFacets = useCallback(async () => {
    try {
      const [catRes, tagRes] = await Promise.all([
        fetch("/api/blog/categories"),
        fetch("/api/blog/tags"),
      ]);
      if (catRes.ok) {
        const catData = await catRes.json();
        setCategories(catData.categories || []);
      }
      if (tagRes.ok) {
        const tagData = await tagRes.json();
        setTags(tagData.tags || []);
      }
    } catch {
      /* facets are optional — don't block the grid */
    }
  }, []);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  useEffect(() => {
    fetchFacets();
  }, [fetchFacets]);

  useEffect(() => {
    document.title = "Blog";
  }, []);

  const hasFilters = Boolean(searchQuery || categorySlug || tagSlug);
  const hero = posts.length > 0 ? posts[0] : null;
  const rest = posts.slice(1);

  // Topic nav for the blog-3 filter pills: a slice of categories first,
  // then tags up to MAX_TOPIC_LINKS total (parity with the old BlogHero).
  const topicCats = categories.slice(0, 6);
  const topicTags = tags.slice(0, MAX_TOPIC_LINKS - topicCats.length);
  const noFilter = !categorySlug && !tagSlug;

  const pillClass = (active: boolean) =>
    cn(
      "rounded-[0.5rem] border px-4 py-1.5 text-sm font-medium transition-colors",
      active
        ? "border-primary bg-primary text-primary-foreground"
        : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
    );

  const gridLoading = loading && rest.length === 0;

  return (
    <BlogShell onOpenSearch={() => setSearchOpen(true)}>
      {/* blog-3 minimal header (replaces the branded BlogHero band) */}
      <section className="mb-10 mt-6 flex flex-col gap-3">
        <Badge variant="secondary" className="w-fit">
          <RiBookmarkLine data-icon="inline-start" />
          Insights
        </Badge>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Stories from the team building {BRAND_NAME}
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          Insights, tutorials, and product updates from the team — covering VPS
          hosting, security, infrastructure, and everything we ship.
        </p>
      </section>

      {/* Featured (blog-3 two-column card) */}
      {hero ? <Blog3Featured post={hero} /> : null}

      {/* Combined category + tag filter pills (URL-driven) */}
      {topicCats.length + topicTags.length > 0 ? (
        <nav
          aria-label="Filter by topic"
          className="mb-8 mt-2 flex flex-wrap gap-2"
        >
          <Link to="/blog" className={pillClass(noFilter)} aria-pressed={noFilter}>
            All
          </Link>
          {topicCats.map((cat) => (
            <Link
              key={cat.id}
              to={`/blog?category=${encodeURIComponent(cat.slug)}`}
              className={pillClass(categorySlug === cat.slug)}
              aria-pressed={categorySlug === cat.slug}
            >
              {cat.name}
            </Link>
          ))}
          {topicTags.map((tag) => (
            <Link
              key={tag.id}
              to={`/blog?tag=${encodeURIComponent(tag.slug)}`}
              className={pillClass(tagSlug === tag.slug)}
              aria-pressed={tagSlug === tag.slug}
            >
              {tag.name}
            </Link>
          ))}
        </nav>
      ) : null}

      {/* Grid */}
      {gridLoading ? (
        <div className={GRID_CLASS}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-[0.625rem] border border-border bg-card"
            >
              <Skeleton className="aspect-video rounded-none border-b border-border" />
              <div className="space-y-3 p-5">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : rest.length === 0 ? (
        <div className="flex flex-col items-center rounded-[0.625rem] border border-dashed border-border bg-card/30 px-6 py-20 text-center">
          <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
            <FileText className="size-5 text-primary" />
          </IconStack>
          <h3 className="text-lg font-semibold tracking-tight">No posts found</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {hasFilters
              ? "Try a different topic or search term."
              : "Check back soon for new content."}
          </p>
          {hasFilters ? (
            <Button
              variant="outline"
              className="mt-4"
              onClick={() => setSearchParams({})}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : (
        <div className={GRID_CLASS}>
          {rest.map((post) => (
            <Blog3Card key={post.id} post={post} />
          ))}
        </div>
      )}

      {pagination.totalItems > pagination.itemsPerPage ? (
        <div className="mt-10 flex justify-center">
          <Pagination
            currentPage={pagination.currentPage}
            totalItems={pagination.totalItems}
            itemsPerPage={pagination.itemsPerPage}
            onPageChange={(p) => updateParams({ page: p.toString() })}
            showItemsPerPage={false}
          />
        </div>
      ) : null}

      {/* Quiet full-width link back to docs, keeps the page from ending on the grid */}
      <div className="mt-10 flex justify-center pt-2">
        <Link
          to="/docs"
          className="text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          Looking for documentation? Browse the docs →
        </Link>
      </div>

      <BlogSearchCommand
        posts={palettePosts}
        open={searchOpen}
        onOpenChange={setSearchOpen}
        onNavigate={(path) => navigate(path)}
      />
    </BlogShell>
  );
}
