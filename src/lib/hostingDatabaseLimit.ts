/**
 * Mirror of the backend `DatabaseQuota` (api/lib/hostingDatabaseQuota.ts) returned
 * by GET /api/hosting/services/:id/database-capabilities under `databaseLimits.{mysql,postgresql}`.
 */
export interface DatabaseLimit {
  /** True when the plan enforces a finite cap (`total` is a non-negative integer). */
  limited: boolean;
  /** True when the resource has unlimited quota (`total` absent/null/-1). */
  unlimited: boolean;
  /** The plan cap, or null when unlimited. */
  total: number | null;
  /** Current number of databases in use (0 when unavailable). */
  usage: number;
}

/**
 * Whether creating one more database would hit the plan cap. `limit` may be null
 * when the backend couldn't determine a quota (fail-open: allow creation).
 */
export function isDatabaseLimitReached(limit: DatabaseLimit | null | undefined): boolean {
  if (!limit || !limit.limited || limit.total === null) return false;
  return limit.usage >= limit.total;
}

/**
 * Human-readable "usage / total" or just "N used" when unlimited. Used next to the
 * databases section header.
 */
export function formatDatabaseUsage(limit: DatabaseLimit | null | undefined): string | null {
  if (!limit) return null;
  if (limit.unlimited || limit.total === null) {
    return `${limit.usage} used`;
  }
  return `${limit.usage} / ${limit.total}`;
}
