/**
 * Unified first-order pricing: org discount_percent → coupon → exclusive tax.
 *
 * Used at single-price checkouts (wallet top-up, VPS create first hour,
 * hosting purchase, App Platform purchase). Recurring hourly/monthly ticks
 * keep catalog rates; coupons are not perpetual.
 *
 * Coupon redemption (uses_count++) runs on the same PoolClient as the
 * wallet `SELECT … FOR UPDATE` debit so a concurrent checkout cannot
 * double-spend max_uses.
 */

import type { PoolClient } from 'pg';
import { query } from '../lib/database.js';
import {
  isCheckoutCouponsEnabled,
  isCheckoutTaxEnabled,
} from './checkoutAdjustmentsToggle.js';

export type OrderKind = 'wallet' | 'vps' | 'hosting' | 'platform';
export type CouponDiscountType = 'percent' | 'fixed';

export type SqlClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number }>;
};

export class OrderPricingError extends Error {
  statusCode = 400;
  code: string;

  constructor(message: string, code = 'ORDER_PRICING') {
    super(message);
    this.name = 'OrderPricingError';
    this.code = code;
  }
}

export interface CouponRecord {
  id: string;
  code: string;
  description: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  validFrom: string | null;
  validUntil: string | null;
  maxUses: number | null;
  usesCount: number;
  maxUsesPerOrg: number | null;
  minSubtotal: number | null;
  appliesTo: 'all' | OrderKind;
  enabled: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaxRuleRecord {
  id: string;
  name: string;
  country: string;
  region: string | null;
  rate: number;
  enabled: boolean;
  priority: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderPriceBreakdown {
  subtotal: number;
  orgDiscountPercent: number;
  orgDiscountAmount: number;
  couponCode: string | null;
  couponId: string | null;
  couponDiscountAmount: number;
  discountedSubtotal: number;
  taxableAmount: number;
  taxRuleId: string | null;
  taxCountry: string | null;
  taxRegion: string | null;
  taxRatePercent: number;
  taxAmount: number;
  total: number;
}

export function parseCheckoutAdjustments(body: Record<string, unknown> | null | undefined): {
  couponCode: string | null;
  taxCountry: string | null;
  taxRegion: string | null;
} {
  const couponCode =
    typeof body?.couponCode === 'string' && body.couponCode.trim()
      ? body.couponCode.trim()
      : null;
  const taxCountry =
    typeof body?.taxCountry === 'string' && body.taxCountry.trim()
      ? body.taxCountry.trim()
      : null;
  const taxRegion =
    typeof body?.taxRegion === 'string' && body.taxRegion.trim()
      ? body.taxRegion.trim()
      : null;
  return { couponCode, taxCountry, taxRegion };
}

export interface QuoteOrderPriceInput {
  organizationId: string;
  subtotal: number;
  kind: OrderKind;
  couponCode?: string | null;
  taxCountry?: string | null;
  taxRegion?: string | null;
  now?: Date;
  db?: SqlClient;
}

const MONEY_DP = 6;

export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Number(amount.toFixed(MONEY_DP));
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

function normalizeCountry(country: string | null | undefined): string | null {
  if (typeof country !== 'string') return null;
  const trimmed = country.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeRegion(region: string | null | undefined): string | null {
  if (typeof region !== 'string') return null;
  const trimmed = region.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function mapCouponRow(row: Record<string, unknown>): CouponRecord {
  return {
    id: String(row.id),
    code: String(row.code || ''),
    description: row.description != null ? String(row.description) : null,
    discountType: row.discount_type === 'fixed' ? 'fixed' : 'percent',
    discountValue: asNumber(row.discount_value),
    validFrom: row.valid_from ? new Date(row.valid_from as string).toISOString() : null,
    validUntil: row.valid_until ? new Date(row.valid_until as string).toISOString() : null,
    maxUses: row.max_uses == null ? null : asNumber(row.max_uses),
    usesCount: asNumber(row.uses_count),
    maxUsesPerOrg: row.max_uses_per_org == null ? null : asNumber(row.max_uses_per_org),
    minSubtotal: row.min_subtotal == null ? null : asNumber(row.min_subtotal),
    appliesTo: (row.applies_to as CouponRecord['appliesTo']) || 'all',
    enabled: row.enabled !== false,
    createdBy: row.created_by != null ? String(row.created_by) : null,
    createdAt: row.created_at ? new Date(row.created_at as string).toISOString() : new Date(0).toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at as string).toISOString() : new Date(0).toISOString(),
  };
}

export function mapTaxRuleRow(row: Record<string, unknown>): TaxRuleRecord {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    country: String(row.country || '').toUpperCase(),
    region: row.region != null && String(row.region).trim() !== '' ? String(row.region) : null,
    rate: asNumber(row.rate),
    enabled: row.enabled !== false,
    priority: Math.trunc(asNumber(row.priority)),
    createdAt: row.created_at ? new Date(row.created_at as string).toISOString() : new Date(0).toISOString(),
    updatedAt: row.updated_at ? new Date(row.updated_at as string).toISOString() : new Date(0).toISOString(),
  };
}

/**
 * Pure pricing math. Org percent first, then coupon, then exclusive tax.
 */
export function computeOrderBreakdown(input: {
  subtotal: number;
  orgDiscountPercent?: number;
  coupon?: { id: string; code: string; discountType: CouponDiscountType; discountValue: number } | null;
  tax?: { id: string; country: string; region: string | null; rate: number } | null;
}): OrderPriceBreakdown {
  const subtotal = roundMoney(Math.max(0, asNumber(input.subtotal)));
  const orgDiscountPercent = Math.min(100, Math.max(0, asNumber(input.orgDiscountPercent)));
  const orgDiscountAmount = roundMoney(subtotal * (orgDiscountPercent / 100));
  const afterOrg = roundMoney(Math.max(0, subtotal - orgDiscountAmount));

  let couponDiscountAmount = 0;
  if (input.coupon) {
    if (input.coupon.discountType === 'percent') {
      const pct = Math.min(100, Math.max(0, asNumber(input.coupon.discountValue)));
      couponDiscountAmount = roundMoney(afterOrg * (pct / 100));
    } else {
      couponDiscountAmount = roundMoney(Math.min(afterOrg, Math.max(0, asNumber(input.coupon.discountValue))));
    }
  }
  const discountedSubtotal = roundMoney(Math.max(0, afterOrg - couponDiscountAmount));
  const taxRatePercent = Math.min(100, Math.max(0, asNumber(input.tax?.rate)));
  const taxAmount = roundMoney(discountedSubtotal * (taxRatePercent / 100));
  const total = roundMoney(discountedSubtotal + taxAmount);

  return {
    subtotal,
    orgDiscountPercent,
    orgDiscountAmount,
    couponCode: input.coupon?.code ?? null,
    couponId: input.coupon?.id ?? null,
    couponDiscountAmount,
    discountedSubtotal,
    taxableAmount: discountedSubtotal,
    taxRuleId: input.tax?.id ?? null,
    taxCountry: input.tax?.country ?? null,
    taxRegion: input.tax?.region ?? null,
    taxRatePercent,
    taxAmount,
    total,
  };
}

function assertCouponApplicable(
  coupon: CouponRecord,
  input: { kind: OrderKind; subtotal: number; organizationId: string; now: Date; orgUseCount: number },
): void {
  if (!coupon.enabled) {
    throw new OrderPricingError('This coupon is disabled', 'COUPON_DISABLED');
  }
  if (coupon.appliesTo !== 'all' && coupon.appliesTo !== input.kind) {
    throw new OrderPricingError('This coupon cannot be used on this product', 'COUPON_WRONG_PRODUCT');
  }
  if (coupon.validFrom && input.now < new Date(coupon.validFrom)) {
    throw new OrderPricingError('This coupon is not valid yet', 'COUPON_NOT_YET_VALID');
  }
  if (coupon.validUntil && input.now > new Date(coupon.validUntil)) {
    throw new OrderPricingError('This coupon has expired', 'COUPON_EXPIRED');
  }
  if (coupon.maxUses != null && coupon.usesCount >= coupon.maxUses) {
    throw new OrderPricingError('This coupon has reached its usage limit', 'COUPON_EXHAUSTED');
  }
  if (coupon.maxUsesPerOrg != null && input.orgUseCount >= coupon.maxUsesPerOrg) {
    throw new OrderPricingError('This organization has already used this coupon', 'COUPON_ORG_LIMIT');
  }
  if (coupon.minSubtotal != null && input.subtotal < coupon.minSubtotal) {
    throw new OrderPricingError(
      `This coupon requires a minimum subtotal of $${coupon.minSubtotal.toFixed(2)}`,
      'COUPON_MIN_SUBTOTAL',
    );
  }
}

async function loadOrgDiscountPercent(db: SqlClient, organizationId: string): Promise<number> {
  const result = await db.query(
    `SELECT discount_percent FROM organizations WHERE id = $1`,
    [organizationId],
  );
  const raw = result?.rows?.[0]?.discount_percent;
  const pct = asNumber(raw, 0);
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  return Math.min(100, pct);
}

/**
 * Specificity: country+region > country > wildcard `*`.
 * Higher `priority` wins ties at the same specificity.
 */
export function pickTaxRule(
  rules: TaxRuleRecord[],
  country: string | null,
  region: string | null,
): TaxRuleRecord | null {
  const enabled = rules.filter((rule) => rule.enabled);
  if (enabled.length === 0) return null;

  const countryNorm = country?.toUpperCase() ?? null;
  const regionNorm = region?.toLowerCase() ?? null;

  const score = (rule: TaxRuleRecord): number => {
    const ruleCountry = rule.country.toUpperCase();
    const ruleRegion = rule.region?.toLowerCase() ?? null;
    if (countryNorm && ruleCountry === countryNorm && regionNorm && ruleRegion === regionNorm) {
      return 300 + rule.priority;
    }
    if (countryNorm && ruleCountry === countryNorm && ruleRegion == null) {
      return 200 + rule.priority;
    }
    if (ruleCountry === '*') {
      return 100 + rule.priority;
    }
    return -1;
  };

  let best: TaxRuleRecord | null = null;
  let bestScore = -1;
  for (const rule of enabled) {
    const s = score(rule);
    if (s > bestScore) {
      best = rule;
      bestScore = s;
    }
  }
  return bestScore >= 0 ? best : null;
}

async function loadMatchingTaxRule(
  db: SqlClient,
  country: string | null,
  region: string | null,
): Promise<TaxRuleRecord | null> {
  const result = await db.query(
    `SELECT id, name, country, region, rate, enabled, priority, created_at, updated_at
     FROM tax_rules
     WHERE enabled = TRUE
       AND (
         lower(country) = '*'
         OR ($1::text IS NOT NULL AND lower(country) = lower($1))
       )`,
    [country],
  );
  const rules = (result?.rows || []).map((row: Record<string, unknown>) => mapTaxRuleRow(row));
  return pickTaxRule(rules, country, region);
}

async function loadCouponByCode(
  db: SqlClient,
  code: string,
  forUpdate: boolean,
): Promise<CouponRecord | null> {
  const sql = forUpdate
    ? `SELECT * FROM coupons WHERE lower(code) = lower($1) FOR UPDATE`
    : `SELECT * FROM coupons WHERE lower(code) = lower($1)`;
  const result = await db.query(sql, [code]);
  const row = result?.rows?.[0];
  return row ? mapCouponRow(row) : null;
}

async function countOrgRedemptions(
  db: SqlClient,
  couponId: string,
  organizationId: string,
): Promise<number> {
  const result = await db.query(
    `SELECT COUNT(*)::int AS n FROM coupon_redemptions
     WHERE coupon_id = $1 AND organization_id = $2`,
    [couponId, organizationId],
  );
  return asNumber(result?.rows?.[0]?.n, 0);
}

async function countOrgCouponClaims(
  db: SqlClient,
  couponId: string,
  organizationId: string,
): Promise<number> {
  const redeemed = await countOrgRedemptions(db, couponId, organizationId);
  const reserved = await db.query(
    `SELECT COUNT(*)::int AS n FROM checkout_quotes
     WHERE coupon_id = $1
       AND organization_id = $2
       AND coupon_reserved = TRUE
       AND redeemed_at IS NULL`,
    [couponId, organizationId],
  );
  return redeemed + asNumber(reserved?.rows?.[0]?.n, 0);
}

export async function listEnabledTaxCountries(): Promise<string[]> {
  const result = await query(
    `SELECT DISTINCT country FROM tax_rules WHERE enabled = TRUE ORDER BY country ASC`,
  );
  return (result.rows || [])
    .map((row: Record<string, unknown>) => String(row.country || '').trim().toUpperCase())
    .filter((country) => country === '*' || /^[A-Z]{2}$/.test(country));
}

export async function quoteOrderPrice(input: QuoteOrderPriceInput): Promise<OrderPriceBreakdown> {
  const db = input.db || { query };
  const subtotal = roundMoney(asNumber(input.subtotal));
  if (!(subtotal > 0)) {
    throw new OrderPricingError('Amount must be greater than zero', 'INVALID_SUBTOTAL');
  }

  const now = input.now ?? new Date();
  const couponsEnabled = await isCheckoutCouponsEnabled();
  const taxEnabled = await isCheckoutTaxEnabled();
  const taxCountry = taxEnabled ? normalizeCountry(input.taxCountry) : null;
  const taxRegion = taxEnabled ? normalizeRegion(input.taxRegion) : null;
  const orgDiscountPercent = await loadOrgDiscountPercent(db, input.organizationId);
  const tax = taxEnabled ? await loadMatchingTaxRule(db, taxCountry, taxRegion) : null;

  const rawCode = couponsEnabled && typeof input.couponCode === 'string' ? input.couponCode.trim() : '';
  let coupon: CouponRecord | null = null;
  if (rawCode) {
    coupon = await loadCouponByCode(db, rawCode, false);
    if (!coupon) {
      throw new OrderPricingError('Coupon code is not valid', 'COUPON_NOT_FOUND');
    }
    const orgUseCount = await countOrgCouponClaims(db, coupon.id, input.organizationId);
    assertCouponApplicable(coupon, {
      kind: input.kind,
      subtotal,
      organizationId: input.organizationId,
      now,
      orgUseCount,
    });
  }

  return computeOrderBreakdown({
    subtotal,
    orgDiscountPercent,
    coupon: coupon
      ? {
          id: coupon.id,
          code: coupon.code,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
        }
      : null,
    tax: tax
      ? { id: tax.id, country: tax.country, region: tax.region, rate: tax.rate }
      : null,
  });
}

export async function lockAndValidateCoupon(
  client: PoolClient | SqlClient,
  input: {
    couponCode: string;
    organizationId: string;
    kind: OrderKind;
    subtotal: number;
    now?: Date;
  },
): Promise<CouponRecord> {
  const coupon = await loadCouponByCode(client, input.couponCode, true);
  if (!coupon) {
    throw new OrderPricingError('Coupon code is not valid', 'COUPON_NOT_FOUND');
  }
  const orgUseCount = await countOrgCouponClaims(client, coupon.id, input.organizationId);
  assertCouponApplicable(coupon, {
    kind: input.kind,
    subtotal: input.subtotal,
    organizationId: input.organizationId,
    now: input.now ?? new Date(),
    orgUseCount,
  });
  return coupon;
}

/** Increment uses_count under the coupon row lock. Caller must already have validated. */
export async function reserveCouponUses(
  client: PoolClient | SqlClient,
  couponId: string,
): Promise<void> {
  await client.query(
    `UPDATE coupons
     SET uses_count = uses_count + 1, updated_at = NOW()
     WHERE id = $1`,
    [couponId],
  );
}

export async function recordCouponRedemption(
  client: PoolClient | SqlClient,
  input: {
    couponId: string;
    organizationId: string;
    userId?: string | null;
    kind: OrderKind;
    orderRef?: string | null;
    breakdown: OrderPriceBreakdown;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO coupon_redemptions (
       coupon_id, organization_id, user_id, order_kind, order_ref,
       subtotal, discount_amount, tax_amount, total_amount, metadata
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      input.couponId,
      input.organizationId,
      input.userId ?? null,
      input.kind,
      input.orderRef ?? null,
      input.breakdown.subtotal,
      input.breakdown.couponDiscountAmount,
      input.breakdown.taxAmount,
      input.breakdown.total,
      JSON.stringify({ breakdown: input.breakdown }),
    ],
  );
}

/**
 * Lock coupon, increment uses_count, insert redemption. Call on the same
 * client that holds the wallet `FOR UPDATE` lock.
 */
export async function redeemCoupon(
  client: PoolClient | SqlClient,
  input: {
    organizationId: string;
    userId?: string | null;
    kind: OrderKind;
    orderRef?: string | null;
    breakdown: OrderPriceBreakdown;
    now?: Date;
  },
): Promise<void> {
  if (!input.breakdown.couponId || !input.breakdown.couponCode) return;

  const coupon = await lockAndValidateCoupon(client, {
    couponCode: input.breakdown.couponCode,
    organizationId: input.organizationId,
    kind: input.kind,
    subtotal: input.breakdown.subtotal,
    now: input.now,
  });
  await reserveCouponUses(client, coupon.id);
  await recordCouponRedemption(client, {
    couponId: coupon.id,
    organizationId: input.organizationId,
    userId: input.userId,
    kind: input.kind,
    orderRef: input.orderRef,
    breakdown: input.breakdown,
  });
}

export async function releaseCouponReservation(
  client: PoolClient | SqlClient,
  couponId: string,
): Promise<void> {
  await client.query(
    `UPDATE coupons
     SET uses_count = GREATEST(uses_count - 1, 0), updated_at = NOW()
     WHERE id = $1`,
    [couponId],
  );
}

export async function listCoupons(): Promise<CouponRecord[]> {
  const result = await query(
    `SELECT * FROM coupons ORDER BY created_at DESC`,
  );
  return (result.rows || []).map((row: Record<string, unknown>) => mapCouponRow(row));
}

export async function getCouponById(id: string): Promise<CouponRecord | null> {
  const result = await query(`SELECT * FROM coupons WHERE id = $1`, [id]);
  const row = result.rows?.[0];
  return row ? mapCouponRow(row) : null;
}

export interface CouponWriteInput {
  code: string;
  description?: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  validFrom?: string | null;
  validUntil?: string | null;
  maxUses?: number | null;
  maxUsesPerOrg?: number | null;
  minSubtotal?: number | null;
  appliesTo?: CouponRecord['appliesTo'];
  enabled?: boolean;
  createdBy?: string | null;
}

function validateCouponWrite(input: CouponWriteInput): void {
  const code = normalizeCode(input.code);
  if (!/^[A-Z0-9][A-Z0-9_-]{1,62}$/.test(code)) {
    throw new OrderPricingError(
      'Coupon code must be 2-64 characters (letters, numbers, underscore, hyphen)',
      'INVALID_COUPON_CODE',
    );
  }
  if (input.discountType !== 'percent' && input.discountType !== 'fixed') {
    throw new OrderPricingError('Discount type must be percent or fixed', 'INVALID_DISCOUNT_TYPE');
  }
  const value = asNumber(input.discountValue);
  if (!(value > 0)) {
    throw new OrderPricingError('Discount value must be greater than zero', 'INVALID_DISCOUNT_VALUE');
  }
  if (input.discountType === 'percent' && value > 100) {
    throw new OrderPricingError('Percent discounts cannot exceed 100', 'INVALID_DISCOUNT_VALUE');
  }
  const appliesTo = input.appliesTo ?? 'all';
  if (!['all', 'wallet', 'vps', 'hosting', 'platform'].includes(appliesTo)) {
    throw new OrderPricingError('Invalid applies_to value', 'INVALID_APPLIES_TO');
  }
  if (input.validFrom && input.validUntil && new Date(input.validFrom) > new Date(input.validUntil)) {
    throw new OrderPricingError('valid_from must be before valid_until', 'INVALID_VALIDITY_WINDOW');
  }
}

export async function createCoupon(input: CouponWriteInput): Promise<CouponRecord> {
  validateCouponWrite(input);
  const code = normalizeCode(input.code);
  try {
    const result = await query(
      `INSERT INTO coupons (
         code, description, discount_type, discount_value,
         valid_from, valid_until, max_uses, max_uses_per_org, min_subtotal,
         applies_to, enabled, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        code,
        input.description ?? null,
        input.discountType,
        input.discountValue,
        input.validFrom || null,
        input.validUntil || null,
        input.maxUses ?? null,
        input.maxUsesPerOrg ?? null,
        input.minSubtotal ?? null,
        input.appliesTo ?? 'all',
        input.enabled !== false,
        input.createdBy ?? null,
      ],
    );
    return mapCouponRow(result.rows[0]);
  } catch (error: any) {
    if (error?.code === '23505') {
      throw new OrderPricingError('A coupon with this code already exists', 'COUPON_CODE_TAKEN');
    }
    throw error;
  }
}

export async function updateCoupon(id: string, input: Partial<CouponWriteInput> & { enabled?: boolean }): Promise<CouponRecord> {
  const existing = await getCouponById(id);
  if (!existing) {
    throw new OrderPricingError('Coupon not found', 'COUPON_NOT_FOUND');
  }
  const merged: CouponWriteInput = {
    code: input.code ?? existing.code,
    description: input.description !== undefined ? input.description : existing.description,
    discountType: input.discountType ?? existing.discountType,
    discountValue: input.discountValue ?? existing.discountValue,
    validFrom: input.validFrom !== undefined ? input.validFrom : existing.validFrom,
    validUntil: input.validUntil !== undefined ? input.validUntil : existing.validUntil,
    maxUses: input.maxUses !== undefined ? input.maxUses : existing.maxUses,
    maxUsesPerOrg: input.maxUsesPerOrg !== undefined ? input.maxUsesPerOrg : existing.maxUsesPerOrg,
    minSubtotal: input.minSubtotal !== undefined ? input.minSubtotal : existing.minSubtotal,
    appliesTo: input.appliesTo ?? existing.appliesTo,
    enabled: input.enabled !== undefined ? input.enabled : existing.enabled,
  };
  validateCouponWrite(merged);
  try {
    const result = await query(
      `UPDATE coupons SET
         code = $2,
         description = $3,
         discount_type = $4,
         discount_value = $5,
         valid_from = $6,
         valid_until = $7,
         max_uses = $8,
         max_uses_per_org = $9,
         min_subtotal = $10,
         applies_to = $11,
         enabled = $12,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        normalizeCode(merged.code),
        merged.description ?? null,
        merged.discountType,
        merged.discountValue,
        merged.validFrom || null,
        merged.validUntil || null,
        merged.maxUses ?? null,
        merged.maxUsesPerOrg ?? null,
        merged.minSubtotal ?? null,
        merged.appliesTo ?? 'all',
        merged.enabled !== false,
      ],
    );
    return mapCouponRow(result.rows[0]);
  } catch (error: any) {
    if (error?.code === '23505') {
      throw new OrderPricingError('A coupon with this code already exists', 'COUPON_CODE_TAKEN');
    }
    throw error;
  }
}

export async function deleteCoupon(id: string): Promise<boolean> {
  const result = await query(`DELETE FROM coupons WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function listTaxRules(): Promise<TaxRuleRecord[]> {
  const result = await query(
    `SELECT * FROM tax_rules ORDER BY priority DESC, country ASC, region ASC NULLS FIRST`,
  );
  return (result.rows || []).map((row: Record<string, unknown>) => mapTaxRuleRow(row));
}

export async function getTaxRuleById(id: string): Promise<TaxRuleRecord | null> {
  const result = await query(`SELECT * FROM tax_rules WHERE id = $1`, [id]);
  const row = result.rows?.[0];
  return row ? mapTaxRuleRow(row) : null;
}

export interface TaxRuleWriteInput {
  name: string;
  country: string;
  region?: string | null;
  rate: number;
  enabled?: boolean;
  priority?: number;
}

function validateTaxRuleWrite(input: TaxRuleWriteInput): void {
  const name = input.name?.trim() ?? '';
  if (name.length < 1 || name.length > 120) {
    throw new OrderPricingError('Name is required (max 120 characters)', 'INVALID_TAX_NAME');
  }
  const country = normalizeCountry(input.country);
  if (!country || !/^(\*|[A-Z]{2})$/.test(country)) {
    throw new OrderPricingError('Country must be a 2-letter ISO code or *', 'INVALID_TAX_COUNTRY');
  }
  const rate = asNumber(input.rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new OrderPricingError('Tax rate must be between 0 and 100', 'INVALID_TAX_RATE');
  }
}

export async function createTaxRule(input: TaxRuleWriteInput): Promise<TaxRuleRecord> {
  validateTaxRuleWrite(input);
  try {
    const result = await query(
      `INSERT INTO tax_rules (name, country, region, rate, enabled, priority)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        input.name.trim(),
        normalizeCountry(input.country),
        normalizeRegion(input.region),
        asNumber(input.rate),
        input.enabled !== false,
        Math.trunc(asNumber(input.priority, 0)),
      ],
    );
    return mapTaxRuleRow(result.rows[0]);
  } catch (error: any) {
    if (error?.code === '23505') {
      throw new OrderPricingError('A tax rule already exists for this country and region', 'TAX_RULE_TAKEN');
    }
    throw error;
  }
}

