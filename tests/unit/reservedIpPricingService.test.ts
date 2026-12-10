import { describe, expect, it } from 'vitest';

import {
  formatReservedIpRosterForPrompt,
  type ReservedIpPricingConfig,
} from '../../api/services/reservedIpPricingService.js';

function cfg(
  overrides: Partial<ReservedIpPricingConfig> = {},
): ReservedIpPricingConfig {
  return {
    base_price_monthly: 2,
    markup_price_monthly: 1,
    is_active: true,
    notes: null,
    last_synced_at: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    updated_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

describe('formatReservedIpRosterForPrompt', () => {
  it('formats the live hourly add-on rate without inventing a plan name', () => {
    const line = formatReservedIpRosterForPrompt(cfg());
    expect(line).toContain('hourly add-on, not a VPS plan');
    expect(line).toContain('$0.004110/hr');
    expect(line).toContain('~$3.00/mo');
    expect(line).toContain('/reserved-ips');
  });

  it('says sales are disabled without inventing a price', () => {
    const line = formatReservedIpRosterForPrompt(cfg({ is_active: false }));
    expect(line).toContain('sales currently disabled');
    expect(line).toContain('Do not invent a reserved-IP price');
    expect(line).not.toMatch(/\$\d/);
  });

  it('fails closed when the catalog row is missing', () => {
    const line = formatReservedIpRosterForPrompt(null);
    expect(line).toContain('rate unavailable');
    expect(line).toContain('Do not invent a reserved-IP price');
    expect(line).toContain('/docs/vps-guide/reserved-ips');
  });
});
