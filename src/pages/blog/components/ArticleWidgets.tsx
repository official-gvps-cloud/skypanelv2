import { Link } from "react-router-dom";
import { ArrowLeft, FileText, Link2, User } from "lucide-react";

import { Button } from "@/components/ui/button";

import {
  buildPostUrl,
  type BlogPost,
  type BlogPostSummary,
} from "../lib/blogContent";

interface ArticleWidgetsProps {
  post: BlogPost;
  canonicalPath: string;
  formattedDate: string | null;
  readingMinutes: number;
  recentPosts: BlogPostSummary[];
  onCopyLink: () => void;
  linkCopied: boolean;
}

/**
 * Detail-page RIGHT rail (after the TOC): session/copy-link, author, and recent
 * posts. v3 drops the ReUI Frame wrappers (their --frame-* CSS-var dump read
 * as docs chrome) in favor of light, HomeRedesign-style panels — rounded-xl,
 * subtle border, card surface. Same content, calmer framing.
 */
export function ArticleWidgets({
  post,
  canonicalPath,
  formattedDate,
  readingMinutes,
  recentPosts,
  onCopyLink,
  linkCopied,
}: ArticleWidgetsProps) {
  const headerLabel =
    "flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground";

  return (
    <div className="space-y-4">
      {/* Session: back link, post meta, copy link */}
      <div className="rounded-xl border border-border/60 bg-card/60 p-4">
        <Button
          asChild
          variant="ghost"
          size="sm"
          className="-ml-2 mb-2 h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
        >
          <Link to="/blog">
            <ArrowLeft className="h-4 w-4" />
            Back to Blog
          </Link>
        </Button>

        <dl className="space-y-2 text-xs">
          <div className="flex flex-col gap-0.5 border-b border-border/60 pb-2">
            <dt className="text-[10px] uppercase tracking-wider text-muted-foreground/80">Path</dt>
            <dd className="break-all font-mono text-[11px] text-foreground/90">{canonicalPath}</dd>
          </div>
          {formattedDate ? (
            <div className="flex justify-between gap-2 border-b border-border/60 pb-2">
              <dt className="text-[10px] uppercase tracking-wider text-muted-foreground/80">Published</dt>
              <dd className="text-right text-foreground/90">{formattedDate}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <dt className="text-[10px] uppercase tracking-wider text-muted-foreground/80">Read</dt>
            <dd className="text-foreground/90">~{readingMinutes} min</dd>
          </div>
        </dl>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4 w-full gap-2"
          onClick={onCopyLink}
        >
          <Link2 className="h-3.5 w-3.5" />
          {linkCopied ? "Copied" : "Copy link"}
        </Button>
      </div>

      {/* Author */}
      {post.author_name ? (
        <div className="rounded-xl border border-border/60 bg-card/60 p-4">
          <h4 className={headerLabel + " mb-2"}>
            <User className="h-3 w-3" />
            Author
          </h4>
          <p className="text-sm font-semibold text-foreground">{post.author_name}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Posted under {post.category_name || "Blog"}.
          </p>
        </div>
      ) : null}

      {/* Recent */}
      {recentPosts.length > 0 ? (
        <div className="rounded-xl border border-border/60 bg-card/60 p-4">
          <h4 className={headerLabel + " mb-3"}>
            <FileText className="h-3 w-3" />
            Recent
          </h4>
          <ul className="space-y-3">
            {recentPosts.map((p) => {
              const d = p.published_at
                ? new Date(p.published_at).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })
                : null;
              return (
                <li key={p.id}>
                  <Link to={buildPostUrl(p)} className="group block">
                    <span className="line-clamp-2 text-xs font-medium leading-snug text-foreground transition-colors group-hover:text-primary">
                      {p.title}
                    </span>
                    {d ? (
                      <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {d}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