export async function updateTaxRule(id: string, input: Partial<TaxRuleWriteInput>): Promise<TaxRuleRecord> {
  const existing = await getTaxRuleById(id);
  if (!existing) {
    throw new OrderPricingError('Tax rule not found', 'TAX_RULE_NOT_FOUND');
  }
  const merged: TaxRuleWriteInput = {
    name: input.name ?? existing.name,
    country: input.country ?? existing.country,
    region: input.region !== undefined ? input.region : existing.region,
    rate: input.rate ?? existing.rate,
    enabled: input.enabled !== undefined ? input.enabled : existing.enabled,
    priority: input.priority !== undefined ? input.priority : existing.priority,
  };
  validateTaxRuleWrite(merged);
  try {
    const result = await query(
      `UPDATE tax_rules SET
         name = $2,
         country = $3,
         region = $4,
         rate = $5,
         enabled = $6,
         priority = $7,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        merged.name.trim(),
        normalizeCountry(merged.country),
        normalizeRegion(merged.region),
        asNumber(merged.rate),
        merged.enabled !== false,
        Math.trunc(asNumber(merged.priority, 0)),
      ],
    );
    return mapTaxRuleRow(result.rows[0]);
  } catch (error: any) {
    if (error?.code === '23505') {
      throw new OrderPricingError('A tax rule already exists for this country and region', 'TAX_RULE_TAKEN');
    }
    throw error;
  }
}

export async function deleteTaxRule(id: string): Promise<boolean> {
  const result = await query(`DELETE FROM tax_rules WHERE id = $1`, [id]);
  return (result.rowCount ?? 0) > 0;
}

export async function insertCheckoutQuote(
  client: PoolClient | SqlClient,
  input: {
    organizationId: string;
    userId?: string | null;
    kind: OrderKind;
    paypalOrderId?: string | null;
    couponId?: string | null;
    couponReserved?: boolean;
    creditAmount: number;
    chargeAmount: number;
    breakdown: OrderPriceBreakdown;
  },
): Promise<{ id: string }> {
  const result = await client.query(
    `INSERT INTO checkout_quotes (
       organization_id, user_id, kind, paypal_order_id, coupon_id, coupon_reserved,
       credit_amount, charge_amount, breakdown
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [
      input.organizationId,
      input.userId ?? null,
      input.kind,
      input.paypalOrderId ?? null,
      input.couponId ?? null,
      input.couponReserved === true,
      input.creditAmount,
      input.chargeAmount,
      JSON.stringify(input.breakdown),
    ],
  );
  return { id: result.rows[0].id };
}

export async function deleteCheckoutQuote(
  client: PoolClient | SqlClient,
  quoteId: string,
): Promise<void> {
  await client.query(`DELETE FROM checkout_quotes WHERE id = $1 AND redeemed_at IS NULL`, [quoteId]);
}

export async function attachPaypalOrderToQuote(
  client: PoolClient | SqlClient,
  quoteId: string,
  paypalOrderId: string,
): Promise<void> {
  await client.query(
    `UPDATE checkout_quotes SET paypal_order_id = $2 WHERE id = $1`,
    [quoteId, paypalOrderId],
  );
}

export async function getCheckoutQuoteByPaypalOrder(
  client: PoolClient | SqlClient,
  paypalOrderId: string,
  organizationId: string,
  forUpdate = false,
): Promise<{
  id: string;
  couponId: string | null;
  couponReserved: boolean;
  creditAmount: number;
  chargeAmount: number;
  breakdown: OrderPriceBreakdown;
  redeemedAt: string | null;
  userId: string | null;
  kind: OrderKind;
} | null> {
  const sql = forUpdate
    ? `SELECT * FROM checkout_quotes
       WHERE paypal_order_id = $1 AND organization_id = $2
       FOR UPDATE`
    : `SELECT * FROM checkout_quotes
       WHERE paypal_order_id = $1 AND organization_id = $2`;
  const result = await client.query(sql, [paypalOrderId, organizationId]);
  const row = result?.rows?.[0];
  if (!row) return null;
  const breakdownRaw = typeof row.breakdown === 'string' ? JSON.parse(row.breakdown) : row.breakdown;
  return {
    id: String(row.id),
    couponId: row.coupon_id ? String(row.coupon_id) : null,
    couponReserved: row.coupon_reserved === true,
    creditAmount: asNumber(row.credit_amount),
    chargeAmount: asNumber(row.charge_amount),
    breakdown: breakdownRaw as OrderPriceBreakdown,
    redeemedAt: row.redeemed_at ? new Date(row.redeemed_at).toISOString() : null,
    userId: row.user_id ? String(row.user_id) : null,
    kind: row.kind as OrderKind,
  };
}

export async function markCheckoutQuoteRedeemed(
  client: PoolClient | SqlClient,
  quoteId: string,
): Promise<void> {
  await client.query(
    `UPDATE checkout_quotes SET redeemed_at = NOW() WHERE id = $1 AND redeemed_at IS NULL`,
    [quoteId],
  );
}
