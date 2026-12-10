/**
 * Billing Service for SkyPanelV2
 * Handles automated VPS billing, hourly charges, and billing cycle management
 */

import { query, transaction } from '../lib/database.js';
import {
  SPEND_PAYMENT_METHODS,
  spendPaymentMethodSql,
} from '../lib/spendAccounting.js';
import { logActivity } from './activityLogger.js';
import {
  enqueueProvisioningJob,
  processProvisioningJobById,
} from './provisioningQueueService.js';
import {
  quoteOrderPrice,
  redeemCoupon,
  type OrderPriceBreakdown,
} from './orderPricingService.js';

export interface VPSBillingInfo {
  id: string;
  organizationId: string;
  label: string;
  status: string;
  hourlyRate: number;
  lastBilledAt: Date | null;
  createdAt: Date;
}

export interface BillingCycle {
  id: string;
  vpsInstanceId: string;
  organizationId: string;
  billingPeriodStart: Date;
  billingPeriodEnd: Date;
  hourlyRate: number;
  totalAmount: number;
  status: 'pending' | 'billed' | 'failed' | 'refunded';
  paymentTransactionId?: string;
}

export interface BillingResult {
  success: boolean;
  billedInstances: number;
  totalAmount: number;
  totalHours: number;
  failedInstances: string[];
  errors: string[];
}

const MS_PER_HOUR = 60 * 60 * 1000;

// B-SEC-001: round to 6 decimals — identical form to
// walletService.roundCurrencyAmount and the local helper in
// volumeBillingService.ts (Number.isFinite + toFixed(6)) so the three
// cannot diverge. Kept local to avoid a new cross-service import.
const roundCurrencyAmount = (amount: number): number =>
  Number.isFinite(amount) ? Number(amount.toFixed(6)) : 0;

export class BillingService {
  /**
   * Ensure the vps_instances.last_billed_at column exists.
   * Creates it if missing to avoid errors during billing.
   */
  private static async ensureLastBilledColumnExists(): Promise<boolean> {
    try {
      const check = await query(
        `SELECT EXISTS (
           SELECT 1
           FROM pg_attribute
           WHERE attrelid = to_regclass('vps_instances')
             AND attname = 'last_billed_at'
             AND NOT attisdropped
         ) AS exists`
      );
      const exists = Boolean(check.rows[0]?.exists);
      if (!exists) {
        await query(`
          ALTER TABLE vps_instances
          ADD COLUMN IF NOT EXISTS last_billed_at TIMESTAMP WITH TIME ZONE
        `);
        await query(`CREATE INDEX IF NOT EXISTS idx_vps_instances_last_billed_at ON vps_instances(last_billed_at)`);
        console.log('✅ Added missing column vps_instances.last_billed_at');
      }
      return true;
    } catch (err) {
      console.warn('⚠️ Could not verify or create last_billed_at column:', err);
      return false;
    }
  }

  /**
   * Ensure the vps_instances.backup_frequency column exists.
   * Adds it and initializes safe defaults when missing.
   */
  private static async ensureBackupFrequencyColumnExists(): Promise<boolean> {
    try {
      const check = await query(
        `SELECT EXISTS (
           SELECT 1
           FROM pg_attribute
           WHERE attrelid = to_regclass('vps_instances')
             AND attname = 'backup_frequency'
             AND NOT attisdropped
         ) AS exists`
      );
      const exists = Boolean(check.rows[0]?.exists);
      if (!exists) {
        await query(`
          ALTER TABLE vps_instances
          ADD COLUMN IF NOT EXISTS backup_frequency VARCHAR(20) DEFAULT 'weekly'
          CHECK (backup_frequency IN ('daily', 'weekly', 'none'))
        `);

        // Backfill existing records so billing logic has accurate data
        await query(`
          UPDATE vps_instances
          SET backup_frequency = 'weekly'
          WHERE (configuration::jsonb->>'backups_enabled' = 'true' OR configuration::jsonb->>'backups_enabled' = 'TRUE')
            AND (backup_frequency IS NULL OR backup_frequency = 'none')
        `);

        await query(`
          UPDATE vps_instances
          SET backup_frequency = 'none'
          WHERE (configuration::jsonb->>'backups_enabled' = 'false' OR configuration::jsonb->>'backups_enabled' IS NULL)
            AND (backup_frequency IS NULL OR backup_frequency = 'weekly')
        `);

        await query(`
          UPDATE vps_instances
          SET backup_frequency = 'none'
          WHERE backup_frequency IS NULL
        `);
        console.log('✅ Added missing column vps_instances.backup_frequency and populated defaults');
      }
      return true;
    } catch (err) {
      console.warn('⚠️ Could not verify or create backup_frequency column:', err);
      return false;
    }
  }
  /**
   * Run hourly billing for all active VPS instances
   */
  static async runHourlyBilling(): Promise<BillingResult> {
    console.log('🔄 Starting hourly VPS billing process...');

    const result: BillingResult = {
      success: true,
      billedInstances: 0,
      totalAmount: 0,
      totalHours: 0,
      failedInstances: [],
      errors: []
    };

    try {
      // Ensure schema prerequisites
      const hasLastBilledColumn = await this.ensureLastBilledColumnExists();
      if (!hasLastBilledColumn) {
        console.warn('Skipping hourly billing because last_billed_at column is missing.');
        return result;
      }

      const hasBackupColumn = await this.ensureBackupFrequencyColumnExists();
      if (!hasBackupColumn) {
        console.warn('Skipping hourly billing because backup_frequency column is missing.');
        return result;
      }
      // Get all active VPS instances that need billing
      const activeInstances = await this.getActiveVPSInstances();
      console.log(`📊 Found ${activeInstances.length} active VPS instances to process`);

      // Process instances in batches to avoid overwhelming the database/APIs
      const BATCH_SIZE = 50;
      for (let i = 0; i < activeInstances.length; i += BATCH_SIZE) {
        const batch = activeInstances.slice(i, i + BATCH_SIZE);

        await Promise.all(
          batch.map(async (instance) => {
            try {
              const billingOutcome = await this.billVPSInstance(instance);
              if (!billingOutcome.success) {
                result.failedInstances.push(instance.id);
                result.errors.push(`Failed to bill VPS ${instance.label} (${instance.id})`);
                console.error(`❌ Failed to bill VPS ${instance.label} (${instance.id})`);

                // B1: if the failure was due to insufficient wallet balance,
                // suspend the VPS now (after the billing transaction has
                // committed). This shuts the instance down on the provider and
                // flips its status to 'suspended' so getActiveVPSInstances no
                // longer selects it. The actual provider shutdown is best-effort.
                if (billingOutcome.suspend) {
                  await this.suspendVPSForInsufficientWalletBalance(
                    instance.id,
                    instance.organizationId,
                    instance.label,
                  );
                }
                return;
              }

              if (billingOutcome.hoursCharged === 0) {
                console.log(`⏭️ No billable hours yet for VPS ${instance.label} (${instance.id}); skipping.`);
                return;
              }

              result.billedInstances++;
              result.totalAmount += billingOutcome.amountCharged;
              result.totalHours += billingOutcome.hoursCharged;
              console.log(
                `✅ Successfully billed VPS ${instance.label} (${instance.id}) - ${billingOutcome.hoursCharged}h @ $${instance.hourlyRate.toFixed(6)}/h (charged $${billingOutcome.amountCharged.toFixed(6)})`
              );
            } catch (error) {
              result.failedInstances.push(instance.id);
              result.errors.push(`Error billing VPS ${instance.label}: ${error instanceof Error ? error.message : 'Unknown error'}`);
              console.error('❌ Error billing VPS:', {
                instanceId: instance.id,
                label: instance.label,
                error,
              });
            }
          })
        );
      }

      if (result.failedInstances.length > 0) {
        result.success = false;
      }

      console.log(
        `🏁 Billing completed: ${result.billedInstances} billed, ${result.failedInstances.length} failed, ${result.totalHours}h charged, $${result.totalAmount.toFixed(6)} total`
      );
      return result;

    } catch (error) {
      console.error('💥 Critical error in hourly billing process:', error);
      result.success = false;
      result.errors.push(`Critical billing error: ${error instanceof Error ? error.message : 'Unknown error'}`);
      return result;
    }
  }

