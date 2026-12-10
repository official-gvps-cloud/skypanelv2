/**
 * FraudLabsPro IP decisions — trusted bypass and blocked enforcement.
 *
 * Replaces rate_limit_ip_rules / FraudBlockService. Trusted rows short-circuit
 * fraudGate and FLP HTTP screening. FLP upserts never overwrite a trusted row.
 */

import { query } from '../lib/database.js';
import { sanitizeIP } from '../lib/ipDetection.js';

export type FraudIpDecisionType = 'trusted' | 'blocked';
export type FraudIpDecisionOrigin = 'manual' | 'fraudlabspro';
export type FraudRiskCategory =
  | 'manual'
  | 'vpn'
  | 'proxy'
  | 'tor'
  | 'high_score'
  | 'fraud'
  | 'disposable_email';

export interface FraudIpDecision {
  id: string;
  ipAddress: string;
  decision: FraudIpDecisionType;
  origin: FraudIpDecisionOrigin;
  reason: string | null;
  riskCategory: FraudRiskCategory | null;
  fraudCheckId: string | null;
  createdBy: string | null;
  createdByEmail?: string | null;
  createdByName?: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type FraudIpDecisionSummary = FraudIpDecision;

export class TrustedIpConflictError extends Error {
  readonly code = 'trusted_ip_conflict';
  readonly ipAddress: string;

  constructor(ipAddress: string) {
    super(`A trusted IP decision already exists for ${ipAddress} and cannot be overwritten by FraudLabsPro`);
    this.name = 'TrustedIpConflictError';
    this.ipAddress = ipAddress;
  }
}

const CACHE_TTL_MS = 30_000;
const decisionCache = new Map<string, { expiresAt: number; value: FraudIpDecision | null }>();

const ESCALATION_WINDOW_HOURS = 24;
const ESCALATION_THRESHOLD = 3;

function isMissingDecisionTable(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes('relation') &&
    message.includes('fraud_ip_decisions') &&
    message.includes('does not exist')
  );
}

function normalizeIp(ipAddress: string): string {
  return sanitizeIP(ipAddress).trim();
}

