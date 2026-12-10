import { describe, expect, it, vi } from 'vitest';
import {
  PlatformCatalogError,
  assertPlatformRegionAllowed,
  filterPlatformRegions,
  listPlatformAllowedRegions,
  memoryMbFromVpsSpecs,
  resolvePlatformPlanFromVpsPlan,
} from '../../api/lib/platformCatalog.js';

describe('memoryMbFromVpsSpecs', () => {
  it('reads memory in MB from VPS specifications', () => {
    expect(memoryMbFromVpsSpecs({ memory: 2048, vcpus: 1 })).toBe(2048);
  });

  it('falls back to memory_gb', () => {
    expect(memoryMbFromVpsSpecs({ memory_gb: 4 })).toBe(4096);
  });

  it('returns 0 for empty specs', () => {
    expect(memoryMbFromVpsSpecs(null)).toBe(0);
    expect(memoryMbFromVpsSpecs({})).toBe(0);
  });
});

describe('resolvePlatformPlanFromVpsPlan', () => {
  it('maps an active VPS plan to linode_type and RAM', async () => {
    const queryFn = vi.fn(async () => ({
      rows: [{
        id: 'vps-1',
        name: 'Nanode 1GB',
        provider_plan_id: 'g6-nanode-1',
        specifications: { memory: 1024, vcpus: 1 },
        base_price: 5,
        active: true,
      }],
    }));
    const resolved = await resolvePlatformPlanFromVpsPlan('vps-1', queryFn);
    expect(resolved).toEqual({
      vps_plan_id: 'vps-1',
      linode_type: 'g6-nanode-1',
      specifications: { memory: 1024, vcpus: 1 },
      min_ram_mb: 1024,
      name: 'Nanode 1GB',
      base_price: 5,
    });
  });

  it('rejects an unknown VPS plan id', async () => {
    const queryFn = vi.fn(async () => ({ rows: [] }));
    await expect(resolvePlatformPlanFromVpsPlan('missing', queryFn)).rejects.toBeInstanceOf(
      PlatformCatalogError,
    );
  });

  it('rejects an inactive VPS plan', async () => {
    const queryFn = vi.fn(async () => ({
      rows: [{
        id: 'vps-1',
        name: 'Off',
        provider_plan_id: 'g6-standard-8',
        specifications: { memory: 16384 },
        base_price: 96,
        active: false,
      }],
    }));
    await expect(resolvePlatformPlanFromVpsPlan('vps-1', queryFn)).rejects.toThrow(/not active/);
  });
});

describe('filterPlatformRegions', () => {
  const all = [
    { id: 'us-east', label: 'Newark' },
    { id: 'us-west', label: 'Fremont' },
    { id: 'ap-west', label: 'Mumbai' },
  ];

  it('keeps every region when the allowlist is empty', () => {
    expect(filterPlatformRegions(all, []).map((r) => r.id)).toEqual([
      'us-east',
      'us-west',
      'ap-west',
    ]);
  });

  it('filters to /admin#regions allowlist', () => {
    expect(filterPlatformRegions(all, ['us-east', 'us-west']).map((r) => r.id)).toEqual([
      'us-east',
      'us-west',
    ]);
  });

  it('intersects with the linked VPS plan regions', () => {
    expect(
      filterPlatformRegions(all, ['us-east', 'us-west', 'ap-west'], ['us-east']).map((r) => r.id),
    ).toEqual(['us-east']);
  });
});

describe('listPlatformAllowedRegions', () => {
  it('applies provider allowlist then plan-region intersection', async () => {
    const queryFn = vi.fn(async (text: string) => {
      if (text.includes('service_providers')) {
        return { rows: [{ id: 'prov-1' }] };
      }
      if (text.includes('provider_region_overrides')) {
        return { rows: [{ region: 'us-east' }, { region: 'us-west' }] };
      }
      if (text.includes('FROM platform_plans')) {
        return { rows: [{ vps_plan_id: 'vps-1' }] };
      }
      if (text.includes('vps_plan_regions')) {
        return { rows: [{ region_id: 'us-east' }] };
      }
      return { rows: [] };
    });
    const regions = await listPlatformAllowedRegions({
      planId: 'plat-1',
      queryFn,
      getLinodeRegions: async () => [
        { id: 'us-east', label: 'Newark' },
        { id: 'us-west', label: 'Fremont' },
        { id: 'ap-west', label: 'Mumbai' },
      ],
    });
    expect(regions.map((r) => r.id)).toEqual(['us-east']);
  });
});

describe('assertPlatformRegionAllowed', () => {
  it('rejects a region outside the admin allowlist before debit', async () => {
    const queryFn = vi.fn(async (text: string) => {
      if (text.includes('service_providers')) {
        return { rows: [{ id: 'prov-1' }] };
      }
      if (text.includes('provider_region_overrides')) {
        return { rows: [{ region: 'us-east' }] };
      }
      return { rows: [] };
    });
    await expect(
      assertPlatformRegionAllowed({ region: 'ap-west', planId: 'plat-1', queryFn }),
    ).rejects.toThrow(/not enabled/);
  });

  it('accepts a region on the allowlist when the plan has no region rows', async () => {
    const queryFn = vi.fn(async (text: string) => {
      if (text.includes('service_providers')) {
        return { rows: [{ id: 'prov-1' }] };
      }
      if (text.includes('provider_region_overrides')) {
        return { rows: [{ region: 'us-east' }] };
      }
      if (text.includes('FROM platform_plans')) {
        return { rows: [{ vps_plan_id: 'vps-1' }] };
      }
      return { rows: [] };
    });
    await expect(
      assertPlatformRegionAllowed({ region: 'us-east', planId: 'plat-1', queryFn }),
    ).resolves.toBeUndefined();
  });
});