  /**
   * Get all active VPS instances that need billing
   */
  private static async getActiveVPSInstances(): Promise<VPSBillingInfo[]> {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const result = await query(`
      SELECT 
        vi.id,
        vi.organization_id,
        vi.label,
        vi.status,
        vi.last_billed_at,
        vi.created_at,
        vi.backup_frequency,
        COALESCE(
          -- Calculate total hourly rate including backup costs
          (SELECT 
            -- Base VPS hourly rate
            ((vp.base_price + vp.markup_price) / 730) +
            -- Backup hourly rate (if backups enabled - flat rate, no daily/weekly distinction)
            CASE 
              WHEN vi.backup_frequency IN ('daily', 'weekly') THEN 
                (vp.backup_price_hourly + vp.backup_upcharge_hourly)
              ELSE 0
            END
           FROM vps_plans vp
           WHERE vp.id::text = vi.plan_id OR vp.provider_plan_id = vi.plan_id
           LIMIT 1),
          -- Fallback to a default rate if plan not found
          0.027
        ) as hourly_rate
      FROM vps_instances vi
      WHERE (
          vi.last_billed_at IS NULL 
          OR vi.last_billed_at <= $1
        )
        -- B2: never bill (or re-attempt) suspended instances. A suspended VPS
        -- has been shut down on the provider; billing it would retry forever
        -- against an empty wallet and pile up failed cycles. Mirrors egress
        -- billing's status filter (egressHourlyBillingService.ts).
        AND vi.status <> 'suspended'
        AND vi.status <> 'failed'
        AND vi.status <> 'deleted'
        AND COALESCE(vi.configuration->>'billingMode', '') <> 'platform_included'
      ORDER BY vi.created_at ASC
    `, [oneHourAgo]);

    return result.rows.map(row => ({
      id: row.id,
      organizationId: row.organization_id,
      label: row.label,
      status: row.status,
      hourlyRate: parseFloat(row.hourly_rate),
      lastBilledAt: row.last_billed_at ? new Date(row.last_billed_at) : null,
      createdAt: new Date(row.created_at)
    }));
  }