function mapDecisionRow(row: any): FraudIpDecision {
  return {
    id: row.id,
    ipAddress: String(row.ip_address),
    decision: row.decision,
    origin: row.origin,
    reason: row.reason ?? null,
    riskCategory: row.risk_category ?? null,
    fraudCheckId: row.fraud_check_id ?? null,
    createdBy: row.created_by ?? null,
    createdByEmail: row.created_by_email ?? null,
    createdByName: row.created_by_name ?? null,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export function clearFraudIpDecisionCache(ipAddress?: string): void {
  if (!ipAddress) {
    decisionCache.clear();
    return;
  }
  decisionCache.delete(normalizeIp(ipAddress));
}

export function riskCategoryFromResult(
  result: {
    isVpn?: boolean;
    isProxy?: boolean;
    isTor?: boolean;
    isDisposableEmail?: boolean;
  },
  type: 'registration' | 'payment',
): FraudRiskCategory {
  if (type === 'payment') return 'fraud';
  if (result.isVpn) return 'vpn';
  if (result.isProxy) return 'proxy';
  if (result.isTor) return 'tor';
  if (result.isDisposableEmail) return 'disposable_email';
  return 'high_score';
}

export async function getActiveFraudIpDecision(ipAddress: string): Promise<FraudIpDecision | null> {
  const ip = normalizeIp(ipAddress);
  if (!ip) return null;

  const cached = decisionCache.get(ip);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const result = await query(
      `SELECT id, ip_address::text AS ip_address, decision, origin, reason, risk_category,
              fraud_check_id, created_by, expires_at, created_at, updated_at
       FROM fraud_ip_decisions
       WHERE ip_address = $1::inet
         AND (expires_at IS NULL OR expires_at > NOW())
       LIMIT 1`,
      [ip],
    );
    const value = result.rows[0] ? mapDecisionRow(result.rows[0]) : null;
    decisionCache.set(ip, { value, expiresAt: Date.now() + CACHE_TTL_MS });
    return value;
  } catch (error) {
    if (isMissingDecisionTable(error)) {
      decisionCache.set(ip, { value: null, expiresAt: Date.now() + CACHE_TTL_MS });
      return null;
    }
    throw error;
  }
}

export async function isTrustedIp(ipAddress: string): Promise<boolean> {
  const decision = await getActiveFraudIpDecision(ipAddress);
  return decision?.decision === 'trusted';
}

export async function isBlockedIp(ipAddress: string): Promise<boolean> {
  const decision = await getActiveFraudIpDecision(ipAddress);
  return decision?.decision === 'blocked';
}

export async function getFraudIpDecisionStatus(ipAddress: string): Promise<{
  blocked: boolean;
  trusted: boolean;
  reason: string | null;
  riskCategory: FraudRiskCategory | null;
  origin: FraudIpDecisionOrigin | null;
}> {
  const decision = await getActiveFraudIpDecision(ipAddress);
  return {
    blocked: decision?.decision === 'blocked',
    trusted: decision?.decision === 'trusted',
    reason: decision?.reason ?? null,
    riskCategory: decision?.riskCategory ?? null,
    origin: decision?.origin ?? null,
  };
}

export async function listActiveFraudIpDecisions(): Promise<FraudIpDecisionSummary[]> {
  try {
    const result = await query(
      `SELECT d.id, d.ip_address::text AS ip_address, d.decision, d.origin, d.reason,
              d.risk_category, d.fraud_check_id, d.created_by, d.expires_at, d.created_at, d.updated_at,
              u.email AS created_by_email, u.name AS created_by_name
       FROM fraud_ip_decisions d
       LEFT JOIN users u ON u.id = d.created_by
       WHERE d.expires_at IS NULL OR d.expires_at > NOW()
       ORDER BY d.updated_at DESC`,
    );
    return result.rows.map(mapDecisionRow);
  } catch (error) {
    if (isMissingDecisionTable(error)) return [];
    throw error;
  }
}

export async function listFraudIpDecisionsPage(options: {
  limit?: number;
  offset?: number;
  q?: string | null;
  decision?: FraudIpDecisionType | null;
  origin?: FraudIpDecisionOrigin | null;
} = {}): Promise<{
  decisions: FraudIpDecisionSummary[];
  total: number;
  summary: { total: number; blocked: number; trusted: number };
}> {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 200);
  const offset = Math.max(options.offset ?? 0, 0);
  const q = options.q?.trim() || null;
  const decision = options.decision ?? null;
  const origin = options.origin ?? null;

  const empty = {
    decisions: [] as FraudIpDecisionSummary[],
    total: 0,
    summary: { total: 0, blocked: 0, trusted: 0 },
  };

  try {
    const filters: string[] = ['(d.expires_at IS NULL OR d.expires_at > NOW())'];
    const params: unknown[] = [];
    if (q) {
      params.push(`%${q}%`);
      filters.push(`(d.ip_address::text ILIKE $${params.length} OR COALESCE(d.reason, '') ILIKE $${params.length})`);
    }
    if (decision) {
      params.push(decision);
      filters.push(`d.decision = $${params.length}`);
    }
    if (origin) {
      params.push(origin);
      filters.push(`d.origin = $${params.length}`);
    }
    const where = filters.join(' AND ');

    const summaryResult = await query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE decision = 'blocked')::int AS blocked,
         COUNT(*) FILTER (WHERE decision = 'trusted')::int AS trusted
       FROM fraud_ip_decisions
       WHERE expires_at IS NULL OR expires_at > NOW()`,
    );

    const countResult = await query(
      `SELECT COUNT(*)::int AS total
       FROM fraud_ip_decisions d
       WHERE ${where}`,
      params,
    );

    const listParams = [...params, limit, offset];
    const listResult = await query(
      `SELECT d.id, d.ip_address::text AS ip_address, d.decision, d.origin, d.reason,
              d.risk_category, d.fraud_check_id, d.created_by, d.expires_at, d.created_at, d.updated_at,
              u.email AS created_by_email, u.name AS created_by_name
       FROM fraud_ip_decisions d
       LEFT JOIN users u ON u.id = d.created_by
       WHERE ${where}
       ORDER BY d.updated_at DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      decisions: listResult.rows.map(mapDecisionRow),
      total: countResult.rows[0]?.total ?? 0,
      summary: {
        total: summaryResult.rows[0]?.total ?? 0,
        blocked: summaryResult.rows[0]?.blocked ?? 0,
        trusted: summaryResult.rows[0]?.trusted ?? 0,
      },
    };
  } catch (error) {
    if (isMissingDecisionTable(error)) return empty;
    throw error;
  }
}

