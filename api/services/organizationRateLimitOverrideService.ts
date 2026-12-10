import { query } from '../lib/database.js';

/**
 * Per-organization rate limit overrides.
 *
 * Exact sibling of rateLimitOverrideService.ts (user_rate_limit_overrides),
 * keyed by organization_id. An org is throttled as a unit only when an admin
 * sets an explicit override here -- enforced as an additional ceiling on top
 * of the per-user/per-api-key limit (see rateLimiting.ts smartRateLimit).
 */

export interface OrganizationRateLimitOverride {
  id: string;
  organizationId: string;
  maxRequests: number;
  windowMs: number;
  reason: string | null;
  createdBy: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface CachedOverride {
  override: OrganizationRateLimitOverride | null;
  expiresAt: number;
}

const overrideCache = new Map<string, CachedOverride>();
const CACHE_TTL_MS = 30 * 1000;
// Mirrors rateLimitOverrideService's failure-cache pattern -- fail soft on a
// transient DB error (default rate-limit policy) rather than re-querying a
// broken pool on every request.
const FAILURE_CACHE_TTL_MS = 3 * 1000;

function hydrateOverride(row: any): OrganizationRateLimitOverride {
  return {
    id: row.id,
    organizationId: row.organization_id,
    maxRequests: Number(row.max_requests),
    windowMs: Number(row.window_ms),
    reason: row.reason ?? null,
    createdBy: row.created_by ?? null,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function setCacheEntry(
  organizationId: string,
  override: OrganizationRateLimitOverride | null,
  ttlMs: number = CACHE_TTL_MS,
): void {
  overrideCache.set(organizationId, {
    override,
    expiresAt: Date.now() + ttlMs,
  });
}

export function clearOrganizationRateLimitOverrideCache(organizationId?: string): void {
  if (organizationId) {
    overrideCache.delete(organizationId);
    return;
  }
  overrideCache.clear();
}

export async function getRateLimitOverrideForOrganization(
  organizationId: string,
): Promise<OrganizationRateLimitOverride | null> {
  const cached = overrideCache.get(organizationId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.override;
  }

  let rows: any[];
  try {
    const result = await query(
      `SELECT id, organization_id, max_requests, window_ms, reason, created_by, expires_at, created_at, updated_at
       FROM organization_rate_limit_overrides
       WHERE organization_id = $1`,
      [organizationId],
    );
    rows = result.rows;
  } catch (error) {
    console.error('Failed to load rate limit override for organization:', organizationId, error);
    setCacheEntry(organizationId, null, FAILURE_CACHE_TTL_MS);
    return null;
  }

  if (!rows[0]) {
    setCacheEntry(organizationId, null);
    return null;
  }

  const override = hydrateOverride(rows[0]);

  if (override.expiresAt && override.expiresAt.getTime() <= Date.now()) {
    await query('DELETE FROM organization_rate_limit_overrides WHERE id = $1', [override.id]).catch((error: unknown) => {
      console.warn('Failed to clean up expired organization rate limit override:', error);
    });
    setCacheEntry(organizationId, null);
    return null;
  }

  setCacheEntry(organizationId, override);
  return override;
}

export async function upsertRateLimitOverrideForOrganization(options: {
  organizationId: string;
  maxRequests: number;
  windowMs: number;
  reason?: string | null;
  createdBy?: string | null;
  expiresAt?: Date | null;
}): Promise<OrganizationRateLimitOverride> {
  const { organizationId, maxRequests, windowMs, reason, createdBy, expiresAt } = options;

  const { rows } = await query(
    `INSERT INTO organization_rate_limit_overrides (organization_id, max_requests, window_ms, reason, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (organization_id)
     DO UPDATE SET
       max_requests = EXCLUDED.max_requests,
       window_ms = EXCLUDED.window_ms,
       reason = EXCLUDED.reason,
       created_by = EXCLUDED.created_by,
       expires_at = EXCLUDED.expires_at,
       updated_at = NOW()
     RETURNING id, organization_id, max_requests, window_ms, reason, created_by, expires_at, created_at, updated_at`,
    [organizationId, maxRequests, windowMs, reason ?? null, createdBy ?? null, expiresAt ?? null],
  );

  const override = hydrateOverride(rows[0]);
  setCacheEntry(organizationId, override);
  return override;
}

export async function deleteRateLimitOverrideForOrganization(organizationId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM organization_rate_limit_overrides WHERE organization_id = $1', [organizationId]);
  clearOrganizationRateLimitOverrideCache(organizationId);
  return rowCount > 0;
}

export interface OrganizationRateLimitOverrideSummary extends OrganizationRateLimitOverride {
  organizationName: string;
  createdByEmail: string | null;
  createdByName: string | null;
}

export async function listActiveOrganizationRateLimitOverrides(): Promise<OrganizationRateLimitOverrideSummary[]> {
  const { rows } = await query(
    `SELECT
       o.id,
       o.organization_id,
       o.max_requests,
       o.window_ms,
       o.reason,
       o.created_by,
       o.expires_at,
       o.created_at,
       o.updated_at,
       org.name AS organization_name,
       created_by_user.email AS created_by_email,
       created_by_user.name AS created_by_name
     FROM organization_rate_limit_overrides o
     INNER JOIN organizations org ON org.id = o.organization_id
     LEFT JOIN users created_by_user ON created_by_user.id = o.created_by
     WHERE o.expires_at IS NULL OR o.expires_at > NOW()
     ORDER BY o.created_at DESC`,
  );

  return rows.map((row) => ({
    ...hydrateOverride(row),
    organizationName: row.organization_name,
    createdByEmail: row.created_by_email ?? null,
    createdByName: row.created_by_name ?? null,
  }));
}
