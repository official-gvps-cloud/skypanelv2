import { Scrollspy } from "@/components/shared/scrollspy";
import { Hash } from "lucide-react";

import { cn } from "@/lib/utils";
import type { DocHeading } from "../lib/docsContent";

interface DocsTocProps {
  headings: DocHeading[];
  className?: string;
}

/**
 * Right-rail "On this page" index, built on ReUI Scrollspy.
 *
 * The Scrollspy wrapper watches document scroll, highlights the anchor whose
 * section is currently in view (data-active), smooth-scrolls on click, and
 * syncs the URL hash. `renderDocHtml` injects ids on every article heading —
 * those ids are the scroll targets. Offset ≈ floating topbar height
 * (--topbar-height) + breathing room so headings aren't marked active while
 * still under the sticky header card.
 */
export function DocsToc({ headings, className }: DocsTocProps) {
  if (!headings || headings.length === 0) return null;

  // Floating topbar --topbar-height at lg (5.75rem = 92px) + breathing room.
  // DocsToc only renders in DocsShell's xl:block rail, so the lg value is
  // always live.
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