  /**
   * Bill a specific VPS instance for any fully elapsed hours since the last charge.
   */
  private static async billVPSInstance(
    instance: VPSBillingInfo
  ): Promise<{ success: boolean; amountCharged: number; hoursCharged: number; suspend?: boolean }> {
    try {
      return await transaction(async (client) => {
        // Round 4: lock the VPS row so concurrent resize/delete/boot cannot
        // race a stale last_billed_at / plan / status snapshot from the outer SELECT.
        const locked = await client.query(
          `SELECT id, organization_id, label, status, last_billed_at, created_at,
                  backup_frequency, plan_id, configuration
           FROM vps_instances
           WHERE id = $1
           FOR UPDATE`,
          [instance.id],
        );
        if (locked.rows.length === 0) {
          return { success: true, amountCharged: 0, hoursCharged: 0 };
        }
        const live = locked.rows[0];
        const cfg = typeof live.configuration === 'string' ? JSON.parse(live.configuration) : (live.configuration || {});
        if (cfg.billingMode === 'platform_included') {
          return { success: true, amountCharged: 0, hoursCharged: 0 };
        }
        const liveStatus = String(live.status || "").toLowerCase();
        if (
          liveStatus === "suspended" ||
          liveStatus === "deleted" ||
          liveStatus === "failed"
        ) {
          return { success: true, amountCharged: 0, hoursCharged: 0 };
        }

        const now = new Date();
        const billingPeriodStart = live.last_billed_at
          ? new Date(live.last_billed_at)
          : new Date(live.created_at);
        const elapsedMs = Math.max(0, now.getTime() - billingPeriodStart.getTime());
        const rawHoursElapsed = elapsedMs / MS_PER_HOUR;
        const hoursToCharge = Math.floor(rawHoursElapsed);

        if (hoursToCharge < 1) {
          return { success: true, amountCharged: 0, hoursCharged: 0 };
        }

        const billingPeriodEnd = new Date(billingPeriodStart.getTime() + hoursToCharge * MS_PER_HOUR);

        // Fetch detailed pricing breakdown from plan (uses locked row's plan)
        const planResult = await client.query(`
          SELECT 
            vp.base_price,
            vp.markup_price,
            vp.backup_price_monthly,
            vp.backup_price_hourly,
            vp.backup_upcharge_monthly,
            vp.backup_upcharge_hourly,
            $2::text AS backup_frequency
          FROM vps_plans vp
          WHERE vp.id::text = $1 OR vp.provider_plan_id = $1
          LIMIT 1
        `, [live.plan_id, live.backup_frequency]);

        const plan = planResult.rows[0];
        const baseHourlyRate = plan ? ((parseFloat(plan.base_price) + parseFloat(plan.markup_price)) / 730) : instance.hourlyRate;

        let backupHourlyRate = 0;
        const backupFrequency = live.backup_frequency || 'none';

        // Flat backup rate - Linode does daily backups at one price
        if (plan && backupFrequency !== 'none') {
          const baseBackupHourly = parseFloat(plan.backup_price_hourly || 0);
          const backupUpchargeHourly = parseFloat(plan.backup_upcharge_hourly || 0);
          backupHourlyRate = baseBackupHourly + backupUpchargeHourly;
        }

        const totalAmount = Number(((baseHourlyRate + backupHourlyRate) * hoursToCharge).toFixed(6));

        // B-SEC-001 + B-SEC-003: lock the wallet row on THIS client with
        // FOR UPDATE so concurrent billing of same-org instances (the
        // Promise.all fan-out in BillingService.runHourlyBilling) serialises
        // rather than racing the balance check vs debit. Previously the
        // balance SELECT had no lock and the debit was a nested
        // deductFundsFromWallet (walletService) call on a DIFFERENT pool client
        // in its own transaction() — a rollback of this outer transaction
        // left the nested debit committed (silent double-charge on retry).
        // Mirrors VolumeBillingService.billVolumeForPeriod — see the long
        // comment there (volumeBillingService.ts:319-331).
        const walletResult = await client.query(
          'SELECT balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
          [live.organization_id],
        );

        if (walletResult.rows.length === 0) {
          console.error(`No wallet found for organization ${live.organization_id}`);
          // Round 4: missing wallet must not leave the instance billable forever.
          await client.query(
            `UPDATE vps_instances
             SET status = 'suspended',
                 suspended_reason = 'wallet_depleted',
                 suspended_at = NOW(),
                 updated_at = NOW()
             WHERE id = $1`,
            [live.id],
          );
          return { success: false, amountCharged: 0, hoursCharged: hoursToCharge, suspend: true };
        }

        const currentBalance = parseFloat(walletResult.rows[0].balance);
        const orgId = live.organization_id as string;
        const label = live.label as string;
        const hourlyRateCharged = Number((baseHourlyRate + backupHourlyRate).toFixed(6));
        if (currentBalance < totalAmount) {
          console.warn(
            `Insufficient balance for VPS ${label}: required $${totalAmount.toFixed(6)}, available $${currentBalance.toFixed(6)}`,
          );

          await client.query(`
            INSERT INTO vps_billing_cycles (
              vps_instance_id, organization_id, billing_period_start, billing_period_end,
              hourly_rate, total_amount, status, metadata
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          `, [
            live.id,
            orgId,
            billingPeriodStart,
            billingPeriodEnd,
            hourlyRateCharged,
            totalAmount,
            'failed',
            JSON.stringify({
              reason: 'insufficient_balance',
              hours_charged: hoursToCharge,
              elapsed_hours: rawHoursElapsed,
              base_hourly_rate: baseHourlyRate,
              backup_hourly_rate: backupHourlyRate,
              backup_frequency: backupFrequency,
            }),
          ]);

          // B2: advance last_billed_at to the end of this period so the same
          // unpaid hours are NOT retried every billing tick (previously the
          // failed path left last_billed_at unchanged, causing the elapsed-hours
          // counter to grow without bound against an already-empty wallet).
          await client.query(
            'UPDATE vps_instances SET last_billed_at = $1 WHERE id = $2',
            [billingPeriodEnd, live.id],
          );

          return { success: false, amountCharged: 0, hoursCharged: hoursToCharge, suspend: true };
        }

        // B-SEC-001: inline the wallet debit on the SAME locked client
        // (replaces the nested walletService.deductFundsFromWallet call).
        const newBalance = roundCurrencyAmount(currentBalance - totalAmount);
        await client.query(
          'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE organization_id = $2',
          [newBalance, orgId],
        );

        // B-SEC-002: insert the payment_transaction on the same client and
        // RETURN its id. Previously the code did a fragile
        // `description LIKE '%${label}%'` lookup to link vps_billing_cycles
        // back to its payment_transaction — that could match the wrong org's
        // row when two orgs both had a VPS whose label was a substring of
        // another transaction's description (cross-tenant audit corruption).
        // RETURNING id eliminates the string-search ambiguity.
        const description = `VPS Hourly Billing - ${label} (${hoursToCharge}h)`;
        const txnInsert = await client.query(
          `INSERT INTO payment_transactions
             (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            orgId,
            -totalAmount,
            'USD',
            'wallet_debit',
            'internal',
            'completed',
            description,
            JSON.stringify({
              balance_before: currentBalance,
              balance_after: newBalance,
            }),
          ],
        );
        const paymentTransactionId = txnInsert.rows[0]?.id;
        if (!paymentTransactionId) {
          // RETURNING always yields a row — if it doesn't, the txn is in an
          // unknown state. Throw so the surrounding transaction() rolls back
          // the wallet debit; the cycle is retried and the customer is never
          // left charged without a linked ledger row.
          throw new Error(
            `Failed to insert payment_transaction for VPS ${live.id} (no RETURNING id)`,
          );
        }

        await client.query(`
          INSERT INTO vps_billing_cycles (
            vps_instance_id, organization_id, billing_period_start, billing_period_end,
            hourly_rate, total_amount, status, payment_transaction_id, metadata
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        `, [
          live.id,
          orgId,
          billingPeriodStart,
          billingPeriodEnd,
          hourlyRateCharged,
          totalAmount,
          'billed',
          paymentTransactionId,
          JSON.stringify({
            hours_charged: hoursToCharge,
            elapsed_hours: rawHoursElapsed,
            base_hourly_rate: baseHourlyRate,
            backup_hourly_rate: backupHourlyRate,
            backup_frequency: backupFrequency,
            vps_label: label
          })
        ]);

        await client.query(
          'UPDATE vps_instances SET last_billed_at = $1 WHERE id = $2',
          [billingPeriodEnd, live.id]
        );

        return { success: true, amountCharged: totalAmount, hoursCharged: hoursToCharge };
      });
    } catch (error) {
      console.error('Error billing VPS instance:', {
        instanceId: instance.id,
        error,
      });
      return { success: false, amountCharged: 0, hoursCharged: 0 };
    }
  }

  /**
   * Get billing history for an organization
   */
  static async getBillingHistory(
    organizationId: string,
    limit: number = 50,
    offset: number = 0
  ): Promise<BillingCycle[]> {
    try {
      const result = await query(`
        SELECT 
          bc.id,
          bc.vps_instance_id,
          bc.organization_id,
          bc.billing_period_start,
          bc.billing_period_end,
          bc.hourly_rate,
          bc.total_amount,
          bc.status,
          bc.payment_transaction_id
        FROM vps_billing_cycles bc
        WHERE bc.organization_id = $1
        ORDER BY bc.created_at DESC
        LIMIT $2 OFFSET $3
      `, [organizationId, limit, offset]);

      return result.rows.map(row => ({
        id: row.id,
        vpsInstanceId: row.vps_instance_id,
        organizationId: row.organization_id,
        billingPeriodStart: new Date(row.billing_period_start),
        billingPeriodEnd: new Date(row.billing_period_end),
        hourlyRate: parseFloat(row.hourly_rate),
        totalAmount: parseFloat(row.total_amount),
        status: row.status,
        paymentTransactionId: row.payment_transaction_id ?? undefined
      }));
    } catch (error) {
      console.error('Error getting billing history:', error);
      return [];
    }
  }

  /**
   * Get billing summary for an organization
   */
  static async getBillingSummary(organizationId: string): Promise<{
    totalSpentThisMonth: number;
    totalSpentAllTime: number;
    activeVPSCount: number;
    monthlyEstimate: number;
  }> {
    try {
      const hasBackupColumn = await this.ensureBackupFrequencyColumnExists();
      if (!hasBackupColumn) {
        console.warn('Skipping billing summary because backup_frequency column is missing.');
        return {
          totalSpentThisMonth: 0,
          totalSpentAllTime: 0,
          activeVPSCount: 0,
          monthlyEstimate: 0
        };
      }

      const now = new Date();
      // UTC calendar month so server summary matches the client integrity walk
      // regardless of API host TZ vs browser TZ (avoids false Discrepancy badges
      // around month boundaries).
      const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      // Only real service charges (wallet_debit). Internal wallet transfers
      // (wallet_transfer) and funding credits must not inflate "spent".
      const spendMethods = [...SPEND_PAYMENT_METHODS];

      // Get total spent this month from wallet transactions (real charges only)
      // This ensures all charges (like initial VPS creation and hourly billing) are included
      const monthlyResult = await query(`
        SELECT COALESCE(SUM(ABS(amount)), 0) as total
        FROM payment_transactions
        WHERE organization_id = $1 
          AND amount < 0
          AND status = 'completed'
          AND created_at >= $2
          AND ${spendPaymentMethodSql(3)}
      `, [organizationId, startOfMonth, spendMethods]);

      // Get total spent all time from wallet transactions (real charges only)
      const allTimeResult = await query(`
        SELECT COALESCE(SUM(ABS(amount)), 0) as total
        FROM payment_transactions
        WHERE organization_id = $1 
          AND amount < 0
          AND status = 'completed'
          AND ${spendPaymentMethodSql(2)}
      `, [organizationId, spendMethods]);

      // Get active VPS count and monthly estimate
      // Note: All VPS instances are billed hourly regardless of status (running, stopped, etc.)
      // Only deleted instances (removed from table) stop billing
      const activeVPSResult = await query(`
        SELECT 
          COUNT(*) as count,
          COALESCE(SUM(
            (vp.base_price + vp.markup_price) +
            -- Flat backup rate - Linode does daily backups at one price
            CASE 
              WHEN vi.backup_frequency IN ('daily', 'weekly') THEN 
                (vp.backup_price_monthly + vp.backup_upcharge_monthly)
              ELSE 0
            END
          ), 0) as monthly_estimate
        FROM vps_instances vi
        LEFT JOIN vps_plans vp ON (vp.id::text = vi.plan_id OR vp.provider_plan_id = vi.plan_id)
        WHERE vi.organization_id = $1
          AND COALESCE(vi.configuration->>'billingMode','') <> 'platform_included'
      `, [organizationId]);

      return {
        totalSpentThisMonth: parseFloat(monthlyResult.rows[0].total),
        totalSpentAllTime: parseFloat(allTimeResult.rows[0].total),
        activeVPSCount: parseInt(activeVPSResult.rows[0].count),
        monthlyEstimate: parseFloat(activeVPSResult.rows[0].monthly_estimate || '0')
      };
    } catch (error) {
      console.error('Error getting billing summary:', error);
      return {
        totalSpentThisMonth: 0,
        totalSpentAllTime: 0,
        activeVPSCount: 0,
        monthlyEstimate: 0
      };
    }
  }

  /**
   * Handle VPS creation billing (initial charge).
   * Wallet debit + last_billed_at + ledger row are atomic on one client.
   * Callers must destroy the provider resource if this returns false.
   */
  static async billVPSCreation(
    vpsInstanceId: string,
    organizationId: string,
    hourlyRate: number,
    label: string,
    pricing?: {
      couponCode?: string | null;
      taxCountry?: string | null;
      taxRegion?: string | null;
      userId?: string | null;
    },
  ): Promise<boolean> {
    try {
      console.log(`💳 Processing initial billing for VPS ${label} - $${hourlyRate.toFixed(6)}/hour`);

      await this.ensureLastBilledColumnExists();

      const success = await transaction(async (client) => {
        const walletResult = await client.query(
          'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
          [organizationId],
        );

        if (walletResult.rows.length === 0) {
          console.error(`No wallet found for organization ${organizationId}`);
          return false;
        }

        let breakdown: OrderPriceBreakdown | null = null;
        let charge = hourlyRate;
        breakdown = await quoteOrderPrice({
          organizationId,
          subtotal: hourlyRate,
          kind: 'vps',
          couponCode: pricing?.couponCode,
          taxCountry: pricing?.taxCountry,
          taxRegion: pricing?.taxRegion,
        });
        charge = breakdown.total;

        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < charge) {
          console.warn(
            `Insufficient balance for VPS creation ${label}: required $${charge.toFixed(6)}, available $${currentBalance.toFixed(6)}`,
          );
          return false;
        }

        if (breakdown?.couponId) {
          await redeemCoupon(client, {
            organizationId,
            userId: pricing?.userId,
            kind: 'vps',
            orderRef: vpsInstanceId,
            breakdown,
          });
        }

        const newBalance = roundCurrencyAmount(currentBalance - charge);
        await client.query(
          'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2',
          [newBalance, walletResult.rows[0].id],
        );

        const description = `VPS Creation - ${label} (Initial Hour)`;
        const txnInsert = await client.query(
          `INSERT INTO payment_transactions
             (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
           RETURNING id`,
          [
            organizationId,
            -charge,
            description,
            JSON.stringify({
              balance_before: currentBalance,
              balance_after: newBalance,
              vps_instance_id: vpsInstanceId,
              type: 'creation',
              pricing: breakdown,
            }),
          ],
        );
        const paymentTransactionId = txnInsert.rows[0]?.id;
        if (!paymentTransactionId) {
          throw new Error(`Failed to insert payment_transaction for VPS ${vpsInstanceId}`);
        }

        const billingPeriodStart = new Date();
        const billingPeriodEnd = new Date(billingPeriodStart.getTime() + 60 * 60 * 1000);
        await client.query(
          `INSERT INTO vps_billing_cycles (
             vps_instance_id, organization_id, billing_period_start, billing_period_end,
             hourly_rate, total_amount, status, payment_transaction_id, metadata
           ) VALUES ($1, $2, $3, $4, $5, $6, 'billed', $7, $8)`,
          [
            vpsInstanceId,
            organizationId,
            billingPeriodStart,
            billingPeriodEnd,
            hourlyRate,
            charge,
            paymentTransactionId,
            JSON.stringify({ type: 'creation', hours_charged: 1, pricing: breakdown }),
          ],
        );

        // Cursor must be the end of the prepaid hour, otherwise hourly billing
        // re-charges [start, start+1h] on the next tick (double first hour).
        await client.query(
          'UPDATE vps_instances SET last_billed_at = $1 WHERE id = $2',
          [billingPeriodEnd, vpsInstanceId],
        );

        return true;
      });

      if (success) {
        console.log(`✅ Successfully charged initial hour for VPS ${label}`);
      } else {
        console.error(`❌ Failed to charge initial hour for VPS ${label}`);
      }
      return success;
    } catch (error) {
      console.error('Error billing VPS creation:', {
        label,
        error,
      });
      return false;
    }
  }

  /**
   * Best-effort prorated settle for the remaining time since last_billed_at
   * before a VPS is deleted. Delete always proceeds even if underfunded
   * (matches volume finalize non-blocking), but we attempt the charge first.
   */
  static async finalizeVPSDeletion(
    vpsInstanceId: string,
    organizationId: string,
    label: string,
  ): Promise<{ charged: number; status: 'billed' | 'failed' | 'skipped' }> {
    try {
      await this.ensureLastBilledColumnExists();
      const instanceRes = await query(
        `SELECT vi.id, vi.organization_id, vi.label, vi.last_billed_at, vi.created_at, vi.backup_frequency, vi.plan_id,
                COALESCE(
                  (SELECT ((vp.base_price + vp.markup_price) / 730)
                     + CASE
                         WHEN vi.backup_frequency IN ('daily', 'weekly')
                         THEN COALESCE(vp.backup_price_hourly, 0) + COALESCE(vp.backup_upcharge_hourly, 0)
                         ELSE 0
                       END
                   FROM vps_plans vp
                   WHERE vp.id::text = vi.plan_id OR vp.provider_plan_id = vi.plan_id
                   LIMIT 1),
                  0.027
                ) AS hourly_rate
         FROM vps_instances vi
         WHERE vi.id = $1 AND vi.organization_id = $2`,
        [vpsInstanceId, organizationId],
      );
      if (instanceRes.rows.length === 0) {
        return { charged: 0, status: 'skipped' };
      }
      const row = instanceRes.rows[0];
      let periodStart: Date;
      let periodEnd: Date;
      let hoursElapsed: number;
      let hourlyRate: number;
      let amount: number;
      const ok = await transaction(async (client) => {
        const lockedInstance = await client.query(
          `SELECT last_billed_at, created_at, backup_frequency, plan_id
           FROM vps_instances
           WHERE id = $1 AND organization_id = $2
           FOR UPDATE`,
          [vpsInstanceId, organizationId],
        );
        if (lockedInstance.rows.length === 0) return false;
        const locked = lockedInstance.rows[0];
        periodStart = locked.last_billed_at
          ? new Date(locked.last_billed_at)
          : new Date(locked.created_at);
        periodEnd = new Date();
        hoursElapsed = Math.max(
          (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60),
          0,
        );
        hourlyRate = parseFloat(row.hourly_rate) || 0.027;
        amount = Number((hourlyRate * hoursElapsed).toFixed(6));
        if (amount <= 0) return false;

        const walletResult = await client.query(
          'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
          [organizationId],
        );
        if (walletResult.rows.length === 0) {
          await client.query(
            `INSERT INTO vps_billing_cycles (
               vps_instance_id, organization_id, billing_period_start, billing_period_end,
               hourly_rate, total_amount, status, metadata
             ) VALUES ($1, $2, $3, $4, $5, $6, 'failed', $7)`,
            [
              vpsInstanceId,
              organizationId,
              periodStart,
              periodEnd,
              hourlyRate,
              amount,
              JSON.stringify({ reason: 'no_wallet', type: 'deletion_settle' }),
            ],
          );
          return false;
        }
        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < amount) {
          await client.query(
            `INSERT INTO vps_billing_cycles (
               vps_instance_id, organization_id, billing_period_start, billing_period_end,
               hourly_rate, total_amount, status, metadata
             ) VALUES ($1, $2, $3, $4, $5, $6, 'failed', $7)`,
            [
              vpsInstanceId,
              organizationId,
              periodStart,
              periodEnd,
              hourlyRate,
              amount,
              JSON.stringify({
                reason: 'insufficient_balance',
                type: 'deletion_settle',
                wallet_balance: currentBalance,
              }),
            ],
          );
          return false;
        }
        const newBalance = roundCurrencyAmount(currentBalance - amount);
        await client.query(
          'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2',
          [newBalance, walletResult.rows[0].id],
        );
        const txnInsert = await client.query(
          `INSERT INTO payment_transactions
             (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
           RETURNING id`,
          [
            organizationId,
            -amount,
            `VPS Deletion Settle - ${label}`,
            JSON.stringify({
              balance_before: currentBalance,
              balance_after: newBalance,
              type: 'deletion_settle',
              hours_elapsed: hoursElapsed,
            }),
          ],
        );
        await client.query(
          `INSERT INTO vps_billing_cycles (
             vps_instance_id, organization_id, billing_period_start, billing_period_end,
             hourly_rate, total_amount, status, payment_transaction_id, metadata
           ) VALUES ($1, $2, $3, $4, $5, $6, 'billed', $7, $8)`,
          [
            vpsInstanceId,
            organizationId,
            periodStart,
            periodEnd,
            hourlyRate,
            amount,
            txnInsert.rows[0]?.id ?? null,
            JSON.stringify({ type: 'deletion_settle', hours_elapsed: hoursElapsed }),
          ],
        );
        await client.query(
          'UPDATE vps_instances SET last_billed_at = $1 WHERE id = $2 AND organization_id = $3',
          [periodEnd, vpsInstanceId, organizationId],
        );
        return true;
      });

      return { charged: ok ? amount : 0, status: ok ? 'billed' : 'failed' };
    } catch (error) {
      console.error('Error finalizing VPS deletion billing:', { vpsInstanceId, error });
      return { charged: 0, status: 'failed' };
    }
  }

  /**
   * Stop billing for a VPS instance (when deleted)
   * Note: Stopping/powering off a VPS does NOT stop billing - you are charged for reserved resources
   * Billing only stops when the VPS is permanently deleted
   */
  static async stopVPSBilling(vpsInstanceId: string): Promise<void> {
    try {
      // Update the VPS instance to mark it as no longer billable
      try {
        await this.ensureLastBilledColumnExists();
        await query('UPDATE vps_instances SET last_billed_at = NOW() WHERE id = $1', [vpsInstanceId]);
      } catch (err) {
        console.warn('Failed to update last_billed_at when stopping billing:', err);
      }

      console.log(`🛑 Stopped billing for VPS instance ${vpsInstanceId}`);
    } catch (error) {
      console.error('Error stopping billing for VPS:', {
        vpsInstanceId,
        error,
      });
    }
  }

  /**
   * Suspend a VPS because the org's prepaid wallet can't cover its hourly cost.
   *
   * Modeled on egressCreditService.suspendVPSForInsufficientCredits (the proven
   * reference implementation for provider-side shutdown + status flip). This is
   * the wallet-billing equivalent: when balance < hourly cost, shut the instance
   * down on Linode and mark it 'suspended' with reason 'wallet_depleted' so the
   * resume path (resumeSuspendedVPSesForOrg) can bring it back after a top-up.
   *
   * IMPORTANT: must only be called when we ALREADY hold the wallet row lock
   * inside the billing transaction — otherwise a concurrent funding could race.
   * The Linode shutdown call happens OUTSIDE the DB transaction (it's a network
   * call and can't be rolled back); the status flip is committed first, then the
   * provider shutdown is best-effort. If the shutdown call fails the instance is
   * still marked suspended internally (so billing won't retry it) and a warning
   * is logged — support can reconcile.
   */
  static async suspendVPSForInsufficientWalletBalance(
    vpsInstanceId: string,
    organizationId: string,
    label: string,
  ): Promise<void> {
    try {
      // Mark suspended first (committed by the caller's transaction via the
      // billing cycle insert path — but this runs in its own query since the
      // provider call below is non-transactional).
      await query(
        `UPDATE vps_instances
         SET status = 'suspended',
             suspended_reason = 'wallet_depleted',
             suspended_at = now(),
             updated_at = now()
         WHERE id = $1`,
        [vpsInstanceId],
      );

      await logActivity({
        userId: null,
        organizationId,
        eventType: 'vps.suspended',
        entityType: 'vps',
        entityId: vpsInstanceId,
        message: `VPS "${label}" suspended — wallet balance too low to cover hourly billing`,
        status: 'warning',
        metadata: { reason: 'insufficient_wallet_balance' },
      });

      // Provider-side shutdown runs as a durable provisioning job, drained by
      // the background worker with backoff retries. Failure here is non-fatal
      // (the DB status flip above is the source of truth for billing); a
      // failed shutdown job stays on the admin queue for one-click retry
      // instead of being lost to a console error.
      const instanceRow = await query(
        'SELECT provider_instance_id FROM vps_instances WHERE id = $1',
        [vpsInstanceId],
      );
      if (instanceRow.rows.length > 0) {
        const providerInstanceId = Number(instanceRow.rows[0].provider_instance_id);
        if (Number.isFinite(providerInstanceId)) {
          try {
            await enqueueProvisioningJob({
              organizationId,
              provider: 'linode',
              action: 'suspend',
              targetType: 'vps_instance',
              targetId: vpsInstanceId,
              payload: { vpsInstanceId, providerInstanceId, label },
              userId: null,
            });
          } catch (shutdownErr) {
            console.error(
              `Wallet-suspension: failed to enqueue shutdown of Linode ${providerInstanceId} for VPS ${vpsInstanceId} (DB status already flipped):`,
              shutdownErr,
            );
          }
        }
      }
    } catch (error) {
      console.error('Error suspending VPS for insufficient wallet balance:', error);
    }
  }

  /**
   * Resume any VPSes that were suspended due to wallet depletion, after the org
   * has funded their wallet. Called from the wallet-funding success path.
   *
   * Only resumes 'wallet_depleted' suspensions — never 'insufficient_egress_credits'
   * (a separate subsystem). A VPS is resumed only if the current wallet balance
   * can cover at least one more billing cycle's worth of hourly cost (a small
   * floor to avoid an immediate re-suspend on the next tick).
   */
  static async resumeSuspendedVPSesForOrg(organizationId: string): Promise<void> {
    try {
      // Compute the current wallet balance.
      const walletRow = await query(
        'SELECT balance FROM wallets WHERE organization_id = $1',
        [organizationId],
      );
      if (walletRow.rows.length === 0) return;
      let remaining = parseFloat(walletRow.rows[0].balance);

      // Find wallet-depleted suspensions for this org.
      const suspended = await query(
        `SELECT id, provider_instance_id, label, plan_id
         FROM vps_instances
         WHERE organization_id = $1
           AND status = 'suspended'
           AND suspended_reason = 'wallet_depleted'`,
        [organizationId],
      );

      for (const row of suspended.rows) {
        const providerInstanceId = Number(row.provider_instance_id);
        if (!Number.isFinite(providerInstanceId)) {
          continue;
        }

        // Estimate one cycle of hourly cost to gate the resume. Fall back to a
        // tiny floor ($0.05) so a funded wallet always resumes a cheap instance.
        // Subtract each successful resume from remaining so N VMs cannot all
        // boot on funds that only cover one.
        const hourlyRate = await this.getVPSHourlyRate(row.id);
        const resumeFloor = Math.max(hourlyRate, 0.05);
        if (remaining < resumeFloor) {
          // Still can't cover a cycle — leave it suspended.
          continue;
        }

        try {
          // Durable boot job — drained inline so the VPS comes back during the
          // top-up flow; on failure the worker retries with backoff and the
          // job stays visible on the admin queue.
          const resumeJob = await enqueueProvisioningJob({
            organizationId,
            provider: 'linode',
            action: 'unsuspend',
            targetType: 'vps_instance',
            targetId: row.id,
            payload: {
              vpsInstanceId: row.id,
              providerInstanceId,
              label: row.label,
              balanceAtResume: remaining,
              remainingAfterResume: Number((remaining - resumeFloor).toFixed(6)),
            },
            userId: null,
          });
          await processProvisioningJobById(resumeJob.id, {
            rescheduleOnFailure: true,
          });

          remaining = Number((remaining - resumeFloor).toFixed(6));
        } catch (bootErr) {
          console.error(
            `Failed to resume (boot) Linode ${providerInstanceId} for VPS ${row.id}:`,
            bootErr,
          );
        }
      }
    } catch (error) {
      console.error('Error resuming suspended VPSes for org:', error);
    }
  }

  /**
   * Look up the hourly rate for a VPS instance from its plan, mirroring the
   * computation in getActiveVPSInstances. Returns a best-effort estimate.
   */
  /**
   * Settle the open partial hour at the CURRENT rate before a mid-period rate
   * change (backup enable/disable). Advances last_billed_at on success so the
   * new rate applies only going forward.
   */
  static async settlePartialPeriodBeforeRateChange(
    vpsInstanceId: string,
  ): Promise<{ settled: boolean; amount: number }> {
    return await transaction(async (client) => {
      const locked = await client.query(
        `SELECT id, organization_id, label, status, last_billed_at, created_at,
                backup_frequency, plan_id
         FROM vps_instances
         WHERE id = $1
         FOR UPDATE`,
        [vpsInstanceId],
      );
      if (locked.rows.length === 0) {
        return { settled: false, amount: 0 };
      }
      const live = locked.rows[0];
      const billingPeriodStart = live.last_billed_at
        ? new Date(live.last_billed_at)
        : new Date(live.created_at);
      const billingPeriodEnd = new Date();
      const hoursElapsed = Math.max(
        (billingPeriodEnd.getTime() - billingPeriodStart.getTime()) / MS_PER_HOUR,
        0,
      );

      const planResult = await client.query(
        `SELECT base_price, markup_price, backup_price_hourly, backup_upcharge_hourly
         FROM vps_plans
         WHERE id::text = $1 OR provider_plan_id = $1
         LIMIT 1`,
        [live.plan_id],
      );
      const plan = planResult.rows[0];
      let hourlyRate = 0.027;
      if (plan) {
        hourlyRate = (parseFloat(plan.base_price) + parseFloat(plan.markup_price)) / 730;
        if (live.backup_frequency === 'daily' || live.backup_frequency === 'weekly') {
          hourlyRate +=
            (parseFloat(plan.backup_price_hourly) || 0) +
            (parseFloat(plan.backup_upcharge_hourly) || 0);
        }
      }
      const totalAmount = Number((hourlyRate * hoursElapsed).toFixed(6));

      if (totalAmount <= 0) {
        await client.query(
          'UPDATE vps_instances SET last_billed_at = $1, updated_at = NOW() WHERE id = $2',
          [billingPeriodEnd, live.id],
        );
        return { settled: true, amount: 0 };
      }

      const walletResult = await client.query(
        'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
        [live.organization_id],
      );
      if (walletResult.rows.length === 0) {
        await client.query(
          `INSERT INTO vps_billing_cycles (
             vps_instance_id, organization_id, billing_period_start, billing_period_end,
             hourly_rate, total_amount, status, metadata
           ) VALUES ($1, $2, $3, $4, $5, $6, 'failed', $7)`,
          [
            live.id,
            live.organization_id,
            billingPeriodStart,
            billingPeriodEnd,
            Number(hourlyRate.toFixed(6)),
            totalAmount,
            JSON.stringify({ reason: 'no_wallet', type: 'rate_change_settle' }),
          ],
        );
        return { settled: false, amount: 0 };
      }

      const currentBalance = parseFloat(walletResult.rows[0].balance);
      if (currentBalance < totalAmount) {
        await client.query(
          `INSERT INTO vps_billing_cycles (
             vps_instance_id, organization_id, billing_period_start, billing_period_end,
             hourly_rate, total_amount, status, metadata
           ) VALUES ($1, $2, $3, $4, $5, $6, 'failed', $7)`,
          [
            live.id,
            live.organization_id,
            billingPeriodStart,
            billingPeriodEnd,
            Number(hourlyRate.toFixed(6)),
            totalAmount,
            JSON.stringify({
              reason: 'insufficient_balance',
              type: 'rate_change_settle',
              wallet_balance: currentBalance,
            }),
          ],
        );
        return { settled: false, amount: 0 };
      }

      const newBalance = roundCurrencyAmount(currentBalance - totalAmount);
      await client.query(
        'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2',
        [newBalance, walletResult.rows[0].id],
      );
      const txnInsert = await client.query(
        `INSERT INTO payment_transactions
           (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
         VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
         RETURNING id`,
        [
          live.organization_id,
          -totalAmount,
          `VPS rate-change settle - ${live.label}`,
          JSON.stringify({
            balance_before: currentBalance,
            balance_after: newBalance,
            type: 'rate_change_settle',
          }),
        ],
      );
      await client.query(
        `INSERT INTO vps_billing_cycles (
           vps_instance_id, organization_id, billing_period_start, billing_period_end,
           hourly_rate, total_amount, status, payment_transaction_id, metadata
         ) VALUES ($1, $2, $3, $4, $5, $6, 'billed', $7, $8)`,
        [
          live.id,
          live.organization_id,
          billingPeriodStart,
          billingPeriodEnd,
          Number(hourlyRate.toFixed(6)),
          totalAmount,
          txnInsert.rows[0]?.id ?? null,
          JSON.stringify({
            hours_elapsed: hoursElapsed,
            type: 'rate_change_settle',
          }),
        ],
      );
      await client.query(
        'UPDATE vps_instances SET last_billed_at = $1, updated_at = NOW() WHERE id = $2',
        [billingPeriodEnd, live.id],
      );
      return { settled: true, amount: totalAmount };
    });
  }

  static async getVPSHourlyRate(vpsInstanceId: string): Promise<number> {
    try {
      const result = await query(
        `SELECT COALESCE(
           (
             ((vp.base_price + vp.markup_price) / 730) +
             CASE
               WHEN vi.backup_frequency IN ('daily', 'weekly') THEN
                 (COALESCE(vp.backup_price_hourly, 0) + COALESCE(vp.backup_upcharge_hourly, 0))
               ELSE 0
             END
           ),
           0.027
         ) AS hourly_rate
         FROM vps_instances vi
         LEFT JOIN vps_plans vp ON (vp.id::text = vi.plan_id OR vp.provider_plan_id = vi.plan_id)
         WHERE vi.id = $1
         LIMIT 1`,
        [vpsInstanceId],
      );
      if (result.rows.length > 0) {
        return parseFloat(result.rows[0].hourly_rate) || 0.027;
      }
      return 0.027;
    } catch {
      return 0.027;
    }
  }

}
