/**
 * Order pricing: org discount → coupon → exclusive tax.
 * DB is mocked; math helpers are pure.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: vi.fn(),
}));

import {
  OrderPricingError,
  computeOrderBreakdown,
  createCoupon,
  parseCheckoutAdjustments,
  pickTaxRule,
  quoteOrderPrice,
  redeemCoupon,
  type TaxRuleRecord,
} from '../../api/services/orderPricingService.js';

const queryMock = mockedQuery as Mock;

const couponRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'coupon-1',
  code: 'SAVE10',
  description: 'Ten percent',
  discount_type: 'percent',
  discount_value: '10',
  valid_from: null,
  valid_until: null,
  max_uses: 100,
  uses_count: 1,
  max_uses_per_org: 1,
  min_subtotal: null,
  applies_to: 'all',
  enabled: true,
  created_by: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const taxRow = (overrides: Record<string, unknown> = {}): TaxRuleRecord => ({
  id: 'tax-1',
  name: 'US CA',
  country: 'US',
  region: 'CA',
  rate: 8.25,
  enabled: true,
  priority: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('computeOrderBreakdown', () => {
  it('applies org percent, then coupon, then exclusive tax', () => {
    const breakdown = computeOrderBreakdown({
      subtotal: 100,
      orgDiscountPercent: 10,
      coupon: { id: 'c1', code: 'SAVE10', discountType: 'percent', discountValue: 10 },
      tax: { id: 't1', country: 'US', region: null, rate: 10 },
    });
    expect(breakdown.orgDiscountAmount).toBe(10);
    expect(breakdown.couponDiscountAmount).toBe(9);
    expect(breakdown.discountedSubtotal).toBe(81);
    expect(breakdown.taxAmount).toBe(8.1);
    expect(breakdown.total).toBe(89.1);
  });

  it('caps a fixed coupon at the post-org amount', () => {
    const breakdown = computeOrderBreakdown({
      subtotal: 20,
      orgDiscountPercent: 50,
      coupon: { id: 'c1', code: 'FLAT20', discountType: 'fixed', discountValue: 20 },
    });
    expect(breakdown.couponDiscountAmount).toBe(10);
    expect(breakdown.total).toBe(0);
  });

  it('does not apply tax when no rule matches', () => {
    const breakdown = computeOrderBreakdown({ subtotal: 25 });
    expect(breakdown.taxAmount).toBe(0);
    expect(breakdown.total).toBe(25);
  });
});

describe('pickTaxRule', () => {
  const rules: TaxRuleRecord[] = [
    taxRow({ id: 'star', name: 'Default', country: '*', region: null, rate: 5, priority: 1 }),
    taxRow({ id: 'us', name: 'US', country: 'US', region: null, rate: 7, priority: 0 }),
    taxRow({ id: 'us-ca', name: 'US-CA', country: 'US', region: 'CA', rate: 8.25, priority: 0 }),
  ];

  it('prefers country+region over country over wildcard', () => {
    expect(pickTaxRule(rules, 'US', 'CA')?.id).toBe('us-ca');
    expect(pickTaxRule(rules, 'US', 'NY')?.id).toBe('us');
    expect(pickTaxRule(rules, 'DE', null)?.id).toBe('star');
  });

  it('ignores disabled rules', () => {
    const disabled = [taxRow({ id: 'off', enabled: false, country: '*', region: null, rate: 50 })];
    expect(pickTaxRule(disabled, 'US', null)).toBeNull();
  });
});

describe('parseCheckoutAdjustments', () => {
  it('trims empty strings to null', () => {
    expect(parseCheckoutAdjustments({ couponCode: '  ', taxCountry: 'us', taxRegion: '' })).toEqual({
      couponCode: null,
      taxCountry: 'us',
      taxRegion: null,
    });
  });
});

describe('quoteOrderPrice', () => {
  it('loads org discount and tax via pool query without a coupon', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('discount_percent')) {
        return { rows: [{ discount_percent: '20' }] };
      }
      if (sql.includes('FROM tax_rules')) {
        return {
          rows: [
            {
              id: 'tax-star',
              name: 'Default',
              country: '*',
              region: null,
              rate: '5',
              enabled: true,
              priority: 0,
              created_at: '2026-01-01',
              updated_at: '2026-01-01',
            },
          ],
        };
      }
      return { rows: [] };
    });

    const breakdown = await quoteOrderPrice({
      organizationId: 'org-1',
      subtotal: 50,
      kind: 'vps',
    });
    expect(breakdown.orgDiscountAmount).toBe(10);
    expect(breakdown.taxRatePercent).toBe(5);
    expect(breakdown.total).toBe(42);
    expect(queryMock.mock.calls.some((call) => String(call[0]).includes('FOR UPDATE'))).toBe(false);
  });

  it('rejects an unknown coupon', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('discount_percent')) return { rows: [{ discount_percent: 0 }] };
      if (sql.includes('FROM tax_rules')) return { rows: [] };
      if (sql.includes('FROM coupons')) return { rows: [] };
      return { rows: [] };
    });

    await expect(
      quoteOrderPrice({
        organizationId: 'org-1',
        subtotal: 10,
        kind: 'wallet',
        couponCode: 'NOPE',
      }),
    ).rejects.toMatchObject({ code: 'COUPON_NOT_FOUND' });
  });

  it('rejects a coupon that does not apply to the product', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('discount_percent')) return { rows: [{ discount_percent: 0 }] };
      if (sql.includes('FROM tax_rules')) return { rows: [] };
      if (sql.includes('FROM coupons')) return { rows: [couponRow({ applies_to: 'hosting' })] };
      if (sql.includes('coupon_redemptions') || sql.includes('checkout_quotes')) {
        return { rows: [{ n: 0 }] };
      }
      return { rows: [] };
    });

    await expect(
      quoteOrderPrice({
        organizationId: 'org-1',
        subtotal: 10,
        kind: 'vps',
        couponCode: 'SAVE10',
      }),
    ).rejects.toMatchObject({ code: 'COUPON_WRONG_PRODUCT' });
  });
});

describe('redeemCoupon', () => {
  it('locks the coupon FOR UPDATE on the provided client, then increments uses', async () => {
    const clientQuery = vi.fn();
    clientQuery
      .mockResolvedValueOnce({ rows: [couponRow({ uses_count: 0, max_uses: 2, max_uses_per_org: null })] })
      .mockResolvedValueOnce({ rows: [{ n: 0 }] })
      .mockResolvedValueOnce({ rows: [{ n: 0 }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    const breakdown = computeOrderBreakdown({
      subtotal: 10,
      coupon: { id: 'coupon-1', code: 'SAVE10', discountType: 'percent', discountValue: 10 },
    });

    await redeemCoupon(
      { query: clientQuery },
      {
        organizationId: 'org-1',
        userId: 'user-1',
        kind: 'vps',
        orderRef: 'vps-1',
        breakdown,
      },
    );

    expect(String(clientQuery.mock.calls[0][0])).toMatch(/FOR UPDATE/i);
    expect(String(clientQuery.mock.calls[3][0])).toMatch(/uses_count = uses_count \+ 1/i);
    expect(String(clientQuery.mock.calls[4][0])).toMatch(/INSERT INTO coupon_redemptions/i);
  });

  it('is a no-op when the breakdown has no coupon', async () => {
    const clientQuery = vi.fn();
    await redeemCoupon(
      { query: clientQuery },
      {
        organizationId: 'org-1',
        kind: 'wallet',
        breakdown: computeOrderBreakdown({ subtotal: 5 }),
      },
    );
    expect(clientQuery).not.toHaveBeenCalled();
  });
});

describe('createCoupon', () => {
  it('rejects an invalid code before touching the database', async () => {
    await expect(
      createCoupon({
        code: 'bad code!',
        discountType: 'percent',
        discountValue: 10,
      }),
    ).rejects.toBeInstanceOf(OrderPricingError);
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe('CouponRecord mapping via quote', () => {
  it('applies a valid percent coupon after org discount', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes('discount_percent')) return { rows: [{ discount_percent: '10' }] };
      if (sql.includes('FROM tax_rules')) return { rows: [] };
      if (sql.includes('FROM coupons')) return { rows: [couponRow()] };
      if (sql.includes('coupon_redemptions') || sql.includes('checkout_quotes')) {
        return { rows: [{ n: 0 }] };
      }
      return { rows: [] };
    });

    const breakdown = await quoteOrderPrice({
      organizationId: 'org-1',
      subtotal: 100,
      kind: 'wallet',
      couponCode: 'save10',
    });
    expect(breakdown.couponCode).toBe('SAVE10');
    expect(breakdown.orgDiscountAmount).toBe(10);
    expect(breakdown.couponDiscountAmount).toBe(9);
    expect(breakdown.total).toBe(81);
  });
});