export async function persistFlpBlock(opts: {
  ipAddress: string;
  reason: string;
  riskCategory: FraudRiskCategory;
  fraudCheckId: string;
  createdBy?: string | null;
}): Promise<FraudIpDecision> {
  const ip = normalizeIp(opts.ipAddress);
  if (!ip) {
    throw new Error('A valid IP address is required');
  }

  try {
    const result = await query(
      `INSERT INTO fraud_ip_decisions (
         ip_address, decision, origin, reason, risk_category, fraud_check_id, created_by, expires_at
       ) VALUES (
         $1::inet, 'blocked', 'fraudlabspro', $2, $3, $4, $5, NULL
       )
       ON CONFLICT (ip_address) DO UPDATE SET
         decision = EXCLUDED.decision,
         origin = EXCLUDED.origin,
         reason = EXCLUDED.reason,
         risk_category = EXCLUDED.risk_category,
         fraud_check_id = EXCLUDED.fraud_check_id,
         updated_at = NOW()
       WHERE fraud_ip_decisions.decision IS DISTINCT FROM 'trusted'
       RETURNING id, ip_address::text AS ip_address, decision, origin, reason, risk_category,
                 fraud_check_id, created_by, expires_at, created_at, updated_at`,
      [ip, opts.reason, opts.riskCategory, opts.fraudCheckId, opts.createdBy ?? null],
    );

    if (!result.rows[0]) {
      throw new TrustedIpConflictError(ip);
    }

    const mapped = mapDecisionRow(result.rows[0]);
    clearFraudIpDecisionCache(ip);
    return mapped;
  } catch (error) {
    if (error instanceof TrustedIpConflictError) throw error;
    if (isMissingDecisionTable(error)) {
      throw new Error('Fraud IP decisions table is not available');
    }
    throw error;
  }
}

export async function upsertAdminFraudIpDecision(opts: {
  ipAddress: string;
  decision: FraudIpDecisionType;
  reason?: string | null;
  riskCategory?: FraudRiskCategory | null;
  fraudCheckId?: string | null;
  createdBy?: string | null;
  expiresAt?: Date | null;
}): Promise<FraudIpDecision> {
  const ip = normalizeIp(opts.ipAddress);
  if (!ip) {
    throw new Error('A valid IP address is required');
  }

  const origin: FraudIpDecisionOrigin = 'manual';
  const riskCategory = opts.riskCategory ?? (opts.decision === 'trusted' ? 'manual' : 'manual');

  const result = await query(
    `INSERT INTO fraud_ip_decisions (
       ip_address, decision, origin, reason, risk_category, fraud_check_id, created_by, expires_at
     ) VALUES (
       $1::inet, $2, $3, $4, $5, $6, $7, $8
     )
     ON CONFLICT (ip_address) DO UPDATE SET
       decision = EXCLUDED.decision,
       origin = EXCLUDED.origin,
       reason = EXCLUDED.reason,
       risk_category = EXCLUDED.risk_category,
       fraud_check_id = EXCLUDED.fraud_check_id,
       created_by = COALESCE(EXCLUDED.created_by, fraud_ip_decisions.created_by),
       expires_at = EXCLUDED.expires_at,
       updated_at = NOW()
     RETURNING id, ip_address::text AS ip_address, decision, origin, reason, risk_category,
               fraud_check_id, created_by, expires_at, created_at, updated_at`,
    [
      ip,
      opts.decision,
      origin,
      opts.reason ?? null,
      riskCategory,
      opts.fraudCheckId ?? null,
      opts.createdBy ?? null,
      opts.expiresAt ?? null,
    ],
  );

  const mapped = mapDecisionRow(result.rows[0]);
  clearFraudIpDecisionCache(ip);
  return mapped;
}

