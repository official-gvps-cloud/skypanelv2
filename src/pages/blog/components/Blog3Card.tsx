// Adapted from @7ovr/blog-3 (https://7ovr.com/r/blog-3.json)
// Grid card for the /blog list page — the blog-3 image-top card with
// grayscale→color hover, category badge, title link, excerpt, and an
// author-avatar footer. Wired to the BlogPostSummary shape; omits the
// demo's readTime overlay since the summary type carries no reading-time
// field.

import { Link } from "react-router-dom";
import { FileText } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import type { BlogPostSummary } from "../lib/blogContent";
import { buildPostUrl, formatBlogDate } from "../lib/blogContent";

export interface Blog3CardProps {
  post: BlogPostSummary;
}

function initialsFromName(name: string | null): string {
  if (!name) return "GV";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "GV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Blog3Card({ post }: Blog3CardProps) {
  const url = buildPostUrl(post);
  const date = formatBlogDate(post.published_at, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const author = post.author_name ?? "GVPS.Cloud";

  return (
    <Card className="group flex h-full flex-col overflow-hidden p-0 transition-shadow hover:shadow-md border-l-2 border-l-primary/40">
      <div className="relative aspect-video overflow-hidden bg-muted">
        {post.cover_image_url ? (
          <img
            src={post.cover_image_url}
            alt={post.title}
            loading="lazy"
            className="size-full object-cover grayscale transition-all duration-300 group-hover:grayscale-0"
          />
        ) : (
          <div className="flex size-full items-center justify-center bg-muted/40">
            <FileText className="h-10 w-10 text-muted-foreground/30" />
          </div>
        )}
      </div>
      <CardHeader className="gap-2 px-5 pt-5">
        {post.category_name ? (
          <Badge variant="secondary" className="w-fit">
            {post.category_name}
          </Badge>
        ) : null}
        <CardTitle className="text-lg leading-snug">
          <Link
            to={url}
            className="transition-colors group-hover:text-primary"
          >
            {post.title}
          </Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 px-5">
        {post.excerpt ? (
          <p className="line-clamp-2 text-sm text-muted-foreground">
            {post.excerpt}
          </p>
        ) : null}
      </CardContent>
      <CardFooter className="items-center gap-3 px-5 pb-5">
        <Avatar className="size-8 border border-border">
          <AvatarFallback className="text-xs">
            {initialsFromName(post.author_name)}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 text-xs">
          <p className="truncate font-medium text-foreground">{author}</p>
          <p className="text-muted-foreground">{date ?? ""}</p>
        </div>
      </CardFooter>
    </Card>
  );
}

export default Blog3Card;
