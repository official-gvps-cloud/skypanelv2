import DOMPurify from "dompurify";

export interface BlogTag {
  id: string;
  name: string;
  slug: string;
}

export interface BlogPostSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  cover_image_url: string | null;
  published_at: string | null;
  published_year: number | null;
  category_name: string | null;
  category_slug: string | null;
  author_name: string | null;
  tags: BlogTag[];
}

export interface BlogPost extends BlogPostSummary {
  content: string;
  meta_title: string | null;
  meta_description: string | null;
}

export interface BlogCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  post_count: number;
}

export interface BlogTagWithCount {
  id: string;
  name: string;
  slug: string;
  post_count: number;
}

export interface BlogHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface PaginationInfo {
  currentPage: number;
  totalItems: number;
  itemsPerPage: number;
}

/** Strip HTML tags from a fragment, collapsing to plain text. */
function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ");
}

/** Slugify a heading's text into a URL-safe anchor id (parity with docs). */
export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/**
 * Inject `id` attributes on h2/h3 that don't already have one, so the
 * Scrollspy table-of-contents can anchor them. Headings whose text can't be
 * slugified (empty / all non-ASCII) are left untouched.
 */
export function injectHeadingIds(html: string): string {
  return html.replace(/<h([23])([^>]*)>([\s\S]*?)<\/h\1>/gi, (match, level: string, attrs: string, inner: string) => {
    // Don't clobber an id the authoring side (TipTap) already set.
    if (/\bid\s*=/.test(attrs)) return match;
    const id = slugifyHeading(stripTags(inner).trim());
    if (!id) return match;
    return `<h${level} id="${id}"${attrs}>${inner}</h${level}>`;
  });
}

/**
 * Hosts allowed for blog `<iframe src>` embeds (YouTube / Vimeo only).
 * Checked after DOMPurify so admin-authored content cannot embed arbitrary origins.
 */
export const BLOG_IFRAME_ALLOWED_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "player.vimeo.com",
  "vimeo.com",
]);

/** True when `src` is https:// to an allowlisted embed host. */
export function isAllowedBlogIframeSrc(src: string): boolean {
  try {
    const url = new URL(src.trim());
    if (url.protocol !== "https:") return false;
    return BLOG_IFRAME_ALLOWED_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Remove `<iframe>` elements whose `src` is not https to an allowlisted host.
 * Pure string transform — works in Node (vitest) and the browser after DOMPurify.
 * Does not touch `<img>` or other tags.
 */
export function filterBlogIframes(html: string): string {
  if (!html || !/<iframe\b/i.test(html)) return html;
  // Self-closing first, then paired tags (TipTap emits paired iframes).
  return html.replace(
    /<iframe\b[^>]*\/\s*>|<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi,
    (match) => {
      const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match);
      const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim();
      if (!src || !isAllowedBlogIframeSrc(src)) return "";
      return match;
    },
  );
}

/**
 * Inject heading ids, then sanitize with the blog content policy, then strip
 * iframes that are not https embeds from YouTube/Vimeo. The `"id"` in ADD_ATTR
 * is mandatory — DOMPurify strips attribute ids by default, which would
 * silently break the TOC anchors.
 */
export function renderBlogHtml(raw: string | null | undefined): string {
  const withIds = injectHeadingIds(raw ?? "");
  const sanitized = DOMPurify.sanitize(withIds, {
    ADD_TAGS: ["img", "iframe"],
    ADD_ATTR: ["loading", "src", "alt", "width", "height", "allow", "allowfullscreen", "frameborder", "id"],
  });
  return filterBlogIframes(String(sanitized));
}

/**
 * Extract h2/h3 headings from already-rendered (id-injected + sanitized) HTML.
 * Ids are re-derived from text so they match the injected ones exactly.
 */
export function extractHeadings(html: string): BlogHeading[] {
  const headings: BlogHeading[] = [];
  const re = /<h([23])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const level = Number(match[1]) as 2 | 3;
    const text = stripTags(match[2]).trim();
    const id = slugifyHeading(text);
    if (!text || !id) continue;
    headings.push({ id, text, level });
  }
  return headings;
}

/** Estimate reading time at ~200 wpm, same heuristic as the old detail page. */
export function estimateReadingMinutes(html: string): number {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return 1;
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/** Format an ISO date; returns null for empty/invalid input. */
export function formatBlogDate(
  iso: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { year: "numeric", month: "long", day: "numeric" },
): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", options);
}

/** Build `/blog/:year/:slug` for a summary, falling back to the current year. */
export function buildPostUrl(post: { published_year: number | null; slug: string }): string {
  const year = post.published_year ?? new Date().getFullYear();
  return `/blog/${year}/${post.slug}`;
}
