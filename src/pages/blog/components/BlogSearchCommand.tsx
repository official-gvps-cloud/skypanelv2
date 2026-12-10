import { FileText } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

import {
  buildPostUrl,
  type BlogPostSummary,
} from "../lib/blogContent";

interface BlogSearchCommandProps {
  posts: BlogPostSummary[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (path: string) => void;
}

/**
 * ⌘K command-palette search for the blog surface. Mirrors DocsSearchCommand:
 * cmdk handles fuzzy matching, keyboard nav, and Enter-to-select. A rich
 * `value` per item lets the matcher consider title, category, excerpt, tags,
 * and author together. Selecting a post navigates to /blog/:year/:slug.
 *
 * Data scope: searches the posts already fetched for the palette (a one-shot
 * `?limit=50` fetch in Blog.tsx/BlogPost.tsx). Same client-side scope as docs.
 */
export function BlogSearchCommand({
  posts,
  open,
  onOpenChange,
  onNavigate,
}: BlogSearchCommandProps) {
  const handleSelect = (post: BlogPostSummary) => {
    onNavigate(buildPostUrl(post));
    onOpenChange(false);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} variant="clean">
      <CommandInput placeholder="Search articles…" />
      <CommandList>
        <CommandEmpty>
          <span className="text-sm text-muted-foreground">
            No matching articles found.
          </span>
        </CommandEmpty>

        {posts.length > 0 ? (
          <CommandGroup heading="Articles">
            {posts.map((post) => {
              const searchValue = [
                post.title,
                post.category_name ?? "",
                post.excerpt ?? "",
                (post.tags ?? []).map((t) => t.name).join(" "),
                post.author_name ?? "",
              ].join(" ");
              return (
                <CommandItem
                  key={post.id}
                  value={searchValue}
                  onSelect={() => handleSelect(post)}
                  className="flex items-start gap-2.5"
                >
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">
                      {post.title}
                    </span>
                    {post.excerpt ? (
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {post.excerpt}
                      </span>
                    ) : null}
                  </span>
                  {post.category_name ? (
                    <Badge variant="outline" size="xs" className="mt-0.5 shrink-0">
                      {post.category_name}
                    </Badge>
                  ) : null}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
