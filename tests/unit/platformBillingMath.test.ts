import { describe, expect, it } from 'vitest';

import {
  computePlatformBackupPriceMonthly,
  PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL,
  prorateMonthlyAmount,
  roundCurrencyCents,
} from '../../api/lib/platformBillingMath.js';
import {
  findReservedHostnameZone,
  validateCustomHostname,
} from '../../api/lib/platformDomainValidation.js';

describe('roundCurrencyCents', () => {
  it('rounds to cents', () => {
    expect(roundCurrencyCents(6.005)).toBe(6.01);
    expect(roundCurrencyCents(6.004)).toBe(6);
    expect(roundCurrencyCents(0.1 + 0.2)).toBe(0.3);
  });

  it('coerces garbage to zero', () => {
    expect(roundCurrencyCents(Number.NaN)).toBe(0);
    expect(roundCurrencyCents(Infinity)).toBe(0);
  });
});

describe('PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL', () => {
  it('casts vps_plans.id to text so uuid can join platform_plans.vps_plan_id', () => {
    expect(PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL).toContain('vp.id::text = p.vps_plan_id');
    expect(PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL).not.toMatch(/vp\.id\s*=\s*p\.vps_plan_id/);
  });
});

describe('computePlatformBackupPriceMonthly', () => {
  it('sums the linked vps_plans backup columns when present', () => {
    expect(
      computePlatformBackupPriceMonthly({
        price_monthly: 10,
        vps_backup_price_monthly: 2,
        vps_backup_upcharge_monthly: 1.5,
      }),
    ).toBe(3.5);
  });

  it('falls back to 40% of the plan price when the plan has no vps_plans link', () => {
    expect(
      computePlatformBackupPriceMonthly({ price_monthly: 10, vps_backup_price_monthly: null }),
    ).toBe(4);
    expect(computePlatformBackupPriceMonthly({ price_monthly: '6' })).toBe(2.4);
  });

  it('ignores unusable linked prices', () => {
    expect(
      computePlatformBackupPriceMonthly({
        price_monthly: 10,
        vps_backup_price_monthly: 0,
        vps_backup_upcharge_monthly: 0,
      }),
    ).toBe(4);
    expect(
      computePlatformBackupPriceMonthly({
        price_monthly: 10,
        vps_backup_price_monthly: 'oops',
      }),
    ).toBe(4);
  });
});

describe('prorateMonthlyAmount', () => {
  const start = new Date('2026-08-01T00:00:00Z');
  const end = new Date('2026-09-01T00:00:00Z');

  it('charges the full price when nothing has elapsed', () => {
    expect(
      prorateMonthlyAmount({ monthlyPrice: 6, periodStart: start, periodEnd: end, now: start }),
    ).toBe(6);
  });

  it('charges half at the midpoint', () => {
    const now = new Date('2026-08-16T12:00:00Z');
    expect(
      prorateMonthlyAmount({ monthlyPrice: 6, periodStart: start, periodEnd: end, now }),
    ).toBe(3); // 15.5 of 31 days elapsed — exactly half
  });

  it('charges nothing once the period ended', () => {
    expect(
      prorateMonthlyAmount({ monthlyPrice: 6, periodStart: start, periodEnd: end, now: end }),
    ).toBe(0);
    expect(
      prorateMonthlyAmount({ monthlyPrice: 6, periodStart: start, periodEnd: end, now: new Date('2026-10-01T00:00:00Z') }),
    ).toBe(0);
  });

  it('falls back to the full price for a degenerate period', () => {
    expect(
      prorateMonthlyAmount({ monthlyPrice: 6, periodStart: end, periodEnd: end, now: start }),
    ).toBe(6);
  });

  it('clamps a now before period start', () => {
    expect(
      prorateMonthlyAmount({ monthlyPrice: 6, periodStart: start, periodEnd: end, now: new Date('2026-07-01T00:00:00Z') }),
    ).toBe(6);
  });

  it('returns zero for non-positive prices', () => {
    expect(prorateMonthlyAmount({ monthlyPrice: 0, periodStart: start, periodEnd: end })).toBe(0);
    expect(prorateMonthlyAmount({ monthlyPrice: -5, periodStart: start, periodEnd: end })).toBe(0);
  });
});

describe('validateCustomHostname', () => {
  it('accepts and normalizes valid domains', () => {
    expect(validateCustomHostname('App.Example.COM')).toEqual({ ok: true, hostname: 'app.example.com' });
    expect(validateCustomHostname('  www.shop.example.co.uk. ')).toEqual({
      ok: true,
      hostname: 'www.shop.example.co.uk',
    });
    expect(validateCustomHostname('my-app.io')).toEqual({ ok: true, hostname: 'my-app.io' });
  });

  it('rejects bare labels without a dot', () => {
    expect(validateCustomHostname('abc').ok).toBe(false);
  });

  it('rejects empty and whitespace-only input', () => {
    expect(validateCustomHostname('').ok).toBe(false);
    expect(validateCustomHostname('   ').ok).toBe(false);
  });

  it('rejects wildcards, underscores, and malformed labels', () => {
    expect(validateCustomHostname('*.example.com').ok).toBe(false);
    expect(validateCustomHostname('app.example.com/path').ok).toBe(false);
    expect(validateCustomHostname('-app.example.com').ok).toBe(false);
    expect(validateCustomHostname('app-.example.com').ok).toBe(false);
    expect(validateCustomHostname('a..b.com').ok).toBe(false);
    expect(validateCustomHostname('under_score.example.com').ok).toBe(false);
  });

  it('rejects over-length hostnames and labels', () => {
    const longLabel = 'a'.repeat(64);
    expect(validateCustomHostname(`${longLabel}.example.com`).ok).toBe(false);
    const longHost = `${'a'.repeat(50)}.${'b'.repeat(50)}.${'c'.repeat(50)}.${'d'.repeat(50)}.${'e'.repeat(50)}.example.com`;
    expect(validateCustomHostname(longHost).ok).toBe(false);
  });
});

describe('findReservedHostnameZone', () => {
  const reserved = ['rev.gvps.cloud', 'panel.gvps.cloud'];

  it('matches the zone apex and any subdomain of it', () => {
    expect(findReservedHostnameZone('rev.gvps.cloud', reserved)).toBe('rev.gvps.cloud');
    expect(findReservedHostnameZone('test.rev.gvps.cloud', reserved)).toBe('rev.gvps.cloud');
    expect(findReservedHostnameZone('a.b.panel.gvps.cloud', reserved)).toBe('panel.gvps.cloud');
  });

  it('does not match a sibling that merely shares a suffix string', () => {
    // evilrev.gvps.cloud must not match rev.gvps.cloud (no dot boundary).
    expect(findReservedHostnameZone('evilrev.gvps.cloud', reserved)).toBeNull();
    expect(findReservedHostnameZone('app.example.com', reserved)).toBeNull();
  });

  it('ignores empty and null suffixes', () => {
    expect(findReservedHostnameZone('app.example.com', [null, undefined, '', '  '])).toBeNull();
  });
});
