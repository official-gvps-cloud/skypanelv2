/**
 * Product visibility for public content surfaces (docs, support chat knowledge).
 *
 * Single source of truth for "which products are currently offered" so the
 * public documentation routes and the support chat agree with the portal
 * route guards: VPS (Linode), web hosting (Enhance), App Platform.
 *
 * Fail-open on toggle lookup errors: only hide content when we positively
 * know a product is disabled — a transient DB error must never make docs
 * vanish or the assistant deny a live product.
 */
import { LinodeToggleService } from './linodeToggle.js';
import { EnhanceToggleService } from './enhanceToggle.js';
import { PlatformToggleService } from './platformToggle.js';

export interface ProductVisibility {
  vps: boolean;
  hosting: boolean;
  appPlatform: boolean;
}

export const ALL_PRODUCTS_VISIBLE: ProductVisibility = {
  vps: true,
  hosting: true,
  appPlatform: true,
};

/** Resolve the three admin product toggles (fail-open on lookup errors). */
export async function getProductVisibility(): Promise<ProductVisibility> {
  const [vps, hosting, appPlatform] = await Promise.allSettled([
    LinodeToggleService.isEffectivelyEnabled(),
    EnhanceToggleService.isEffectivelyEnabled(),
    PlatformToggleService.isEffectivelyEnabled(),
  ]);

  if (vps.status === 'rejected') {
    console.warn('[ProductVisibility] VPS toggle lookup failed:', vps.reason);
  }
  if (hosting.status === 'rejected') {
    console.warn('[ProductVisibility] Hosting toggle lookup failed:', hosting.reason);
  }
  if (appPlatform.status === 'rejected') {
    console.warn('[ProductVisibility] App Platform toggle lookup failed:', appPlatform.reason);
  }

  return {
    vps: vps.status === 'fulfilled' ? vps.value === true : true,
    hosting: hosting.status === 'fulfilled' ? hosting.value === true : true,
    appPlatform: appPlatform.status === 'fulfilled' ? appPlatform.value === true : true,
  };
}

/** Seeded documentation category slugs that belong to a gated product. */
const DOCS_CATEGORY_PRODUCTS: Record<string, keyof ProductVisibility> = {
  'vps-guide': 'vps',
  volumes: 'vps',
  'app-platform': 'appPlatform',
  'web-hosting': 'hosting',
};

/** True when a documentation category belongs to a currently disabled product. */
export function isDocsCategoryHiddenByProduct(
  categorySlug: string | null | undefined,
  visibility: ProductVisibility,
): boolean {
  if (!categorySlug) return false;
  const product = DOCS_CATEGORY_PRODUCTS[categorySlug];
  if (!product) return false;
  return visibility[product] !== true;
}

/** Documentation category slugs currently hidden (for SQL NOT-filtering). */
export function hiddenDocsCategorySlugs(visibility: ProductVisibility): string[] {
  return Object.keys(DOCS_CATEGORY_PRODUCTS).filter(
    (slug) => visibility[DOCS_CATEGORY_PRODUCTS[slug]] !== true,
  );
}

/**
 * Article-level product tag (documentation_articles.product, migration 193).
 * 'compute' = VPS or App Platform (egress billing); NULL/unknown = always visible.
 */
export function articleProductVisible(
  product: string | null | undefined,
  visibility: ProductVisibility,
): boolean {
  switch (product) {
    case null:
    case undefined:
    case '':
      return true;
    case 'vps':
      return visibility.vps;
    case 'app_platform':
      return visibility.appPlatform;
    case 'hosting':
      return visibility.hosting;
    case 'compute':
      return visibility.vps || visibility.appPlatform;
    default:
      return true;
  }
}

/**
 * SQL condition fragment over an article product column, safe to embed in
 * queries (values are fixed literals from this module, never user input).
 * Pass the column reference, e.g. `a.product` or bare `product`.
 */
export function articleProductSqlFilter(
  column: string,
  visibility: ProductVisibility,
): string {
  const allowed: string[] = [];
  if (visibility.vps) allowed.push('vps');
  if (visibility.appPlatform) allowed.push('app_platform');
  if (visibility.hosting) allowed.push('hosting');
  if (visibility.vps || visibility.appPlatform) allowed.push('compute');
  if (allowed.length === 0) {
    return `(${column} IS NULL)`;
  }
  const literals = allowed.map((value) => `'${value}'`).join(', ');
  return `(${column} IS NULL OR ${column} IN (${literals}))`;
}

/**
 * faq_categories.product values (migration 177) that are currently enabled.
 * Categories with NULL product are always visible and need no filter value.
 */
export function enabledFaqProducts(visibility: ProductVisibility): string[] {
  const products: string[] = [];
  if (visibility.vps) products.push('vps');
  if (visibility.appPlatform) products.push('app_platform');
  if (visibility.hosting) products.push('hosting');
  return products;
}
