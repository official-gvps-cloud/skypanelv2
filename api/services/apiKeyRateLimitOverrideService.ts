import { query } from '../lib/database.js';

/**
 * Per-API-key rate limit overrides.
 *
 * Exact sibling of rateLimitOverrideService.ts (user_rate_limit_overrides),
 * keyed by api_key_id. When a key has no override, callers fall back to the
 * user-level override, then to the base per-user-type limit (see
 * rateLimiting.ts smartRateLimit).
 */

export interface ApiKeyRateLimitOverride {
  id: string;
  apiKeyId: string;
  maxRequests: number;
  windowMs: number;
  reason: string | null;
  createdBy: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface CachedOverride {
  override: ApiKeyRateLimitOverride | null;
  expiresAt: number;
}

const overrideCache = new Map<string, CachedOverride>();
const CACHE_TTL_MS = 30 * 1000;
const FAILURE_CACHE_TTL_MS = 3 * 1000;

function hydrateOverride(row: any): ApiKeyRateLimitOverride {
  return {
    id: row.id,
    apiKeyId: row.api_key_id,
    maxRequests: Number(row.max_requests),
    windowMs: Number(row.window_ms),
    reason: row.reason ?? null,
    createdBy: row.created_by ?? null,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function setCacheEntry(apiKeyId: string, override: ApiKeyRateLimitOverride | null, ttlMs: number = CACHE_TTL_MS): void {
  overrideCache.set(apiKeyId, {
    override,
    expiresAt: Date.now() + ttlMs,
  });
}

export function clearApiKeyRateLimitOverrideCache(apiKeyId?: string): void {
  if (apiKeyId) {
    overrideCache.delete(apiKeyId);
    return;
  }
  overrideCache.clear();
}

export async function getRateLimitOverrideForApiKey(apiKeyId: string): Promise<ApiKeyRateLimitOverride | null> {
  const cached = overrideCache.get(apiKeyId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.override;
  }

  let rows: any[];
  try {
    const result = await query(
      `SELECT id, api_key_id, max_requests, window_ms, reason, created_by, expires_at, created_at, updated_at
       FROM api_key_rate_limit_overrides
       WHERE api_key_id = $1`,
      [apiKeyId],
    );
    rows = result.rows;
  } catch (error) {
    console.error('Failed to load rate limit override for API key:', apiKeyId, error);
    setCacheEntry(apiKeyId, null, FAILURE_CACHE_TTL_MS);
    return null;
  }

  if (!rows[0]) {
    setCacheEntry(apiKeyId, null);
    return null;
  }

  const override = hydrateOverride(rows[0]);

  if (override.expiresAt && override.expiresAt.getTime() <= Date.now()) {
    await query('DELETE FROM api_key_rate_limit_overrides WHERE id = $1', [override.id]).catch((error: unknown) => {
      console.warn('Failed to clean up expired API key rate limit override:', error);
    });
    setCacheEntry(apiKeyId, null);
    return null;
  }

  setCacheEntry(apiKeyId, override);
  return override;
}

export async function upsertRateLimitOverrideForApiKey(options: {
  apiKeyId: string;
  maxRequests: number;
  windowMs: number;
  reason?: string | null;
  createdBy?: string | null;
  expiresAt?: Date | null;
}): Promise<ApiKeyRateLimitOverride> {
  const { apiKeyId, maxRequests, windowMs, reason, createdBy, expiresAt } = options;

  const { rows } = await query(
    `INSERT INTO api_key_rate_limit_overrides (api_key_id, max_requests, window_ms, reason, created_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (api_key_id)
     DO UPDATE SET
       max_requests = EXCLUDED.max_requests,
       window_ms = EXCLUDED.window_ms,
       reason = EXCLUDED.reason,
       created_by = EXCLUDED.created_by,
       expires_at = EXCLUDED.expires_at,
       updated_at = NOW()
     RETURNING id, api_key_id, max_requests, window_ms, reason, created_by, expires_at, created_at, updated_at`,
    [apiKeyId, maxRequests, windowMs, reason ?? null, createdBy ?? null, expiresAt ?? null],
  );

  const override = hydrateOverride(rows[0]);
  setCacheEntry(apiKeyId, override);
  return override;
}

export async function deleteRateLimitOverrideForApiKey(apiKeyId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM api_key_rate_limit_overrides WHERE api_key_id = $1', [apiKeyId]);
  clearApiKeyRateLimitOverrideCache(apiKeyId);
  return rowCount > 0;
}
