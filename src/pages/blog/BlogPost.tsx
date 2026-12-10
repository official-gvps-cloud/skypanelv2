import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Calendar, Clock, FileText, Loader2, User } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";

import { ArticleContent } from "./components/ArticleContent";
import { ArticleToc } from "./components/ArticleToc";
import { ArticleWidgets } from "./components/ArticleWidgets";
import { BlogSearchCommand } from "./components/BlogSearchCommand";
import { BlogPageHeader } from "./components/BlogPageHeader";
import { BlogShell } from "./BlogShell";
import {
  estimateReadingMinutes,
  extractHeadings,
  formatBlogDate,
  renderBlogHtml,
  type BlogPost,
  type BlogPostSummary,
} from "./lib/blogContent";

/**
 * Public blog DETAIL page (/blog/:year/:slug). Owns the post + recent-posts +
 * palette fetch, computes the heading→TOC pipeline (render → extract, memoized
 * so the TOC anchor ids match the rendered DOM exactly), and composes
 * BlogShell. The topbar ⌘K search palette (BlogSearchCommand) is wired here the
 * same way as the list page. Client-side document.title / meta-description
 * mutation is preserved — the server OG pipeline only covers crawlers/first
 * load, so SPA navigation still needs it.
 */
export default function BlogPost() {
  const { year, slug } = useParams<{ year: string; slug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [post, setPost] = useState<BlogPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [recentPosts, setRecentPosts] = useState<BlogPostSummary[]>([]);
  const [palettePosts, setPalettePosts] = useState<BlogPostSummary[]>([]);
  const [linkCopied, setLinkCopied] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const openSearch = () => setSearchOpen(true);

  // ⌘K / Ctrl+K opens the search palette (mirrors docs + the list page).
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

  // Close the palette on route change.
  useEffect(() => {
    setSearchOpen(false);
  }, [location.pathname]);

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

  // Main fetch + client-side SEO meta mutation (preserved from the old page).
  useEffect(() => {
    if (!year || !slug) return;
    setLoading(true);
    setNotFound(false);
    fetch(`/api/blog/posts/${year}/${slug}`)
      .then((res) => {
        if (res.status === 404) {
          setNotFound(true);
          return null;
        }
        if (!res.ok) throw new Error("Failed to fetch");
        return res.json();
      })
      .then((data) => {
        if (data?.post) {
          setPost(data.post);
          const metaTitle = data.post.meta_title || `${data.post.title} — Blog`;
          document.title = metaTitle;
          const metaDesc = data.post.meta_description || data.post.excerpt || "";
          let metaTag = document.querySelector('meta[name="description"]');
          if (!metaTag) {
            metaTag = document.createElement("meta");
            metaTag.setAttribute("name", "description");
            document.head.appendChild(metaTag);
          }
          metaTag.setAttribute("content", metaDesc);
        }
      })
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [year, slug]);

  // Recent posts (sidebar widget).
  useEffect(() => {
    if (!post?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/blog/posts?limit=8&page=1");
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const list: BlogPostSummary[] = (data.posts || []).filter(
          (p: BlogPostSummary) => p.id !== post.id,
        );
        setRecentPosts(list.slice(0, 5));
      } catch {
        /* recent-posts widget is optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [post?.id]);

  // --- Heading → TOC pipeline (correctness-critical ordering) ---
  // These hooks MUST run on every render (unconditionally), so they sit above
  // the loading/not-found early returns. extractHeadings runs on the id-injected
  // + sanitized HTML so anchor ids match the DOM the Scrollspy targets.
  const renderedHtml = useMemo(
    () => (post ? renderBlogHtml(post.content) : ""),
    [post?.content],
  );
  const headings = useMemo(() => extractHeadings(renderedHtml), [renderedHtml]);

  if (loading) {
    return (
      <BlogShell onOpenSearch={openSearch}>
        <div className="flex justify-center py-32">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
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

  if (notFound || !post) {
    return (
      <BlogShell onOpenSearch={openSearch}>
        <div className="flex justify-center py-32">
          <div className="flex max-w-md flex-col items-center rounded-xl border border-dashed border-border bg-card/30 px-8 py-10 text-center">
            <IconStack aria-hidden="true" className="mb-4 h-24 w-22 text-primary">
              <FileText className="size-5 text-primary" />
            </IconStack>
            <h2 className="text-xl font-semibold tracking-tight">Post not found</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              The blog post you&apos;re looking for doesn&apos;t exist.
            </p>
            <Button variant="outline" className="mt-6" asChild>
              <Link to="/blog">Back to Blog</Link>
            </Button>
          </div>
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

  // (useMemo calls above — they must precede the early returns.)
  const readingMinutes = estimateReadingMinutes(post.content || "");
  const formattedDate = post.published_at
    ? formatBlogDate(post.published_at, { month: "long", day: "numeric", year: "numeric" })
    : null;
  const postYear = post.published_year ?? (year ? parseInt(year, 10) : new Date().getFullYear());
  const canonicalPath = `/blog/${postYear}/${post.slug}`;

  const copyPostLink = () => {
    const url = `${window.location.origin}${canonicalPath}`;
    void navigator.clipboard.writeText(url).then(() => {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    });
  };

  return (
    <BlogShell
      onOpenSearch={openSearch}
      toc={
        <>
          {headings.length > 1 ? <ArticleToc headings={headings} /> : null}
          <ArticleWidgets
            post={post}
            canonicalPath={canonicalPath}
            formattedDate={formattedDate}
            readingMinutes={readingMinutes}
            recentPosts={recentPosts}
            onCopyLink={copyPostLink}
            linkCopied={linkCopied}
          />
        </>
      }
    >
      <div className="space-y-8">
        <BlogPageHeader
          crumbs={[
            { label: "Home", to: "/" },
            { label: "Blog", to: "/blog" },
            {
              label: post.category_name ?? "Uncategorized",
              to: `/blog?category=${encodeURIComponent(post.category_slug ?? "")}`,
            },
            { label: post.title },
          ]}
          eyebrow={post.category_name ?? undefined}
          title={post.title}
          subtitle={post.excerpt ?? undefined}
          meta={
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              {post.author_name ? (
                <span className="flex items-center gap-1.5">
                  <User className="h-3.5 w-3.5 text-primary" />
                  {post.author_name}
                </span>
              ) : null}
              {formattedDate ? (
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-primary" />
                  {formattedDate}
                </span>
              ) : null}
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-primary" />
                {readingMinutes} min read
              </span>
              {post.tags?.map((t) => (
                <Badge key={t.id} variant="outline" size="xs">
                  {t.name}
                </Badge>
              ))}
            </div>
          }
        />

        {/* Magazine-open cover: full-width, rounded-2xl */}
        {post.cover_image_url ? (
          <div className="overflow-hidden rounded-2xl border border-border/60 bg-muted/40">
            <img
              src={post.cover_image_url}
              alt={post.title}
              className="aspect-[16/7] w-full object-cover md:aspect-[21/9]"
            />
          </div>
        ) : null}

        <ArticleContent html={renderedHtml} />

        {/* Inline mobile TOC; the right-rail TOC (xl:block) never co-mounts with this (xl:hidden) */}
        {headings.length > 1 ? (
          <div className="xl:hidden">
            <ArticleToc headings={headings} />
          </div>
        ) : null}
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
