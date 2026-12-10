import type { ReactNode } from "react";

import "@/styles/home.css";
import MarketingFooter from "@/components/MarketingFooter";
import { SiteTopBar } from "@/components/site/SiteTopBar";
import { cn } from "@/lib/utils";

export interface MarketingPageShellProps {
  children: ReactNode;
  /**
   * When omitted, scanlines are on for `default` density and off for `calm`
   * (docs/legal/blog readability).
   */
  showScanlines?: boolean;
  density?: "default" | "calm";
  background?: "grid" | "aurora";
  /** Rendered below the navbar inside main (e.g. session divider). */
  topChrome?: ReactNode;
  className?: string;
}

/**
 * Shared marketing chrome: catalog mega-nav, light storefront canvas, footer.
 */
export default function MarketingPageShell({
  children,
  showScanlines: _showScanlines,
  density = "default",
  background = "aurora",
  topChrome,
  className,
}: MarketingPageShellProps) {
  const calm = density === "calm";
  return (
    <div
      className={cn(
        "storefront relative flex min-h-screen flex-col bg-background text-foreground",
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden>
        {background === "aurora" ? (
          <div className="absolute inset-0 home-aurora" />
        ) : (
          <>
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_120%_70%_at_50%_-15%,color-mix(in_oklab,var(--primary)_12%,transparent),transparent_52%)]" />
            <div
              className={cn(
                "absolute inset-0 bg-[linear-gradient(to_right,color-mix(in_oklab,var(--border)_35%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--border)_35%,transparent)_1px,transparent_1px)] [background-size:40px_40px]",
                calm && "opacity-[0.18] [background-size:56px_56px]",
              )}
            />
          </>
        )}
      </div>

      <SiteTopBar />

      {/* Pull the page up behind the floating nav card (homepage parity:
          Homepage.tsx uses -mt-[var(--topbar-height)] on its scroller so
          hero textures render behind the nav instead of leaving a bare
          bg-background strip — the "black bar" — between nav and hero.
          Each hero <section> below adds back pt-[var(--topbar-height)] so
          copy stays where it was while orbs/aurora extend behind the nav. */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col -mt-[var(--topbar-height,5rem)]">
        {topChrome}
        {children}
      </main>

      <div className="relative z-10">
        <MarketingFooter />
      </div>
    </div>
  );
}
