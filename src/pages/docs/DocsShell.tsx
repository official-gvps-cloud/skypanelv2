import { useState, type ReactNode } from "react";

import MarketingFooter from "@/components/MarketingFooter";
import { SiteTopBar } from "@/components/site/SiteTopBar";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

import { DocsSearchTrigger } from "./components/DocsSearchTrigger";

interface DocsShellProps {
  sidebar: ReactNode;
  toc?: ReactNode;
  children: ReactNode;
  /** Opens the ⌘K search palette. Owned by the page (Documentation.tsx). */
  onOpenSearch: () => void;
  /** Sticky offset top for sidebar/TOC. Defaults to the floating top-bar height. */
  stickyTopVar?: string;
}

/**
 * Standalone documentation layout — NOT MarketingPageShell.
 *
 * Everything is in normal document flow (sticky, not fixed) so MarketingFooter
 * always renders below the content and is never covered by the sidebar. The
 * shadcn Sidebar primitive is `fixed bottom-0` at full viewport height, which
 * painted over the footer; this grid replaces it with sticky-in-flow columns.
 *
 * Grid: two columns at lg (sidebar + content), three at xl (adds a TOC rail).
 * Mobile: sidebar lives in a Sheet opened from DocsTopBar's hamburger.
 */
export function DocsShell({
  sidebar,
  toc,
  children,
  onOpenSearch,
  stickyTopVar = "calc(var(--announcement-banner-height, 0px) + var(--topbar-height, 5rem))",
}: DocsShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="storefront flex min-h-screen flex-col bg-background text-foreground">
      <SiteTopBar
        onOpenSearch={onOpenSearch}
        onOpenMobileNav={() => setMobileNavOpen(true)}
        searchSlot={
          <DocsSearchTrigger
            size="compact"
            onClick={onOpenSearch}
            className="max-w-md"
          />
        }
      />

      <div className="mx-auto w-full max-w-[90rem] flex-1 px-4 sm:px-6">
        <div className="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] xl:grid-cols-[16rem_minmax(0,1fr)_14rem]">
          {/* Sidebar — sticky, own scroll, in flow (desktop) */}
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

          {/* Content column */}
          <main className="min-w-0 py-6 xl:pr-8">{children}</main>

          {/* TOC — hidden below xl, sticky rail */}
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

      {/* Mobile nav sheet */}
      <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="left" className="w-3/4 p-0 sm:max-w-sm">
          <SheetHeader className="border-b border-border/60 px-4">
            <SheetTitle>Documentation</SheetTitle>
          </SheetHeader>
          <div className="overflow-y-auto p-4">{sidebar}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}