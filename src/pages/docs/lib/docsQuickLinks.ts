import { Zap, Server, Code, CreditCard, Container, type LucideIcon } from "lucide-react";

export interface DocsQuickLink {
  title: string;
  slug: string;
  categorySlug: string;
  icon: LucideIcon;
}

interface QuickLinkSourceCategory {
  slug: string;
  articles?: Array<{ slug: string; title: string }>;
}

/**
 * Build the default index-page quick links from the available categories.
 * Kept in a non-component module so the consumer component file can stay
 * component-only (HMR / fast-refresh friendliness).
 */
export function buildDefaultQuickLinks(
  categories: QuickLinkSourceCategory[],
): DocsQuickLink[] {
  const findArticle = (catSlug: string, slugs: string[]) => {
    const cat = categories.find((c) => c.slug === catSlug);
    if (!cat?.articles) return null;
    return cat.articles.find((a) => slugs.includes(a.slug)) ?? null;
  };

  const links: DocsQuickLink[] = [];
  const welcome = findArticle("getting-started", [
    "welcome",
    "platform-overview",
    "welcome-to-platform",
    "introduction",
  ]);
  if (welcome) {
    links.push({
      title: "Platform Overview",
      slug: welcome.slug,
      categorySlug: "getting-started",
      icon: Zap,
    });
  }
  const firstVps = findArticle("vps-guide", ["creating-your-first-vps"]);
  if (firstVps) {
    links.push({
      title: "Create Your First VPS",
      slug: firstVps.slug,
      categorySlug: "vps-guide",
      icon: Server,
    });
  }
  const appPlatformArt = findArticle("app-platform", [
    "overview",
    "creating-app-servers",
  ]);
  if (appPlatformArt) {
    links.push({
      title: "App Platform Overview",
      slug: appPlatformArt.slug,
      categorySlug: "app-platform",
      icon: Container,
    });
  }
  const apiArt = findArticle("api-reference", ["api-authentication"]);
  if (apiArt) {
    links.push({
      title: "API Authentication",
      slug: apiArt.slug,
      categorySlug: "api-reference",
      icon: Code,
    });
  }
  const billArt = findArticle("billing-payments", [
    "understanding-your-bill",
    "billing-overview",
  ]);
  if (billArt) {
    links.push({
      title: "Understanding Your Bill",
      slug: billArt.slug,
      categorySlug: "billing-payments",
      icon: CreditCard,
    });
  }
  return links;
}
