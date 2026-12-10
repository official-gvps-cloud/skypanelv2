import { Search } from "lucide-react";

import { cn } from "@/lib/utils";

interface BlogSearchTriggerProps {
  onClick: () => void;
  /** Compact variant for the topbar; default is the wide index field. */
  size?: "default" | "compact";
  className?: string;
}

/**
 * A button styled to look like a search input that opens the ⌘K command
 * palette. Mirrors DocsSearchTrigger so the blog topbar has the exact same
 * search surface as docs — single consistent ⌘K pattern across surfaces.
 * All colors come from theme tokens.
 */
export function BlogSearchTrigger({
  onClick,
  size = "default",
  className,
}: BlogSearchTriggerProps) {
  const compact = size === "compact";
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group flex w-full items-center gap-2 rounded-md border border-border bg-muted/60 text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        compact ? "h-8 px-2.5 text-xs" : "h-10 px-3 text-sm",
        className,
      )}
    >
      <Search
        className={cn(
          "shrink-0 text-muted-foreground group-hover:text-primary",
          compact ? "h-3.5 w-3.5" : "h-4 w-4",
        )}
        aria-hidden="true"
      />
      <span className="flex-1 truncate text-left">Search articles…</span>
      <kbd
        className={cn(
          "hidden shrink-0 items-center gap-0.5 rounded border border-border bg-background px-1.5 text-muted-foreground sm:inline-flex",
          compact ? "text-[10px]" : "text-[11px]",
        )}
        aria-hidden="true"
      >
        ⌘K
      </kbd>
    </button>
  );
}
