import { Hash } from "lucide-react";

import { Scrollspy } from "@/components/shared/scrollspy";
import { cn } from "@/lib/utils";

import type { BlogHeading } from "../lib/blogContent";

interface ArticleTocProps {
  headings: BlogHeading[];
  className?: string;
}

/**
 * Right-rail "On this page" index, built on ReUI Scrollspy — mirrors DocsToc.
 * The Scrollspy wrapper watches scroll, highlights the in-view section
 * (data-active), smooth-scrolls on click, and syncs the URL hash. Heading ids
 * are injected upstream by lib/blogContent.ts (renderBlogHtml) and re-derived
 * by extractHeadings so the anchors match the DOM exactly.
 */
export function ArticleToc({ headings, className }: ArticleTocProps) {
  if (!headings || headings.length === 0) return null;

  // Floating topbar --topbar-height at lg (5.75rem = 92px) + breathing room.
  // ArticleToc also mounts in the xl:hidden inline mobile TOC (BlogPost.tsx),
  // where the constant runs a few px late — safe direction: never marks a
  // heading active while still under the card.
  const scrollOffset = 100;

  return (
    <Scrollspy
      offset={scrollOffset}
      smooth
      history
      className={className}
      dataAttribute="scrollspy"
    >
      <div className="rounded-lg border border-border/60 bg-card/40 p-3">
        <h4 className="mb-2 flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <Hash className="h-3 w-3" />
          On this page
        </h4>
        <nav className="max-h-[calc(100vh-10rem)] space-y-0.5 overflow-y-auto pr-1">
          {headings.map((h) => (
            <a
              key={h.id}
              href={`#${h.id}`}
              data-scrollspy-anchor={h.id}
              className={cn(
                "block rounded-md px-2 py-1 text-[13px] leading-snug text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground data-[active=true]:bg-accent data-[active=true]:font-medium data-[active=true]:text-primary",
                h.level === 3 && "pl-4",
              )}
            >
              {h.text}
            </a>
          ))}
        </nav>
      </div>
    </Scrollspy>
  );
}
