import type { ReactNode } from "react";

import MarketingFooter from "@/components/MarketingFooter";
import { SiteTopBar } from "@/components/site/SiteTopBar";

import { BlogSearchTrigger } from "./components/BlogSearchTrigger";

interface BlogShellProps {
  /** List-page LEFT rail (categories + tags). Detail pages omit this. */
  sidebar?: ReactNode;
  /** Detail-page RIGHT rail (TOC + widgets). List pages omit this. */
  toc?: ReactNode;
  children: ReactNode;
  /** Opens the ⌘K search palette from the topbar. Required by BlogTopBar. */
  onOpenSearch: () => void;
  /** Sticky offset top for sidebar/TOC. Defaults to the floating top-bar height. */
  stickyTopVar?: string;
}

/**
 * Adaptive sticky-in-flow shell for the public blog, mirroring DocsShell.
 * Both rails are optional so the same shell serves the list page (single
 * column in v2 — the sidebar is gone) and the detail page (toc only).
 * Sticky (not fixed) so the footer is never covered. No Sheet in v2 — the
 * list page renders all facets inline as chips.
 */
export function BlogShell({
  sidebar,
  toc,
  children,
  onOpenSearch,
  stickyTopVar = "calc(var(--announcement-banner-height, 0px) + var(--topbar-height, 5rem))",
}: BlogShellProps) {
  // Grid template derives from which rails are present:
  //  - sidebar only (future): two columns at lg
  //  - toc only (detail): two columns at xl (content + 14rem rail)
  //  - both: full three-column docs layout at xl
  //  - neither (list v2): single constrained column
  const gridClass = sidebar && toc
    ? "lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)_14rem]"
    : sidebar
      ? "lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]"
      : toc
        ? "xl:grid xl:grid-cols-[minmax(0,1fr)_14rem]"
        : "";

  const innerClass = sidebar || toc
    ? "mx-auto w-full max-w-[90rem] flex-1 px-4 sm:px-6"
    : "mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6";

  return (
    <div className="storefront flex min-h-screen flex-col bg-background text-foreground">
      <SiteTopBar
        onOpenSearch={onOpenSearch}
        searchSlot={
          <BlogSearchTrigger
            size="compact"
            onClick={onOpenSearch}
            className="max-w-md"
          />
        }
      />

      <div className={innerClass}>
        <div className={gridClass}>
          {sidebar ? (
            <aside
              className="hidden lg:block"
              style={{
                position: "sticky",
                top: stickyTopVar,
                maxHeight:
                  "calc(100vh - var(--announcement-banner-height, 0px) - var(--topbar-height, 5rem))",
                alignSelf: "start",
              }}
            >
              <div className="overflow-y-auto py-6 pr-4 lg:h-[calc(100vh-var(--announcement-banner-height,0px)-var(--topbar-height,5rem))]">
                {sidebar}
              </div>
            </aside>
          ) : null}

          <main className="min-w-0 py-6 xl:pr-8">{children}</main>

          {toc ? (
            <aside
              className="hidden xl:block"
              style={{
                position: "sticky",
                top: stickyTopVar,
                maxHeight:
                  "calc(100vh - var(--announcement-banner-height, 0px) - var(--topbar-height, 5rem))",
                alignSelf: "start",
              }}
            >
              <div className="overflow-y-auto py-6 pl-4 lg:h-[calc(100vh-var(--announcement-banner-height,0px)-var(--topbar-height,5rem))]">
                {toc}
              </div>
            </aside>
          ) : null}
        </div>
      </div>

      <MarketingFooter />
    </div>
  );
}
