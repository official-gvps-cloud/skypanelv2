/**
 * FraudLabsPro screening for registration and wallet funding.
 *
 * Trusted IPs skip HTTP and check insertion. Every other screen is recorded
 * synchronously and returns a local check id. Automatic blocks write
 * fraud_ip_decisions with origin=fraudlabspro and cannot overwrite trust.
 */

import { query } from '../lib/database.js';
import { config } from '../config/index.js';
import { logActivity } from './activityLogger.js';
import {
  evaluateAndEscalate,
  getActiveFraudIpDecision,
  persistFlpBlock,
  riskCategoryFromResult,
  TrustedIpConflictError,
  type FraudRiskCategory,
} from './fraudIpDecisionService.js';

const FLP_SCREEN_URL = 'https://api.fraudlabspro.com/v2/order/screen';
const FLP_FEEDBACK_URL = 'https://api.fraudlabspro.com/v2/order/feedback';

export const PAYMENT_MODE = {
  CREDIT_CARD: 'credit_card',
  PAYPAL: 'paypal',
  OTHER: 'other',
} as const;

export type PaymentMode = (typeof PAYMENT_MODE)[keyof typeof PAYMENT_MODE];

export interface FraudCheckResult {
  action: 'allowed' | 'flagged' | 'blocked';
  score: number;
  status: string;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  isDisposableEmail: boolean;
  countryCode?: string;
  reason?: string;
  fraudlabsproId?: string;
  checkId?: string;
  skipped?: boolean;
  trusted?: boolean;
  failClosed?: boolean;
}

export interface ScreenPaymentParams {
  ip: string;
  email?: string;
  amount: number;
  currency?: string;
  orderId?: string;
  userId?: string;
  organizationId?: string;
  paymentMode?: PaymentMode;
  card?: { bin?: string; last4?: string };
  billing?: {
    firstName?: string;
    lastName?: string;
    country?: string;
    city?: string;
    state?: string;
    postcode?: string;
    address?: string;
  };
}

interface FlpParsedResponse {
  fraudlabsproId?: string;
  score: number;
  status: string;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  isDisposableEmail: boolean;
  countryCode?: string;
  raw: Record<string, unknown>;
}

export interface FraudLabsProSettings {
  enabled: boolean;
  rejectScore: number;
  rejectVpn: boolean;
  rejectProxy: boolean;
  rejectTor: boolean;
  rejectDisposableEmail: boolean;
  flaggedPaymentAction: 'deny' | 'suspend';
}

const SETTINGS_CACHE_TTL_MS = 30_000;
let settingsCache: { value: FraudLabsProSettings; expiresAt: number } | null = null;

export function invalidateFraudLabsProSettingsCache(): void {
  settingsCache = null;
}

function envBool(value: unknown, fallback: boolean): boolean {
  if (value === true || value === 'true' || value === '1') return true;
  if (value === false || value === 'false' || value === '0') return false;
  return fallback;
}

function envSettings(): FraudLabsProSettings {
  return {
    enabled: Boolean(config.FRAUDLABSPRO_ENABLED && config.FRAUDLABSPRO_API_KEY),
    rejectScore: Number(config.FRAUDLABSPRO_REJECT_SCORE) || 80,
    rejectVpn: Boolean(config.FRAUDLABSPRO_REJECT_VPN),
    rejectProxy: Boolean(config.FRAUDLABSPRO_REJECT_PROXY),
    rejectTor: Boolean(config.FRAUDLABSPRO_REJECT_TOR),
    rejectDisposableEmail: Boolean(config.FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL),
    flaggedPaymentAction: 'deny',
  };
}

export class FlpResponseError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'FlpResponseError';
    this.status = status;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function flagYes(value: unknown): boolean {
  if (value === true || value === 1) return true;
  if (typeof value === 'string') {
    const normalized = value.trim().toUpperCase();
    return normalized === 'Y' || normalized === 'YES' || normalized === 'TRUE' || normalized === '1';
  }
  return false;
}

