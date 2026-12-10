import { useMemo } from "react";
import { FileText, type LucideIcon } from "lucide-react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

import { getCategoryIcon } from "../lib/docsShared";
import type { DocumentationCategoryWithArticles } from "@/types/documentation";

interface DocsSearchCommandProps {
  categories: DocumentationCategoryWithArticles[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (path: string) => void;
}

/**
 * ⌘K command-palette search for the documentation surface.
 *
 * Searches client-side across category names/descriptions and article
 * titles/summaries (the data already fetched for the docs index). Results are
 * grouped by category; cmdk handles fuzzy matching, keyboard nav, and Enter to
 * select. We pass a rich `value` per item so cmdk's matcher considers the
 * article title, category name, and summary together.
 */
export function DocsSearchCommand({
  categories,
  open,
  onOpenChange,
  onNavigate,
}: DocsSearchCommandProps) {
  const groups = useMemo(
    () =>
      categories
        .map((cat) => ({
          category: cat,
          Icon: getCategoryIcon(cat.icon) as LucideIcon,
          articles: cat.articles || [],
        }))
        .filter((group) => group.articles.length > 0),
    [categories],
  );

  const handleSelect = (path: string) => {
    onNavigate(path);
    onOpenChange(false);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} variant="clean">
      <CommandInput placeholder="Search documentation..." />
      <CommandList>
        <CommandEmpty>
          <span className="text-sm text-muted-foreground">
            No matching docs found.
          </span>
        </CommandEmpty>

        {groups.map(({ category, Icon, articles }) => (
          <CommandGroup key={category.id} heading={category.name}>
            {articles.map((article) => {
              const path = `/docs/${category.slug}/${article.slug}`;
              const searchValue = [
                article.title,
                category.name,
                article.summary || "",
              ].join(" ");
              return (
                <CommandItem
                  key={article.id}
                  value={searchValue}
                  onSelect={() => handleSelect(path)}
                  className="flex items-start gap-2.5"
                >
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">
                      {article.title}
                    </span>
                    {article.summary ? (
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {article.summary}
                      </span>
                    ) : null}
                  </span>
                  <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
