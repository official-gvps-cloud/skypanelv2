import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Menu,
  Search,
  X,
  Server,
  Tag,
  Activity,
  LayoutGrid,
  Boxes,
  BookOpen,
  Newspaper,
  HelpCircle,
  Mail,
  MapPin,
  GitCommitHorizontal,
  ArrowRight,
  type LucideIcon,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

import "@/styles/home.css";
import { Logo } from "@/components/Logo";
import { APP_PLATFORM_NAME, BRAND_NAME } from "@/lib/brand";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/CurrencySelect";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from "@/components/ui/navigation-menu";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { cn } from "@/lib/utils";

interface SiteTopBarProps {
  /**
   * Opens the ⌘K search palette for docs/blog surfaces. When omitted, the
   * centered search slot and the mobile search icon are both hidden.
   */
  onOpenSearch?: () => void;
  /**
   * Optional injected search trigger (e.g. DocsSearchTrigger / BlogSearchTrigger).
   * Shown in the centered slot on `md+`. Renders only when `onOpenSearch` is
   * also provided — otherwise the topbar is in "marketing" mode (no search).
   */
  searchSlot?: ReactNode;
  /**
   * Opens the mobile sidebar Sheet (docs only). When omitted, no hamburger
   * appears at mobile widths; the slide-down panel below the header carries
   * the nav instead.
   */
  onOpenMobileNav?: () => void;
}

interface NavItem {
  label: string;
  href: string;
  description: string;
  icon: LucideIcon;
  /** Hidden when this product is disabled by the platform feature flag. */
  featureFlag?: "hosting" | "vps" | "platform";
}

interface NavSection {
  /** Trigger label rendered in the mega-menu bar. */
  label: string;
  /** Items rendered in the wide content panel. */
  items: NavItem[];
  /**
   * If set, the trigger is highlighted as the active section on routes whose
   * pathname starts with this prefix (e.g. "/docs" highlights the "Resources"
   * trigger). Highlight is purely visual; it does not affect the trigger's
   * click behavior.
   */
  activeMatch?: string;
  /** Approximate panel width; c-navigation-menu-4 example uses 500/600. */
  panelWidth?: string;
  /** Footer CTA inside the mega panel. */
  footer?: { label: string; href: string };
}

const NAV_SECTIONS: NavSection[] = [
  {
    label: "Products",
    panelWidth: "w-[560px]",
    footer: { label: "Compare plans & order", href: "/pricing" },
    items: [
      {
        label: "Pricing",
        href: "/pricing",
        description: "Live catalog — hourly VPS, monthly hosting, prepaid wallets",
        icon: Tag,
      },
      {
        label: "VPS",
        href: "/cloud",
        description: "Hourly virtual servers — root, SSH, and prepaid metering",
        icon: Server,
        featureFlag: "vps",
      },
      {
        label: "Web Hosting",
        href: "/web-hosting",
        description: "Sites, mail, and DNS billed monthly from the wallet",
        icon: LayoutGrid,
        featureFlag: "hosting",
      },
      {
        label: APP_PLATFORM_NAME,
        href: "/platform",
        description: "Dedicated Docker hosts — GitHub deploys, Caddy, monthly prepaid",
        icon: Boxes,
        featureFlag: "platform",
      },
    ],
  },
  {
    label: "Resources",
    activeMatch: "/docs",
    panelWidth: "w-[520px]",
    footer: { label: "Browse documentation", href: "/docs" },
    items: [
      {
        label: "Docs",
        href: "/docs",
        description: "Guides, runbooks, and API reference",
        icon: BookOpen,
      },
      {
        label: "Blog",
        href: "/blog",
        description: "Release notes, deep dives, and engineering posts",
        icon: Newspaper,
      },
      {
        label: "Regions",
        href: "/regions",
        description: "Global VPS regions and latency guide",
        icon: MapPin,
        featureFlag: "vps",
      },
      {
        label: "FAQ",
        href: "/faq",
        description: "Common questions about the platform",
        icon: HelpCircle,
      },
      {
        label: "Changelog",
        href: "/changelog",
        description: "Auto-generated release notes from every commit",
        icon: GitCommitHorizontal,
      },
    ],
  },
];

/**
 * Status is operational reference, not a product or a doc — it gets its own
 * plain top-bar link (same pattern GitHub/Vercel use) instead of living
 * inside a mega-menu dropdown. Reused for both the desktop link and the
 * mobile slide-down panel.
 */
const STATUS_NAV_ITEM: NavItem = {
  label: "Status",
  href: "/status",
  description: "Live platform health and incident history",
  icon: Activity,
};

/**
 * Contact is a plain top-bar link for the same reason as Status — a single
 * company page doesn't justify a mega-menu dropdown.
 */
const CONTACT_NAV_ITEM: NavItem = {
  label: "Contact",
  href: "/contact",
  description: "Get in touch with our team",
  icon: Mail,
};

