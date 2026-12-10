import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  convertUsdAmount,
  getFractionDigits,
  getFxSnapshot,
  resetCurrencyRateCache,
} from '../../api/services/currencyRateService.js';
import { formatBillingAmount, formatCurrency } from '@/lib/formatters';

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    json: async () => body,
  };
}

describe('convertUsdAmount', () => {
  it('returns the USD amount when the target is USD', () => {
    expect(convertUsdAmount(12.5, 'USD', 0.9)).toBe(12.5);
  });

  it('multiplies by a positive USD→quote rate', () => {
    expect(convertUsdAmount(10, 'EUR', 0.9)).toBeCloseTo(9);
  });

  it('fails closed to the USD amount when the rate is missing or invalid', () => {
    expect(convertUsdAmount(10, 'EUR', null)).toBe(10);
    expect(convertUsdAmount(10, 'EUR', 0)).toBe(10);
    expect(convertUsdAmount(10, 'EUR', Number.NaN)).toBe(10);
  });
});

describe('getFractionDigits', () => {
  it('uses zero fraction digits for JPY/HUF/TWD at catalog precision', () => {
    expect(getFractionDigits('JPY', 2)).toEqual({
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    expect(getFractionDigits('HUF', 2)).toEqual({
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    expect(getFractionDigits('TWD', 2)).toEqual({
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
  });

  it('caps hourly precision at 2 fraction digits for zero-decimal currencies', () => {
    expect(getFractionDigits('JPY', 6)).toEqual({
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });
  });

  it('keeps requested digits for USD and other decimal currencies', () => {
    expect(getFractionDigits('USD', 6)).toEqual({
      minimumFractionDigits: 6,
      maximumFractionDigits: 6,
    });
    expect(getFractionDigits('EUR', 2)).toEqual({
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  });
});

describe('formatCurrency display conversion', () => {
  it('converts USD catalog amounts using the supplied rate', () => {
    expect(formatCurrency(10, { currency: 'EUR', rate: 0.9 })).toBe('€9.00');
  });

  it('formats JPY without fractional yen', () => {
    expect(formatCurrency(100, { currency: 'JPY', rate: 150 })).toBe('¥15,000');
  });

  it('falls back to USD when the rate is missing', () => {
    expect(formatCurrency(10, { currency: 'EUR' })).toBe('$10.00');
  });

  it('keeps billedUsd amounts in USD even when a display currency is set', () => {
    expect(
      formatCurrency(10, { currency: 'EUR', rate: 0.9, billedUsd: true }),
    ).toBe('$10.00');
  });

  it('does not keep 6 hourly fraction digits on zero-decimal currencies', () => {
    const formatted = formatBillingAmount(1, { currency: 'JPY', rate: 150 });
    expect(formatted).toBe('¥150');
    expect(formatted).not.toMatch(/\./);
  });
});

describe('getFxSnapshot', () => {
  beforeEach(() => {
    resetCurrencyRateCache();
  });

  afterEach(() => {
    resetCurrencyRateCache();
    vi.unstubAllGlobals();
  });

  it('caches Frankfurter rates and always includes USD', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        rates: { EUR: 0.92, GBP: 0.78, JPY: 147.2, XXX: 1 },
        date: '2026-08-12',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = await getFxSnapshot();
    const second = await getFxSnapshot();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.base).toBe('USD');
    expect(first.rates.USD).toBe(1);
    expect(first.rates.EUR).toBe(0.92);
    expect(first.rates.XXX).toBeUndefined();
    expect(first.stale).toBe(false);
    expect(first.updatedAt).toBe('2026-08-12');
    expect(second.rates.EUR).toBe(0.92);
  });

  it('fails closed to USD-only when Frankfurter is unreachable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );

    const snapshot = await getFxSnapshot();
    expect(snapshot.base).toBe('USD');
    expect(snapshot.rates).toEqual({ USD: 1 });
    expect(snapshot.stale).toBe(true);
    expect(snapshot.currencies).toEqual([{ code: 'USD', label: 'US Dollar' }]);
  });
});