function readString(raw: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function readScore(raw: Record<string, unknown>): number | null {
  const value = raw.fraudlabspro_score ?? raw.score ?? raw.fraudlabsproScore;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function parseFlpResponse(body: unknown): FlpParsedResponse {
  const raw = asRecord(body);
  if (!raw) {
    throw new FlpResponseError('FraudLabsPro returned a malformed response');
  }

  const errorMessage = readString(raw, 'error', 'message');
  const fraudlabsproId = readString(raw, 'fraudlabspro_id', 'id');
  const score = readScore(raw);
  const hasSignal =
    fraudlabsproId !== undefined ||
    score !== null ||
    'is_vpn' in raw ||
    'isVpn' in raw ||
    'is_proxy' in raw ||
    'isProxy' in raw ||
    'is_tor' in raw ||
    'isTor' in raw;

  if (!hasSignal) {
    throw new FlpResponseError(errorMessage || 'FraudLabsPro returned a malformed response');
  }

  return {
    fraudlabsproId,
    score: score ?? 0,
    status: (readString(raw, 'fraudlabspro_status', 'status') || 'unknown').toLowerCase(),
    isVpn: flagYes(raw.is_vpn ?? raw.isVpn),
    isProxy: flagYes(raw.is_proxy ?? raw.isProxy),
    isTor: flagYes(raw.is_tor ?? raw.isTor),
    isDisposableEmail: flagYes(
      raw.is_disposable_email ??
        raw.email_domain_blacklist ??
        raw.email_blacklist ??
        raw.isDisposableEmail,
    ),
    countryCode: readString(raw, 'ip_country', 'country', 'ip_country_code'),
    raw,
  };
}

function applyPolicy(
  parsed: FlpParsedResponse,
  settings: FraudLabsProSettings,
): FraudCheckResult {
  const base: FraudCheckResult = {
    action: 'allowed',
    score: parsed.score,
    status: parsed.status,
    isVpn: parsed.isVpn,
    isProxy: parsed.isProxy,
    isTor: parsed.isTor,
    isDisposableEmail: parsed.isDisposableEmail,
    countryCode: parsed.countryCode,
    fraudlabsproId: parsed.fraudlabsproId,
  };

  if (settings.rejectVpn && parsed.isVpn) {
    return { ...base, action: 'blocked', status: 'reject', reason: 'VPN usage detected' };
  }
  if (settings.rejectProxy && parsed.isProxy) {
    return { ...base, action: 'blocked', status: 'reject', reason: 'Proxy usage detected' };
  }
  if (settings.rejectTor && parsed.isTor) {
    return { ...base, action: 'blocked', status: 'reject', reason: 'TOR usage detected' };
  }
  if (settings.rejectDisposableEmail && parsed.isDisposableEmail) {
    return { ...base, action: 'blocked', status: 'reject', reason: 'Disposable email detected' };
  }
  if (parsed.score >= settings.rejectScore) {
    return {
      ...base,
      action: 'blocked',
      status: 'reject',
      reason: `Fraud score ${parsed.score} exceeds threshold ${settings.rejectScore}`,
    };
  }
  if (parsed.status === 'reject') {
    return { ...base, action: 'blocked', status: 'reject', reason: 'FraudLabsPro rejected this request' };
  }
  if (parsed.status === 'review' || (parsed.score >= 40 && parsed.score < settings.rejectScore)) {
    return { ...base, action: 'flagged', status: 'review', reason: 'Flagged for manual review' };
  }
  return { ...base, action: 'allowed', status: 'approve' };
}

function trustedResult(): FraudCheckResult {
  return {
    action: 'allowed',
    score: 0,
    status: 'approve',
    isVpn: false,
    isProxy: false,
    isTor: false,
    isDisposableEmail: false,
    skipped: true,
    trusted: true,
  };
}

function blockedDecisionResult(reason: string | null): FraudCheckResult {
  return {
    action: 'blocked',
    score: 0,
    status: 'reject',
    isVpn: false,
    isProxy: false,
    isTor: false,
    isDisposableEmail: false,
    reason: reason || 'Access blocked by security policy',
    skipped: true,
  };
}

function failClosedResult(reason: string): FraudCheckResult {
  return {
    action: 'blocked',
    score: 0,
    status: 'reject',
    isVpn: false,
    isProxy: false,
    isTor: false,
    isDisposableEmail: false,
    reason,
    failClosed: true,
  };
}

function allowedDisabledResult(): FraudCheckResult {
  return {
    action: 'allowed',
    score: 0,
    status: 'approve',
    isVpn: false,
    isProxy: false,
    isTor: false,
    isDisposableEmail: false,
    skipped: true,
  };
}

async function postFlp(url: string, body: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    throw new FlpResponseError(
      `FraudLabsPro returned a non-JSON response (${response.status})`,
      response.status,
    );
  }
  if (!response.ok) {
    const record = asRecord(parsed);
    const message = record ? readString(record, 'error', 'message') : null;
    throw new FlpResponseError(
      message || `FraudLabsPro request failed (${response.status})`,
      response.status,
    );
  }
  return parsed;
}

async function recordCheck(opts: {
  userId?: string;
  organizationId?: string;
  checkType: 'registration' | 'payment';
  ip: string;
  email?: string;
  amount?: number;
  currency?: string;
  paymentOrderId?: string;
  result: FraudCheckResult;
  raw?: Record<string, unknown> | null;
}): Promise<string> {
  const insert = await query(
    `INSERT INTO fraud_checks (
       user_id, organization_id, check_type, ip_address, email,
       amount, currency, score, status, is_vpn, is_proxy, is_tor, is_disposable_email,
       raw_response, action_taken, fraudlabspro_id, decision_reason, initial_action, payment_order_id
     ) VALUES (
       $1, $2, $3, $4::inet, $5,
       $6, $7, $8, $9, $10, $11, $12, $13,
       $14, $15, $16, $17, $15, $18
     )
     RETURNING id`,
    [
      opts.userId ?? null,
      opts.organizationId ?? null,
      opts.checkType,
      opts.ip,
      opts.email ?? null,
      opts.amount ?? null,
      opts.currency ?? null,
      opts.result.score,
      opts.result.status,
      opts.result.isVpn,
      opts.result.isProxy,
      opts.result.isTor,
      opts.result.isDisposableEmail,
      opts.raw ? JSON.stringify(opts.raw) : null,
      opts.result.action,
      opts.result.fraudlabsproId ?? null,
      opts.result.reason ?? null,
      opts.paymentOrderId ?? null,
    ],
  );
  return insert.rows[0].id as string;
}

function resultFromCheckRow(row: any): FraudCheckResult {
  return {
    action: row.action_taken,
    score: Number(row.score ?? 0),
    status: row.status,
    isVpn: Boolean(row.is_vpn),
    isProxy: Boolean(row.is_proxy),
    isTor: Boolean(row.is_tor),
    isDisposableEmail: Boolean(row.is_disposable_email),
    reason: row.decision_reason ?? undefined,
    fraudlabsproId: row.fraudlabspro_id ?? undefined,
    checkId: row.id,
  };
}

async function persistAutomaticBlock(
  ip: string,
  result: FraudCheckResult,
  checkType: 'registration' | 'payment',
): Promise<void> {
  if (result.action !== 'blocked' || result.failClosed || result.skipped || !result.checkId) {
    return;
  }
  try {
    await persistFlpBlock({
      ipAddress: ip,
      reason: result.reason || 'FraudLabsPro block',
      riskCategory: riskCategoryFromResult(result, checkType),
      fraudCheckId: result.checkId,
    });
  } catch (error) {
    if (error instanceof TrustedIpConflictError) {
      console.warn('FraudLabsPro block skipped because the IP is trusted:', ip);
      return;
    }
    throw error;
  }
}

async function afterRecordedScreen(
  ip: string,
  result: FraudCheckResult,
  checkType: 'registration' | 'payment',
  opts: { userId?: string; organizationId?: string } = {},
): Promise<void> {
  await persistAutomaticBlock(ip, result, checkType);
  try {
    await evaluateAndEscalate(ip, {
      userId: opts.userId,
      organizationId: opts.organizationId,
      fraudCheckId: result.checkId,
    });
  } catch (error) {
    if (error instanceof TrustedIpConflictError) return;
    console.error('FraudLabsPro escalation failed:', error);
  }
}

export class FraudLabsProService {
  static isEnabled(): boolean {
    return Boolean(config.FRAUDLABSPRO_ENABLED && config.FRAUDLABSPRO_API_KEY);
  }

  static async getEffectiveSettings(): Promise<FraudLabsProSettings> {
    if (settingsCache && settingsCache.expiresAt > Date.now()) {
      return settingsCache.value;
    }

    const defaults = envSettings();
    try {
      const result = await query(
        `SELECT value FROM platform_settings WHERE key = 'fraudlabspro' LIMIT 1`,
      );
      const stored = result.rows[0]?.value;
      const merged: FraudLabsProSettings = {
        enabled: envBool(stored?.enabled, defaults.enabled) && Boolean(config.FRAUDLABSPRO_API_KEY),
        rejectScore: Number(stored?.rejectScore ?? defaults.rejectScore) || defaults.rejectScore,
        rejectVpn: envBool(stored?.rejectVpn, defaults.rejectVpn),
        rejectProxy: envBool(stored?.rejectProxy, defaults.rejectProxy),
        rejectTor: envBool(stored?.rejectTor, defaults.rejectTor),
        rejectDisposableEmail: envBool(stored?.rejectDisposableEmail, defaults.rejectDisposableEmail),
        flaggedPaymentAction: stored?.flaggedPaymentAction === 'suspend' ? 'suspend' : 'deny',
      };
      settingsCache = { value: merged, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
      return merged;
    } catch (error) {
      console.error('Failed to load FraudLabsPro settings:', error);
      settingsCache = { value: defaults, expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS };
      return defaults;
    }
  }

  static async saveSettings(next: Partial<FraudLabsProSettings>, actorUserId?: string | null): Promise<FraudLabsProSettings> {
    const current = await FraudLabsProService.getEffectiveSettings();
    const merged: FraudLabsProSettings = {
      enabled: next.enabled ?? current.enabled,
      rejectScore: next.rejectScore ?? current.rejectScore,
      rejectVpn: next.rejectVpn ?? current.rejectVpn,
      rejectProxy: next.rejectProxy ?? current.rejectProxy,
      rejectTor: next.rejectTor ?? current.rejectTor,
      rejectDisposableEmail: next.rejectDisposableEmail ?? current.rejectDisposableEmail,
      flaggedPaymentAction: next.flaggedPaymentAction ?? current.flaggedPaymentAction,
    };

    await query(
      `INSERT INTO platform_settings (key, value, updated_at)
       VALUES ('fraudlabspro', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(merged)],
    );
    invalidateFraudLabsProSettingsCache();

    if (actorUserId) {
      await logActivity({
        userId: actorUserId,
        eventType: 'platform_settings.update',
        entityType: 'platform_settings',
        entityId: 'fraudlabspro',
        message: 'Updated FraudLabsPro configuration',
        status: 'success',
        metadata: { settings: merged },
      }).catch((err) => console.warn('Failed to log FraudLabsPro settings update:', err));
    }

    return FraudLabsProService.getEffectiveSettings();
  }

  static async screenRegistration(
    ip: string,
    email?: string,
    extra: { userId?: string; organizationId?: string } = {},
  ): Promise<FraudCheckResult> {
    const existing = await getActiveFraudIpDecision(ip);
    if (existing?.decision === 'trusted') return trustedResult();
    if (existing?.decision === 'blocked') return blockedDecisionResult(existing.reason);

    const settings = await FraudLabsProService.getEffectiveSettings();
    if (!settings.enabled || !config.FRAUDLABSPRO_API_KEY) {
      return allowedDisabledResult();
    }

    try {
      const raw = await postFlp(FLP_SCREEN_URL, {
        key: config.FRAUDLABSPRO_API_KEY,
        ip,
        email,
        format: 'json',
      });
      const parsed = parseFlpResponse(raw);
      const result = applyPolicy(parsed, settings);
      result.checkId = await recordCheck({
        userId: extra.userId,
        organizationId: extra.organizationId,
        checkType: 'registration',
        ip,
        email,
        result,
        raw: parsed.raw,
      });
      await afterRecordedScreen(ip, result, 'registration', extra);
      return result;
    } catch (error) {
      console.error('FraudLabsPro registration screen failed:', error);
      const result = failClosedResult(
        'Fraud screening is temporarily unavailable (fail-closed)',
      );
      try {
        result.checkId = await recordCheck({
          checkType: 'registration',
          ip,
          email,
          result,
          raw: { error: error instanceof Error ? error.message : String(error) },
        });
      } catch (recordError) {
        console.error('Failed to record fail-closed registration check:', recordError);
      }
      return result;
    }
  }

  static async screenPayment(params: ScreenPaymentParams): Promise<FraudCheckResult> {
    const existing = await getActiveFraudIpDecision(params.ip);
    if (existing?.decision === 'trusted') return trustedResult();
    if (existing?.decision === 'blocked') return blockedDecisionResult(existing.reason);

    const settings = await FraudLabsProService.getEffectiveSettings();
    if (!settings.enabled || !config.FRAUDLABSPRO_API_KEY) {
      return allowedDisabledResult();
    }

    const paymentMode = params.paymentMode || PAYMENT_MODE.OTHER;
    const body: Record<string, unknown> = {
      key: config.FRAUDLABSPRO_API_KEY,
      ip: params.ip,
      email: params.email,
      amount: String(params.amount),
      currency: params.currency || 'USD',
      payment_mode: paymentMode,
      format: 'json',
    };
    if (params.orderId) body.user_order_id = params.orderId;
    if (params.card?.bin) body.bin = params.card.bin;
    if (params.billing?.firstName) body.bill_first_name = params.billing.firstName;
    if (params.billing?.lastName) body.bill_last_name = params.billing.lastName;
    if (params.billing?.country) body.bill_country = params.billing.country;
    if (params.billing?.city) body.bill_city = params.billing.city;
    if (params.billing?.state) body.bill_state = params.billing.state;
    if (params.billing?.postcode) body.bill_postcode = params.billing.postcode;
    if (params.billing?.address) body.bill_addr = params.billing.address;

    try {
      const raw = await postFlp(FLP_SCREEN_URL, body);
      const parsed = parseFlpResponse(raw);
      const result = applyPolicy(parsed, settings);
      result.checkId = await recordCheck({
        userId: params.userId,
        organizationId: params.organizationId,
        checkType: 'payment',
        ip: params.ip,
        email: params.email,
        amount: params.amount,
        currency: params.currency || 'USD',
        paymentOrderId: params.orderId,
        result,
        raw: parsed.raw,
      });
      await afterRecordedScreen(params.ip, result, 'payment', {
        userId: params.userId,
        organizationId: params.organizationId,
      });
      return result;
    } catch (error) {
      console.error('FraudLabsPro payment screen failed:', error);
      const result = failClosedResult(
        'Fraud screening is temporarily unavailable (fail-closed)',
      );
      try {
        result.checkId = await recordCheck({
          userId: params.userId,
          organizationId: params.organizationId,
          checkType: 'payment',
          ip: params.ip,
          email: params.email,
          amount: params.amount,
          currency: params.currency || 'USD',
          paymentOrderId: params.orderId,
          result,
          raw: { error: error instanceof Error ? error.message : String(error) },
        });
      } catch (recordError) {
        console.error('Failed to record fail-closed payment check:', recordError);
      }
      return result;
    }
  }

  static async attachPaymentOrderId(checkId: string, paymentOrderId: string): Promise<void> {
    await query(
      `UPDATE fraud_checks
       SET payment_order_id = $2
       WHERE id = $1
         AND check_type = 'payment'`,
      [checkId, paymentOrderId],
    );
  }

  static async getPaymentScreenByOrderId(paymentOrderId: string): Promise<FraudCheckResult | null> {
    const result = await query(
      `SELECT id, action_taken, score, status, is_vpn, is_proxy, is_tor, is_disposable_email,
              decision_reason, fraudlabspro_id
       FROM fraud_checks
       WHERE payment_order_id = $1
         AND check_type = 'payment'
       ORDER BY created_at DESC
       LIMIT 1`,
      [paymentOrderId],
    );
    if (!result.rows[0]) return null;
    return resultFromCheckRow(result.rows[0]);
  }

  static async getCheckById(id: string): Promise<any | null> {
    const result = await query(
      `SELECT fc.*, u.email AS user_email, u.name AS user_name,
              o.name AS organization_name,
              reviewer.email AS reviewed_by_email, reviewer.name AS reviewed_by_name
       FROM fraud_checks fc
       LEFT JOIN users u ON u.id = fc.user_id
       LEFT JOIN organizations o ON o.id = fc.organization_id
       LEFT JOIN users reviewer ON reviewer.id = fc.reviewed_by
       WHERE fc.id = $1`,
      [id],
    );
    return result.rows[0] ?? null;
  }

  static async submitFeedback(
    fraudlabsproId: string,
    action: 'APPROVE' | 'REJECT',
    note?: string,
  ): Promise<boolean> {
    if (!config.FRAUDLABSPRO_API_KEY || !fraudlabsproId) return false;
    try {
      await postFlp(FLP_FEEDBACK_URL, {
        key: config.FRAUDLABSPRO_API_KEY,
        id: fraudlabsproId,
        action,
        note,
        format: 'json',
      });
      return true;
    } catch (error) {
      console.error('FraudLabsPro feedback failed:', error);
      return false;
    }
  }

  static async evaluateAbuseRisk(opts: {
    userId?: string | null;
    organizationId?: string | null;
  }): Promise<{ fraudChecks: number; rateLimitEvents: number; windowHours: number }> {
    const WINDOW_HOURS = 24;
    const userId = opts.userId ?? null;
    const organizationId = opts.organizationId ?? null;
    const [fraudResult, rateLimitResult] = await Promise.all([
      query(
        `SELECT COUNT(*)::int AS count
         FROM fraud_checks
         WHERE created_at > NOW() - INTERVAL '${WINDOW_HOURS} hours'
           AND (($1::uuid IS NOT NULL AND user_id = $1) OR ($2::uuid IS NOT NULL AND organization_id = $2))`,
        [userId, organizationId],
      ),
      query(
        `SELECT COUNT(*)::int AS count
         FROM activity_logs
         WHERE created_at > NOW() - INTERVAL '${WINDOW_HOURS} hours'
           AND event_type = 'rate_limit_violation'
           AND (($1::uuid IS NOT NULL AND user_id = $1) OR ($2::uuid IS NOT NULL AND organization_id = $2))`,
        [userId, organizationId],
      ),
    ]);
    return {
      fraudChecks: fraudResult.rows[0]?.count ?? 0,
      rateLimitEvents: rateLimitResult.rows[0]?.count ?? 0,
      windowHours: WINDOW_HOURS,
    };
  }
}

export type { FraudRiskCategory };
