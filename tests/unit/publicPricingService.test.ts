import { describe, expect, it } from 'vitest';

import {
  buildSupportPricingCards,
  formatPlanRosterForPrompt,
  formatSupportPricingForPrompt,
  PLAN_ROSTER_UNAVAILABLE,
  vpsBackupMonthlyPrice,
  vpsHourlyPrice,
  vpsMonthlyPrice,
  type PublicPricingCatalog,
  type PublicVpsPlan,
} from '../../api/services/publicPricingService.js';

describe('public pricing calculations', () => {
  const plan = {
    base_price: 10,
    markup_price: 5,
    backup_price_monthly: 2,
    backup_upcharge_monthly: 1,
  };

  it('calculates customer-facing VPS monthly and hourly prices', () => {
    expect(vpsMonthlyPrice(plan)).toBe(15);
    expect(vpsHourlyPrice(plan)).toBeCloseTo(15 / 730);
    expect(vpsBackupMonthlyPrice(plan)).toBe(3);
  });

  const baseVps = (overrides: Partial<PublicVpsPlan> & { id: string; name: string }): PublicVpsPlan => ({
    description: '',
    price_monthly: 15,
    price_hourly: 15 / 730,
    backup_price_monthly: 0,
    backup_price_hourly: 0,
    daily_backups_enabled: true,
    weekly_backups_enabled: false,
    specifications: { vcpus: 1, memory_gb: 2, storage_gb: 30, transfer_gb: 1000 },
    type_class: 'standard',
    network_out: 1000,
    ...overrides,
  });

  it('builds bounded VPS and hosting cards with canonical links', () => {
    const catalog: PublicPricingCatalog = {
      vps: {
        enabled: true,
        plans: [
          baseVps({
            id: 'vps-1',
            name: 'Starter',
            description: 'Small VPS',
          }),
        ],
      },
      hosting: {
        enabled: true,
        plans: [
          {
            id: 'host-1',
            name: 'Web',
            description: 'Managed hosting',
            features: {
              resources: {
                websites: { total: 3 },
                diskspace: { total: null },
              },
              redisAllowed: true,
            },
            service_type: 'hosting',
            price_monthly: 8,
          },
        ],
      },
      platform: { enabled: false, plans: [] },
    };

    const cards = buildSupportPricingCards(catalog);
    expect(cards).toHaveLength(2);
    expect(cards[0].url).toBe('/pricing');
    expect(cards[0].hourlyPrice).toBeCloseTo(15 / 730);
    expect(cards[1].url).toBe('/web-hosting');
    expect(cards[1].features).toEqual(
      expect.arrayContaining([
        'Websites: 3',
        'Disk space: unlimited',
        'Redis included',
        'cPFence security included',
      ]),
    );
    expect(formatSupportPricingForPrompt(cards)).toContain('Starter');
    expect(formatSupportPricingForPrompt(cards)).toContain('$8.00/mo');
  });

  it('sorts VPS cheapest-first and trims hosting for cheap-intent', () => {
    const catalog: PublicPricingCatalog = {
      vps: {
        enabled: true,
        plans: [
          baseVps({
            id: 'vps-expensive',
            name: 'Pro',
            price_monthly: 40,
            price_hourly: 40 / 730,
          }),
          baseVps({
            id: 'vps-cheap',
            name: 'Nano',
            price_monthly: 5,
            price_hourly: 5 / 730,
          }),
          baseVps({
            id: 'vps-mid',
            name: 'Medium',
            price_monthly: 20,
            price_hourly: 20 / 730,
          }),
        ],
      },
      hosting: {
        enabled: true,
        plans: [
          {
            id: 'host-1',
            name: 'Web',
            description: 'Managed hosting',
            features: {},
            service_type: 'hosting',
            price_monthly: 8,
          },
        ],
      },
      platform: { enabled: false, plans: [] },
    };

    const cards = buildSupportPricingCards(catalog, { cheapIntent: true, cheapVpsLimit: 2 });
    expect(cards).toHaveLength(2);
    expect(cards.every((c) => c.product === 'vps')).toBe(true);
    expect(cards[0].name).toBe('Nano');
    expect(cards[1].name).toBe('Medium');

    const prompt = formatSupportPricingForPrompt(cards, { cheapIntent: true });
    expect(prompt).toContain('Cheapest VPS in catalog: Nano');
    expect(prompt).toContain('Nano');
  });

  it('formatPlanRosterForPrompt lists every plan with card-matching prices and no truncation', () => {
    const catalog: PublicPricingCatalog = {
      vps: {
        enabled: true,
        plans: Array.from({ length: 10 }, (_, i) =>
          baseVps({
            id: `vps-${i}`,
            name: `VPS ${i}`,
            price_monthly: (i + 1) * 5,
            price_hourly: ((i + 1) * 5) / 730,
          }),
        ),
      },
      hosting: {
        enabled: true,
        plans: [
          {
            id: 'host-1',
            name: 'Mini Hosting',
            description: '',
            features: {},
            service_type: 'hosting',
            price_monthly: 6.99,
          },
          {
            id: 'host-2',
            name: 'Medium Hosting',
            description: '',
            features: {},
            service_type: 'hosting',
            price_monthly: 12.99,
          },
        ],
      },
      platform: {
        enabled: true,
        plans: [
          {
            id: 'plat-1',
            name: 'App Host',
            slug: 'app-host',
            price_monthly: 24,
            backup_price_monthly: 9.6,
            vcpus: 2,
            memory_mb: 4096,
            disk_mb: 81920,
            transfer_gb: 4000,
            specifications: {},
          },
        ],
      },
    };

    const roster = formatPlanRosterForPrompt(catalog);
    const cards = buildSupportPricingCards(catalog, { maxPerProduct: 100 });

    for (const card of cards) {
      expect(roster).toContain(card.name);
      if (card.billing === 'hourly') {
        expect(roster).toContain(`$${card.hourlyPrice!.toFixed(6)}/hr`);
      } else {
        expect(roster).toContain(`$${card.price.toFixed(2)}/mo`);
      }
    }
    // Roster must not truncate like cards' default maxPerProduct=8
    expect(roster).toContain('VPS 9');
    expect(roster).toContain('Mini Hosting');
    expect(roster).toContain('Medium Hosting');
    expect(roster).toContain('App Host');
    expect(roster).toContain('$24.00/mo');
  });

  it('formatPlanRosterForPrompt fails closed when catalog is empty', () => {
    const roster = formatPlanRosterForPrompt({
      vps: { enabled: false, plans: [] },
      hosting: { enabled: false, plans: [] },
      platform: { enabled: false, plans: [] },
    });
    expect(roster).toBe(PLAN_ROSTER_UNAVAILABLE);
    expect(roster).toMatch(/do not invent/i);
  });
});