/**
 * Section crumb label per known route — mirrors the `Brand / Docs` and
 * `Brand / Blog` pair that docs/blog surfaces have always shown. Home (`/`)
 * renders no crumb. Other routes that aren't in this map simply don't get a
 * crumb, which is intentional: the topbar should never invent labels for
 * pages it doesn't know about.
 */
const SECTION_LABELS: Record<string, string> = {
  "/pricing": "Pricing",
  "/cloud": "VPS",
  "/web-hosting": "Hosting",
  "/platform": APP_PLATFORM_NAME,
  "/app-platform": APP_PLATFORM_NAME,
  "/regions": "Regions",
  "/status": "Status",
  "/contact": "Contact",
  "/faq": "FAQ",
  "/changelog": "Changelog",
  "/terms": "Terms",
  "/privacy": "Privacy",
  "/docs": "Docs",
  "/blog": "Blog",
};

function isPathActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Full-width sticky topbar shared by every public surface — `/`, all
 * marketing routes, `/docs/*`, `/blog/*`. Brand + section crumb on the left,
 * an optional centered ⌘K search slot (docs/blog only), a catalog mega-menu,
 * and Log in / Create account on the right.
 */
export function SiteTopBar({
  onOpenSearch,
  searchSlot,
  onOpenMobileNav,
}: SiteTopBarProps) {
  const { data: hostingStatus } = useHostingStatus();
  const hostingEnabled = hostingStatus?.enabled === true;

  const { data: vpsStatus } = useVpsProductStatus();
  const vpsEnabled = vpsStatus?.enabled === true;

  const { data: platformStatus } = usePlatformStatus();
  const platformEnabled = platformStatus?.enabled === true;

  const isItemVisible = (item: NavItem) => {
    if (item.featureFlag === "hosting" && !hostingEnabled) return false;
    if (item.featureFlag === "vps" && !vpsEnabled) return false;
    if (item.featureFlag === "platform" && !platformEnabled) return false;
    return true;
  };

  const filterItems = (items: NavItem[]) => items.filter(isItemVisible);
  const visibleSections = NAV_SECTIONS.map((s) => ({
    ...s,
    items: filterItems(s.items),
  })).filter((s) => s.items.length > 0);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Controlled NavigationMenu: the value is the open section's label (or "")
  // when closed. Setting it to "" closes any open panel — used by item clicks
  // so the menu doesn't linger after navigation.
  const [navValue, setNavValue] = useState("");
  const location = useLocation();
  const crumbLabel = SECTION_LABELS[location.pathname];
  const showSearch = Boolean(onOpenSearch);
  const isStatusActive = location.pathname === STATUS_NAV_ITEM.href;
  const isContactActive = location.pathname === CONTACT_NAV_ITEM.href;

  const closeMobileMenu = () => setIsMobileMenuOpen(false);

  const flatNavItems = [
    ...visibleSections.flatMap((s) => s.items),
    STATUS_NAV_ITEM,
    CONTACT_NAV_ITEM,
  ];

  const navLinkClass = (active: boolean) =>
    cn(
      "flex h-9 items-center gap-1.5 rounded-[0.5rem] px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
      active && "bg-accent/60 text-accent-foreground",
    );

  return (
    <header className="sticky top-[var(--announcement-banner-height,0px)] z-40 w-full overflow-x-clip">
      <div className="px-4 pb-3 pt-3 sm:px-6 sm:pt-4 lg:pt-6">
        <div className="mx-auto w-full max-w-[90rem] rounded-2xl border border-border border-l-2 border-l-primary/40 bg-card/95 shadow-lg shadow-black/5 backdrop-blur supports-[backdrop-filter]:bg-card/90">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
            {onOpenMobileNav ? (
              <button
                type="button"
                onClick={onOpenMobileNav}
                aria-label="Open navigation"
                className="inline-flex h-8 w-8 items-center justify-center rounded-[0.5rem] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
            ) : null}

            <div className="flex min-w-0 items-center gap-2">
              <Link
                to="/"
                onClick={closeMobileMenu}
                className="flex min-w-0 items-center gap-2.5 text-base font-semibold tracking-tight text-foreground transition-opacity hover:opacity-80"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[0.5rem] bg-primary/10 ring-1 ring-primary/20">
                  <Logo size="sm" />
                </div>
                <span className="truncate">{BRAND_NAME}</span>
              </Link>
              {crumbLabel ? (
                <>
                  <span className="hidden text-muted-foreground/50 lg:inline" aria-hidden="true">
                    /
                  </span>
                  <span
                    aria-current="page"
                    className="hidden text-sm font-medium text-muted-foreground lg:inline"
                  >
                    {crumbLabel}
                  </span>
                </>
              ) : null}
            </div>

            {showSearch ? (
              <div className="hidden min-w-0 flex-1 justify-center px-4 lg:flex">
                {searchSlot}
              </div>
            ) : null}
            {showSearch ? <div className="flex-1 lg:hidden" /> : null}
            {!showSearch ? <div className="ml-auto" aria-hidden /> : null}

            <div className={cn("hidden items-center gap-1", showSearch ? "lg:flex" : "md:flex")}>
              <NavigationMenu value={navValue} onValueChange={setNavValue}>
                <NavigationMenuList>
                  {visibleSections.map((section) => {
                    const isActive =
                      (section.activeMatch !== undefined &&
                        location.pathname.startsWith(section.activeMatch)) ||
                      section.items.some((item) => isPathActive(location.pathname, item.href));
                    return (
                      <NavigationMenuItem key={section.label}>
                        <NavigationMenuTrigger
                          className={cn(
                            navigationMenuTriggerStyle(),
                            "h-9 rounded-[0.5rem] bg-transparent px-2.5 py-1.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent/60 data-[state=open]:text-accent-foreground data-[state=open]:hover:bg-accent",
                            isActive && "bg-accent/60 text-accent-foreground",
                          )}
                        >
                          {section.label}
                        </NavigationMenuTrigger>
                        <NavigationMenuContent>
                          <div className={cn("p-2", section.panelWidth)}>
                            <ul
                              className={cn(
                                "grid gap-1",
                                section.items.length >= 4 ? "grid-cols-2" : "grid-cols-1",
                              )}
                            >
                              {section.items.map((item) => {
                                const Icon = item.icon;
                                return (
                                  <li key={item.label}>
                                    <Link
                                      to={item.href}
                                      onClick={() => setNavValue("")}
                                      className="group flex items-start gap-3 rounded-[0.5rem] p-2.5 transition-colors hover:bg-accent focus:bg-accent focus:outline-none"
                                    >
                                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[0.5rem] bg-primary/10 ring-1 ring-primary/15">
                                        <Icon className="h-4 w-4 text-primary" aria-hidden />
                                      </div>
                                      <div className="min-w-0">
                                        <div className="text-sm font-semibold text-foreground group-hover:text-accent-foreground group-focus:text-accent-foreground">
                                          {item.label}
                                        </div>
                                        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                                          {item.description}
                                        </p>
                                      </div>
                                    </Link>
                                  </li>
                                );
                              })}
                            </ul>
                            {section.footer ? (
                              <Link
                                to={section.footer.href}
                                onClick={() => setNavValue("")}
                                className="mt-2 flex items-center justify-between gap-2 rounded-[0.5rem] border border-border/70 bg-muted/40 px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                              >
                                {section.footer.label}
                                <ArrowRight className="h-3.5 w-3.5 text-primary" aria-hidden />
                              </Link>
                            ) : null}
                          </div>
                        </NavigationMenuContent>
                      </NavigationMenuItem>
                    );
                  })}
                </NavigationMenuList>
              </NavigationMenu>

              <Link to={STATUS_NAV_ITEM.href} className={navLinkClass(isStatusActive)}>
                {STATUS_NAV_ITEM.label}
              </Link>

              <Link to={CONTACT_NAV_ITEM.href} className={navLinkClass(isContactActive)}>
                {CONTACT_NAV_ITEM.label}
              </Link>

              <CurrencySelect />

              <Link
                to="/login"
                className="ml-1 flex h-8 items-center rounded-[0.5rem] px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                Log in
              </Link>
              <Button asChild variant="topbar" size="sm-topbar">
                <Link to="/register">Create account</Link>
              </Button>
            </div>

            <div className={cn("ml-auto flex items-center gap-1", showSearch ? "lg:hidden" : "md:hidden")}>
              {showSearch ? (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  aria-label="Search"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[0.5rem] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                  <Search className="h-4 w-4" />
                </button>
              ) : null}
              <CurrencySelect />
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((o) => !o)}
                aria-label="Toggle menu"
                aria-expanded={isMobileMenuOpen}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[0.5rem] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {isMobileMenuOpen ? (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: "easeInOut" }}
                className={cn(
                  "overflow-hidden rounded-b-2xl border-t border-border/40",
                  showSearch ? "lg:hidden" : "md:hidden",
                )}
              >
                <div className="flex flex-col gap-1 px-4 py-4 sm:px-6">
                  {flatNavItems.map((item) => (
                    <Link
                      key={item.label}
                      to={item.href}
                      onClick={closeMobileMenu}
                      className="rounded-[0.5rem] px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                    >
                      {item.label}
                    </Link>
                  ))}
                  <div className="mt-2 flex flex-col gap-2 border-t border-border/40 pt-3">
                    <Button variant="ghost" asChild className="justify-start">
                      <Link to="/login" onClick={closeMobileMenu}>
                        Log in
                      </Link>
                    </Button>
                    <Button asChild>
                      <Link to="/register" onClick={closeMobileMenu}>
                        Create account
                      </Link>
                    </Button>
                  </div>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}

export default SiteTopBar;
