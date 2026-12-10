import { query } from './database.js';

/**
 * Enhance Plan.allowedApps semantics (repo-docs/enhance-oas3-api.yaml):
 * - unset / non-array → all current and future WebsiteAppKind values allowed
 * - array (including empty) → whitelist only
 */
export function planAllowsApp(
  features: { allowedApps?: unknown } | null | undefined,
  appKind: string,
): boolean {
  const allowed = features?.allowedApps;
  if (!Array.isArray(allowed)) return true;
  const kind = String(appKind ?? '').toLowerCase();
  if (!kind) return false;
  return allowed.some((a) => String(a).toLowerCase() === kind);
}

export function parseHostingPlanFeatures(value: unknown): { allowedApps?: unknown } {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return typeof parsed === 'object' && parsed ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' ? (value as { allowedApps?: unknown }) : {};
}

/** Load synced plan features for a hosting subscription's plan_id. Missing plan → {}. */
export async function getHostingPlanFeaturesForPlanId(
  planId: string | null | undefined,
): Promise<{ allowedApps?: unknown }> {
  if (!planId || typeof planId !== 'string') return {};
  const result = await query(`SELECT features FROM hosting_plans WHERE id = $1`, [planId]);
  return parseHostingPlanFeatures(result.rows[0]?.features);
}

export function appKindFromPayload(body: { app?: unknown; kind?: unknown } | null | undefined): string {
  return String(body?.app ?? body?.kind ?? '').trim();
}
