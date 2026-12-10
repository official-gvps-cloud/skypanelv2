// Adapted from @7ovr/blog-3 (https://7ovr.com/r/blog-3.json)
// Featured post for the /blog list page — the two-column blog-3 card
// (cover image left, content right) with grayscale→color hover, category
// badge, title, excerpt, author avatar, and a "Read Article" CTA. Wired to
// the BlogPostSummary shape; omits the demo's readTime overlay since the
// summary type carries no reading-time field.

import { Link } from "react-router-dom";
import { FileText } from "lucide-react";
import { RiArrowRightLine } from "@remixicon/react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import type { BlogPostSummary } from "../lib/blogContent";
import { buildPostUrl, formatBlogDate } from "../lib/blogContent";

export interface Blog3FeaturedProps {
  post: BlogPostSummary;
}

/** "Lena Park" → "LP"; "GVPS" → "GV"; anything unparsable → "GV". */
function initialsFromName(name: string | null): string {
  if (!name) return "GV";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Blog3Featured({ post }: Blog3FeaturedProps) {
  const url = buildPostUrl(post);
  const date = formatBlogDate(post.published_at, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const author = post.author_name ?? "GVPS.Cloud";

  return (
    <Card className="group mb-10 overflow-hidden p-0 md:grid md:grid-cols-2 border-l-2 border-l-primary/40">
      <div className="relative aspect-video overflow-hidden bg-muted md:aspect-auto md:h-full">
        {post.cover_image_url ? (
          <img
            src={post.cover_image_url}
            alt={post.title}
            className="size-full object-cover grayscale transition-all duration-300 group-hover:grayscale-0"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-muted/40">
            <FileText className="h-12 w-12 text-muted-foreground/30" />
          </div>
        )}
      </div>
      <div className="flex flex-col justify-center gap-4 p-6 sm:p-8">
        {post.category_name ? (
          <Badge className="w-fit">{post.category_name}</Badge>
        ) : null}
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          <Link
            to={url}
            className="transition-colors group-hover:text-primary"
          >
            {post.title}
          </Link>
        </h2>
        {post.excerpt ? (
          <p className="line-clamp-3 text-muted-foreground">{post.excerpt}</p>
        ) : null}
        <div className="flex items-center gap-3">
          <Avatar className="size-9 border border-border">
            <AvatarFallback>{initialsFromName(post.author_name)}</AvatarFallback>
          </Avatar>
          <div className="text-sm">
            <p className="font-medium">{author}</p>
            <p className="text-muted-foreground">{date ?? ""}</p>
          </div>
        </div>
        <div>
          <Button asChild>
            <Link to={url}>
              Read Article
              <RiArrowRightLine data-icon="inline-end" />
            </Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default Blog3Featured;
