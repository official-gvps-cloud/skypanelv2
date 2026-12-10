/**
 * Unit tests for product-content visibility predicates shared by the public
 * documentation routes and the support chat knowledge search.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../../api/services/linodeToggle.js', () => ({
  LinodeToggleService: { isEffectivelyEnabled: vi.fn(async () => true) },
}));
vi.mock('../../api/services/enhanceToggle.js', () => ({
  EnhanceToggleService: { isEffectivelyEnabled: vi.fn(async () => true) },
}));
vi.mock('../../api/services/platformToggle.js', () => ({
  PlatformToggleService: { isEffectivelyEnabled: vi.fn(async () => true) },
}));

import { LinodeToggleService } from '../../api/services/linodeToggle.js';
import { EnhanceToggleService } from '../../api/services/enhanceToggle.js';
import { PlatformToggleService } from '../../api/services/platformToggle.js';
import {
  ALL_PRODUCTS_VISIBLE,
  articleProductSqlFilter,
  articleProductVisible,
  enabledFaqProducts,
  getProductVisibility,
  hiddenDocsCategorySlugs,
  isDocsCategoryHiddenByProduct,
} from '../../api/services/productContentVisibility.js';

beforeEach(() => {
  vi.mocked(LinodeToggleService.isEffectivelyEnabled).mockResolvedValue(true);
  vi.mocked(EnhanceToggleService.isEffectivelyEnabled).mockResolvedValue(true);
  vi.mocked(PlatformToggleService.isEffectivelyEnabled).mockResolvedValue(true);
});

describe('isDocsCategoryHiddenByProduct', () => {
  it('hides VPS and App Platform categories when their products are disabled', () => {
    const visibility = { vps: false, hosting: true, appPlatform: false };
    expect(isDocsCategoryHiddenByProduct('vps-guide', visibility)).toBe(true);
    expect(isDocsCategoryHiddenByProduct('volumes', visibility)).toBe(true);
    expect(isDocsCategoryHiddenByProduct('app-platform', visibility)).toBe(
      true,
    );
    expect(isDocsCategoryHiddenByProduct('web-hosting', visibility)).toBe(
      false,
    );
    // Product-agnostic categories are always visible
    expect(isDocsCategoryHiddenByProduct('getting-started', visibility)).toBe(
      false,
    );
    expect(isDocsCategoryHiddenByProduct('billing-payments', visibility)).toBe(
      false,
    );
    expect(isDocsCategoryHiddenByProduct(null, visibility)).toBe(false);
    expect(isDocsCategoryHiddenByProduct(undefined, visibility)).toBe(false);
  });

  it('hides the hosting category only when hosting is disabled', () => {
    const visibility = { vps: true, hosting: false, appPlatform: true };
    expect(isDocsCategoryHiddenByProduct('web-hosting', visibility)).toBe(
      true,
    );
    expect(isDocsCategoryHiddenByProduct('vps-guide', visibility)).toBe(false);
    expect(
      isDocsCategoryHiddenByProduct('app-platform', visibility),
    ).toBe(false);
  });

  it('shows everything when all products are enabled', () => {
    expect(
      isDocsCategoryHiddenByProduct('vps-guide', ALL_PRODUCTS_VISIBLE),
    ).toBe(false);
    expect(
      isDocsCategoryHiddenByProduct('app-platform', ALL_PRODUCTS_VISIBLE),
    ).toBe(false);
  });
});

describe('hiddenDocsCategorySlugs', () => {
  it('returns the gated slugs for disabled products only', () => {
    expect(
      hiddenDocsCategorySlugs({ vps: false, hosting: true, appPlatform: false }),
    ).toEqual(['vps-guide', 'volumes', 'app-platform']);
    expect(
      hiddenDocsCategorySlugs({ vps: true, hosting: false, appPlatform: true }),
    ).toEqual(['web-hosting']);
    expect(hiddenDocsCategorySlugs(ALL_PRODUCTS_VISIBLE)).toEqual([]);
  });
});

describe('enabledFaqProducts', () => {
  it('maps visibility to faq_categories.product values', () => {
    expect(
      enabledFaqProducts({ vps: true, hosting: true, appPlatform: true }),
    ).toEqual(['vps', 'app_platform', 'hosting']);
    expect(
      enabledFaqProducts({ vps: false, hosting: true, appPlatform: false }),
    ).toEqual(['hosting']);
    expect(
      enabledFaqProducts({ vps: false, hosting: false, appPlatform: false }),
    ).toEqual([]);
  });
});

describe('articleProductVisible', () => {
  it('hides vps/app_platform/hosting-tagged articles when their product is off', () => {
    const hostingOnly = { vps: false, hosting: true, appPlatform: false };
    expect(articleProductVisible('vps', hostingOnly)).toBe(false);
    expect(articleProductVisible('app_platform', hostingOnly)).toBe(false);
    expect(articleProductVisible('hosting', hostingOnly)).toBe(true);
    expect(articleProductVisible(null, hostingOnly)).toBe(true);
    expect(articleProductVisible(undefined, hostingOnly)).toBe(true);
  });

  it('treats compute as vps OR app platform (egress billing)', () => {
    expect(
      articleProductVisible('compute', { vps: false, hosting: true, appPlatform: false }),
    ).toBe(false);
    expect(
      articleProductVisible('compute', { vps: false, hosting: true, appPlatform: true }),
    ).toBe(true);
    expect(
      articleProductVisible('compute', { vps: true, hosting: true, appPlatform: false }),
    ).toBe(true);
  });

  it('shows everything when all products are enabled', () => {
    for (const product of ['vps', 'app_platform', 'hosting', 'compute', null]) {
      expect(articleProductVisible(product, ALL_PRODUCTS_VISIBLE)).toBe(true);
    }
  });
});

describe('articleProductSqlFilter', () => {
  it('emits an IN list of allowed product literals', () => {
    expect(
      articleProductSqlFilter('a.product', {
        vps: false,
        hosting: true,
        appPlatform: false,
      }),
    ).toBe("(a.product IS NULL OR a.product IN ('hosting'))");
    expect(
      articleProductSqlFilter('product', ALL_PRODUCTS_VISIBLE),
    ).toBe("(product IS NULL OR product IN ('vps', 'app_platform', 'hosting', 'compute'))");
  });

  it('collapses to NULL-only when no product is enabled', () => {
    expect(
      articleProductSqlFilter('a.product', {
        vps: false,
        hosting: false,
        appPlatform: false,
      }),
    ).toBe('(a.product IS NULL)');
  });

  it('compute is allowed when either compute product is on', () => {
    expect(
      articleProductSqlFilter('a.product', {
        vps: true,
        hosting: false,
        appPlatform: false,
      }),
    ).toBe("(a.product IS NULL OR a.product IN ('vps', 'compute'))");
  });
});

describe('getProductVisibility', () => {
  it('reads the three admin toggles', async () => {
    vi.mocked(LinodeToggleService.isEffectivelyEnabled).mockResolvedValue(
      false,
    );
    vi.mocked(PlatformToggleService.isEffectivelyEnabled).mockResolvedValue(
      false,
    );
    await expect(getProductVisibility()).resolves.toEqual({
      vps: false,
      hosting: true,
      appPlatform: false,
    });
  });

  it('fails open when a toggle lookup rejects', async () => {
    vi.mocked(EnhanceToggleService.isEffectivelyEnabled).mockRejectedValue(
      new Error('db hiccup'),
    );
    await expect(getProductVisibility()).resolves.toEqual({
      vps: true,
      hosting: true,
      appPlatform: true,
    });
  });
});
