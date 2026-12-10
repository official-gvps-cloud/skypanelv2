import { Link } from "react-router-dom";
import { ArrowUp } from "lucide-react";
import { Logo } from "@/components/Logo";
import FooterPartnerLinks from "@/components/FooterPartnerLinks";
import { CPFenceSecuredBadge } from "@/components/marketing/CPFenceSecuredBadge";
import { FraudLabsProSecuredBadge } from "@/components/marketing/FraudLabsProSecuredBadge";
import { APP_PLATFORM_NAME, BRAND_NAME } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";

const footerSections = [
  {
    title: "Product",
    links: [
      { label: "VPS", href: "/cloud" },
      { label: "Web Hosting", href: "/web-hosting" },
      { label: APP_PLATFORM_NAME, href: "/platform" },
      { label: "Pricing", href: "/pricing" },
      { label: "Regions", href: "/regions" },
      { label: "Status", href: "/status" },
      { label: "Documentation", href: "/docs" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Contact", href: "/contact" },
      { label: "FAQ", href: "/faq" },
      { label: "Changelog", href: "/changelog" },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy Policy", href: "/privacy" },
      { label: "Terms of Service", href: "/terms" },
    ],
  },
];

/**
 * Giant low-opacity brand wordmark, stretched edge-to-edge. Rendered as SVG
 * text with `textLength` so any env-configured BRAND_NAME fits the full
 * column width exactly, Brandly-template style.
 */
function BrandWordmark() {
  return (
    <svg
      viewBox="0 0 1000 150"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      className="w-full text-foreground opacity-[0.05]"
    >
      <text
        x="500"
        y="117"
        textAnchor="middle"
        textLength="984"
        lengthAdjust="spacingAndGlyphs"
        fontSize="140"
        fontWeight="500"
        letterSpacing="-4"
        fill="currentColor"
      >
        {BRAND_NAME}
      </text>
    </svg>
  );
}

export default function MarketingFooter({
  onBackToTop,
}: {
  onBackToTop?: () => void;
} = {}) {
  const { data: hostingStatus } = useHostingStatus();
  const hostingEnabled = hostingStatus?.enabled === true;

  const { data: vpsStatus } = useVpsProductStatus();
  const vpsEnabled = vpsStatus?.enabled === true;

  const { data: platformStatus } = usePlatformStatus();
  const platformEnabled = platformStatus?.enabled === true;

  const visibleFooterSections = footerSections.map((section) => ({
    ...section,
    links: section.links.filter((link) => {
      if (link.label === "Web Hosting" && !hostingEnabled) return false;
      if (link.href === "/platform" && !platformEnabled) return false;
      if (link.label === "VPS" && !vpsEnabled) return false;
      if (link.label === "Regions" && !vpsEnabled) return false;
      return true;
    }),
  }));

  const scrollToTop =
    onBackToTop ?? (() => window.scrollTo({ top: 0, behavior: "smooth" }));

  return (
    <footer className="bg-background p-3 sm:p-4 lg:p-6">
      <div className="rounded-4xl border border-border border-l-2 border-l-primary/40 bg-card py-8 sm:py-16">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 sm:gap-12 sm:px-6 lg:px-8">
          <div className="hidden sm:block">
            <BrandWordmark />
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:gap-10 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:gap-8">
            {/* Brand column */}
            <div className="col-span-2 space-y-4 lg:col-span-1">
              <Link to="/" className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-[0.5rem] bg-primary/10 ring-1 ring-primary/20">
                  <Logo size="md" />
                </div>
                <span className="text-lg font-semibold tracking-tight text-foreground">
                  {BRAND_NAME}
                </span>
              </Link>
              <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                Purpose-built cloud infrastructure for teams who demand performance, transparency, and simplicity.
              </p>
              {/* Trust seals — brand column only */}
              <div className="pt-1">
                <p className="storefront-kicker mb-2 text-muted-foreground">
                  Secured by
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <CPFenceSecuredBadge
                    size="sm"
                    linkToHosting={hostingEnabled}
                    className="[&_img]:h-10 sm:[&_img]:h-12"
                  />
                  <FraudLabsProSecuredBadge
                    size="sm"
                    className="[&_img]:h-10 sm:[&_img]:h-12"
                  />
                </div>
              </div>
            </div>

            {/* Link sections — Product spans full width on mobile so Company + Legal sit side by side */}
            {visibleFooterSections.map((section) => {
              const isProduct = section.title === "Product";
              return (
                <div
                  key={section.title}
                  className={isProduct ? "col-span-2 lg:col-span-1" : undefined}
                >
                  <h3 className="mb-3 text-sm font-semibold tracking-wide text-foreground">
                    {section.title}
                  </h3>
                  <ul
                    className={
                      isProduct
                        ? "grid grid-cols-2 gap-x-6 gap-y-2 lg:block lg:space-y-2"
                        : "space-y-2"
                    }
                  >
                    {section.links.map((link) => (
                      <li key={link.label}>
                        <Link
                          to={link.href}
                          className="inline-block py-0.5 text-sm text-muted-foreground transition-colors hover:text-primary"
                        >
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          {/* Divider */}
          <div className="h-px bg-gradient-to-r from-transparent via-border/60 to-transparent" />

          {/* Bottom row — copyright + partners + back to top */}
          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row sm:gap-4">
            <div className="flex flex-col items-center gap-2 sm:items-start">
              <p className="text-xs text-muted-foreground">
                &copy; {new Date().getFullYear()} {BRAND_NAME}. All rights reserved.
              </p>
              <FooterPartnerLinks />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={scrollToTop}
              className="gap-1.5 text-xs"
            >
              Back to top
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </footer>
  );
}
