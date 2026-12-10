import { query } from '../lib/database.js';
import { logActivity } from './activityLogger.js';

export const CHECKOUT_COUPONS_SLUG = 'checkout_coupons';
export const CHECKOUT_TAX_SLUG = 'checkout_tax';

export type CheckoutAdjustmentSystem = 'coupons' | 'tax';

function slugFor(system: CheckoutAdjustmentSystem): string {
  return system === 'coupons' ? CHECKOUT_COUPONS_SLUG : CHECKOUT_TAX_SLUG;
}

/**
 * Missing row (migration not applied yet) fails open so checkout keeps
 * today's coupon/tax behavior until 191 is applied.
 */
async function isSystemEnabled(system: CheckoutAdjustmentSystem): Promise<boolean> {
  const result = await query(
    `SELECT enabled FROM platform_integrations WHERE slug = $1`,
    [slugFor(system)],
  );
  if (!result.rows[0]) return true;
  return result.rows[0].enabled !== false;
}

export async function isCheckoutCouponsEnabled(): Promise<boolean> {
  return isSystemEnabled('coupons');
}

export async function isCheckoutTaxEnabled(): Promise<boolean> {
  return isSystemEnabled('tax');
}

export async function getCheckoutAdjustmentSystemStatus(
  system: CheckoutAdjustmentSystem,
): Promise<{ enabled: boolean }> {
  await ensureCheckoutAdjustmentRow(system);
  return { enabled: await isSystemEnabled(system) };
}

export async function setCheckoutAdjustmentSystemEnabled(
  system: CheckoutAdjustmentSystem,
  enabled: boolean,
  actorUserId: string,
): Promise<{ enabled: boolean }> {
  await ensureCheckoutAdjustmentRow(system);
  const slug = slugFor(system);
  const updateResult = await query(
    `UPDATE platform_integrations
     SET enabled = $1, updated_at = now()
     WHERE slug = $2`,
    [enabled, slug],
  );
  if (updateResult.rowCount !== 1) {
    throw new Error(
      `Checkout ${system} toggle update affected ${updateResult.rowCount ?? 0} row(s); expected 1`,
    );
  }

  await logActivity({
    userId: actorUserId,
    eventType: system === 'coupons' ? 'checkout.coupons.toggle' : 'checkout.tax.toggle',
    entityType: 'platform_integration',
    entityId: slug,
    message: `Checkout ${system} ${enabled ? 'enabled' : 'disabled'}`,
    status: 'success',
    metadata: { enabled },
  });

  return { enabled };
}

async function ensureCheckoutAdjustmentRow(system: CheckoutAdjustmentSystem): Promise<void> {
  if (system === 'coupons') {
    await query(
      `INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
       VALUES (
         'checkout_coupons',
         'Checkout coupons',
         'First-order promotional codes at wallet top-up, VPS create, hosting purchase, and App Platform purchase.',
         true,
         ARRAY[]::text[]
       )
       ON CONFLICT (slug) DO NOTHING`,
    );
    return;
  }

  await query(
    `INSERT INTO platform_integrations (slug, display_name, description, enabled, env_required)
     VALUES (
       'checkout_tax',
       'Checkout tax',
       'Exclusive country/region tax rates at wallet top-up, VPS create, hosting purchase, and App Platform purchase.',
       true,
       ARRAY[]::text[]
     )
     ON CONFLICT (slug) DO NOTHING`,
  );
}
