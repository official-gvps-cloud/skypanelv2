import {
  isRegionAllowed,
  normalizeRegionList,
  resolveProviderAllowedRegions,
} from './providerRegions.js';

export class PlatformCatalogError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'PlatformCatalogError';
    this.statusCode = statusCode;
  }
}

export type CatalogQueryFn = (
  text: string,
  params?: unknown[],
) => Promise<{ rows: Array<Record<string, unknown>> }>;

export type ResolvedPlatformVpsPlan = {
  vps_plan_id: string;
  linode_type: string;
  specifications: Record<string, unknown>;
  min_ram_mb: number;
  name: string;
  base_price: number;
};

function sanitizeNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** RAM in MB from a VPS plan `specifications` object (same keys VPS stores). */
export function memoryMbFromVpsSpecs(specifications: unknown): number {
  const raw =
    specifications && typeof specifications === 'object' && !Array.isArray(specifications)
      ? (specifications as Record<string, unknown>)
      : {};
  const memoryGb = sanitizeNumber(raw.memory_gb);
  const candidates = [
    sanitizeNumber(raw.memory),
    sanitizeNumber(raw.memory_mb),
    memoryGb !== undefined ? memoryGb * 1024 : undefined,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && candidate > 0) {
      return Math.round(candidate);
    }
  }
  return 0;
}

function asSpecObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

/**
 * Resolve an active VPS catalog row into App Platform plan fields.
 * Linode type and RAM always come from `#vps-plans`, never from free text.
 */
export async function resolvePlatformPlanFromVpsPlan(
  vpsPlanId: string,
  queryFn: CatalogQueryFn,
): Promise<ResolvedPlatformVpsPlan> {
  const id = String(vpsPlanId || '').trim();
  if (!id) {
    throw new PlatformCatalogError('vps_plan_id is required');
  }

  const result = await queryFn(
    `SELECT id, name, provider_plan_id, specifications, base_price, active
     FROM vps_plans WHERE id = $1 LIMIT 1`,
    [id],
  );
  const row = result.rows[0];
  if (!row) {
    throw new PlatformCatalogError('VPS plan not found');
  }
  if (row.active === false) {
    throw new PlatformCatalogError('VPS plan is not active');
  }

  const linodeType = String(row.provider_plan_id || '').trim();
  if (!linodeType) {
    throw new PlatformCatalogError('VPS plan is missing a Linode type');
  }

  const specifications = asSpecObject(row.specifications);
  return {
    vps_plan_id: String(row.id),
    linode_type: linodeType,
    specifications,
    min_ram_mb: memoryMbFromVpsSpecs(specifications) || 2048,
    name: String(row.name || ''),
    base_price: Number(row.base_price || 0),
  };
}

export function filterPlatformRegions<T extends { id?: string }>(
  regions: T[],
  allowedRegions: string[],
  planRegionIds?: string[],
): T[] {
  const afterAllowlist = regions.filter((region) => {
    const id = typeof region?.id === 'string' ? region.id : '';
    return id.length > 0 && isRegionAllowed(id, allowedRegions);
  });

  const planIds = planRegionIds?.length ? normalizeRegionList(planRegionIds) : [];
  if (planIds.length === 0) return afterAllowlist;

  return afterAllowlist.filter((region) => {
    const id = typeof region?.id === 'string' ? region.id.trim().toLowerCase() : '';
    return planIds.includes(id);
  });
}

async function loadPlanRegionIds(
  planId: string,
  queryFn: CatalogQueryFn,
): Promise<string[]> {
  const id = String(planId || '').trim();
  if (!id) return [];

  const planRes = await queryFn(
    `SELECT vps_plan_id FROM platform_plans WHERE id = $1 LIMIT 1`,
    [id],
  );
  const vpsPlanId = planRes.rows[0]?.vps_plan_id;
  if (!vpsPlanId) return [];

  const regionRes = await queryFn(
    `SELECT region_id FROM vps_plan_regions WHERE vps_plan_id = $1`,
    [String(vpsPlanId)],
  );
  return normalizeRegionList(
    regionRes.rows
      .map((row) => (typeof row.region_id === 'string' ? row.region_id : ''))
      .filter(Boolean),
  );
}

async function loadProviderAllowedRegions(queryFn: CatalogQueryFn): Promise<string[]> {
  const providerRes = await queryFn(
    `SELECT id FROM service_providers WHERE type = 'linode' AND active = true LIMIT 1`,
  );
  const providerId = providerRes.rows[0]?.id;
  if (!providerId) return [];
  return resolveProviderAllowedRegions(String(providerId), queryFn);
}

/** Regions enabled on `/admin#regions`, optionally intersected with the linked VPS plan. */
export async function listPlatformAllowedRegions<T extends { id: string }>(opts: {
  planId?: string;
  queryFn: CatalogQueryFn;
  getLinodeRegions: () => Promise<T[]>;
}): Promise<T[]> {
  const [allRegions, allowedRegions] = await Promise.all([
    opts.getLinodeRegions(),
    loadProviderAllowedRegions(opts.queryFn),
  ]);
  const planRegionIds = await loadPlanRegionIds(opts.planId || '', opts.queryFn);
  return filterPlatformRegions(allRegions, allowedRegions, planRegionIds);
}

/** Reject a create-server region that is not on the admin allowlist / linked VPS plan. */
export async function assertPlatformRegionAllowed(opts: {
  region: string;
  planId?: string;
  queryFn: CatalogQueryFn;
}): Promise<void> {
  const region = String(opts.region || '').trim();
  if (!region) {
    throw new PlatformCatalogError('region is required');
  }

  const allowedRegions = await loadProviderAllowedRegions(opts.queryFn);
  if (!isRegionAllowed(region, allowedRegions)) {
    throw new PlatformCatalogError('Region is not enabled on this platform');
  }

  const planRegionIds = await loadPlanRegionIds(opts.planId || '', opts.queryFn);
  if (planRegionIds.length > 0 && !planRegionIds.includes(region.toLowerCase())) {
    throw new PlatformCatalogError('Region is not available for this plan');
  }
}