export async function removeLinkedFlpBlock(fraudCheckId: string): Promise<boolean> {
  const result = await query(
    `DELETE FROM fraud_ip_decisions
     WHERE fraud_check_id = $1
       AND decision = 'blocked'
       AND origin = 'fraudlabspro'
     RETURNING ip_address::text AS ip_address`,
    [fraudCheckId],
  );
  for (const row of result.rows) {
    clearFraudIpDecisionCache(row.ip_address);
  }
  return result.rowCount > 0;
}

export async function deleteFraudIpDecision(id: string): Promise<FraudIpDecision | null> {
  const result = await query(
    `DELETE FROM fraud_ip_decisions
     WHERE id = $1
     RETURNING id, ip_address::text AS ip_address, decision, origin, reason, risk_category,
               fraud_check_id, created_by, expires_at, created_at, updated_at`,
    [id],
  );
  if (!result.rows[0]) return null;
  const mapped = mapDecisionRow(result.rows[0]);
  clearFraudIpDecisionCache(mapped.ipAddress);
  return mapped;
}

export async function getFraudIpDecisionById(id: string): Promise<FraudIpDecision | null> {
  const result = await query(
    `SELECT d.id, d.ip_address::text AS ip_address, d.decision, d.origin, d.reason,
            d.risk_category, d.fraud_check_id, d.created_by, d.expires_at, d.created_at, d.updated_at,
            u.email AS created_by_email, u.name AS created_by_name
     FROM fraud_ip_decisions d
     LEFT JOIN users u ON u.id = d.created_by
     WHERE d.id = $1`,
    [id],
  );
  return result.rows[0] ? mapDecisionRow(result.rows[0]) : null;
}

/**
 * After recording a screen, auto-block an IP that has piled up blocked/flagged
 * checks in the last 24 hours. Linked to the triggering check. Never overwrites trust.
 */
export async function evaluateAndEscalate(
  ipAddress: string,
  opts: { userId?: string; organizationId?: string; fraudCheckId?: string } = {},
): Promise<void> {
  const ip = normalizeIp(ipAddress);
  if (!ip) return;

  const existing = await getActiveFraudIpDecision(ip);
  if (existing?.decision === 'trusted' || existing?.decision === 'blocked') {
    return;
  }

  const { rows } = await query(
    `SELECT COUNT(*)::int AS cnt
     FROM fraud_checks
     WHERE ip_address = $1::inet
       AND created_at > NOW() - INTERVAL '${ESCALATION_WINDOW_HOURS} hours'
       AND action_taken IN ('blocked', 'flagged')`,
    [ip],
  );
  const count = rows[0]?.cnt ?? 0;
  if (count < ESCALATION_THRESHOLD) return;
  if (!opts.fraudCheckId) return;

  try {
    await persistFlpBlock({
      ipAddress: ip,
      reason: `${count} blocked/flagged FraudLabsPro checks in ${ESCALATION_WINDOW_HOURS}h`,
      riskCategory: 'high_score',
      fraudCheckId: opts.fraudCheckId,
      createdBy: opts.userId ?? null,
    });
  } catch (error) {
    if (error instanceof TrustedIpConflictError) return;
    throw error;
  }
}
