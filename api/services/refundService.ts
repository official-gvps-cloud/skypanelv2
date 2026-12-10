import { query, transaction } from '../lib/database.js';
import { logActivity } from './activityLogger.js';
import type { PoolClient } from 'pg';

export interface CreateRefundRequest {
  organizationId: string;
  userId: string;
  originalTransactionId?: string;
  originalBillingCycleId?: string;
  originalHostingSubscriptionId?: string;
  originalHostingBillingCycleId?: string;
  paypalCaptureId?: string;
  amount: number;
  currency: string;
  reason: string;
  initiatedBy: string;
  initiatedByType: 'admin' | 'admin_hosting' | 'user_request' | 'org_self_service' | 'system_prorated';
}

export class RefundService {
  private static hostingRefundSchemaEnsured = false;

  private static async ensureHostingRefundSchema(client?: PoolClient): Promise<void> {
    if (this.hostingRefundSchemaEnsured) {
      return;
    }

    const queryFn = client
      ? (text: string, params?: unknown[]) => client.query(text, params)
      : (text: string, params?: unknown[]) => query(text, params);

    await queryFn(`
      CREATE TABLE IF NOT EXISTS billing_invoices (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        invoice_number text NOT NULL,
        html_content text NOT NULL,
        data jsonb NOT NULL DEFAULT '{}',
        total_amount numeric(12,4) NOT NULL DEFAULT 0.0000,
        currency text NOT NULL DEFAULT 'USD',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryFn(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'hosting_billing_cycle_status') THEN
          CREATE TYPE hosting_billing_cycle_status AS ENUM ('pending', 'paid', 'failed', 'refunded', 'cancelled');
        END IF;
      END $$
    `);
    await queryFn(`
      CREATE TABLE IF NOT EXISTS hosting_billing_cycles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        hosting_subscription_id uuid NOT NULL REFERENCES hosting_subscriptions(id) ON DELETE CASCADE,
        plan_id uuid REFERENCES hosting_plans(id) ON DELETE SET NULL,
        plan_name text NOT NULL,
        domain text NOT NULL,
        cycle_type varchar(20) NOT NULL DEFAULT 'renewal',
        period_start timestamptz NOT NULL,
        period_end timestamptz NOT NULL,
        amount numeric(12,6) NOT NULL,
        currency varchar(10) NOT NULL DEFAULT 'USD',
        status hosting_billing_cycle_status NOT NULL DEFAULT 'pending',
        failure_reason text,
        payment_transaction_id uuid REFERENCES payment_transactions(id) ON DELETE SET NULL,
        invoice_id uuid REFERENCES billing_invoices(id) ON DELETE SET NULL,
        refunded_amount numeric(12,6) NOT NULL DEFAULT 0,
        metadata jsonb NOT NULL DEFAULT '{}',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryFn(`
      ALTER TABLE refunds
        ADD COLUMN IF NOT EXISTS original_hosting_billing_cycle_id uuid REFERENCES hosting_billing_cycles(id) ON DELETE SET NULL
    `);
    await queryFn(`CREATE INDEX IF NOT EXISTS idx_refunds_original_hosting_cycle ON refunds(original_hosting_billing_cycle_id)`);

    this.hostingRefundSchemaEnsured = true;
  }

  static async createRefund(request: CreateRefundRequest): Promise<{ refundId: string; status: string }> {
    await this.ensureHostingRefundSchema();

    // PayPal is retired as a payment rail — provider refunds no longer exist.
    // Wallet-only paths (hosting cancel, VPS prorate) create refunds here;
    // goodwill adjustments for wallet top-ups use the admin manual-adjust
    // endpoint (POST /api/admin/billing/transactions) instead. The historical
    // paypal_capture_id column is still written when a caller supplies one.
    const result = await query(
      `INSERT INTO refunds (
         organization_id, user_id, original_transaction_id, original_billing_cycle_id,
         original_hosting_subscription_id, original_hosting_billing_cycle_id,
         paypal_capture_id, amount, currency, reason, status, initiated_by, initiated_by_type
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', $11, $12)
       RETURNING id, status`,
      [
        request.organizationId,
        request.userId,
        request.originalTransactionId || null,
        request.originalBillingCycleId || null,
        request.originalHostingSubscriptionId || null,
        request.originalHostingBillingCycleId || null,
        request.paypalCaptureId || null,
        request.amount,
        request.currency,
        request.reason,
        request.initiatedBy,
        request.initiatedByType,
      ]
    );

    return { refundId: result.rows[0].id, status: result.rows[0].status };
  }

  static async calculateProratedVpsRefund(billingCycleId: string): Promise<number> {
    const result = await query(
      `SELECT c.hourly_rate, c.billing_period_end, vi.last_billed_at
       FROM vps_billing_cycles c
       LEFT JOIN vps_instances vi ON vi.id = c.vps_instance_id
       WHERE c.id = $1`,
      [billingCycleId]
    );
    if (result.rows.length === 0) return 0;

    const cycle = result.rows[0];
    const hourlyRate = parseFloat(cycle.hourly_rate);
    if (!Number.isFinite(hourlyRate) || hourlyRate <= 0) {
      return 0;
    }

    // last_billed_at lives on vps_instances (not cycles). When it is in the
    // future the customer still has prepaid unused time from create/settle.
    const cursorRaw = cycle.last_billed_at || cycle.billing_period_end;
    if (!cursorRaw) return 0;

    const cursor = new Date(cursorRaw);
    const now = new Date();
    if (cursor.getTime() <= now.getTime()) {
      return 0;
    }

    const remainingHours = Math.min(
      1,
      (cursor.getTime() - now.getTime()) / (1000 * 60 * 60),
    );
    return Math.round(remainingHours * hourlyRate * 100) / 100;
  }

  static async calculateProratedHostingRefund(subscriptionId: string): Promise<number> {
    const details = await this.calculateProratedHostingRefundDetails(subscriptionId);
    return details.amount;
  }

  private static async calculateProratedHostingRefundDetails(subscriptionId: string): Promise<{
    amount: number;
    hostingBillingCycleId?: string;
    originalTransactionId?: string;
  }> {
    await this.ensureHostingRefundSchema();

    const cycleResult = await query(
      `SELECT id, amount, refunded_amount, period_start, period_end, payment_transaction_id
       FROM hosting_billing_cycles
       WHERE hosting_subscription_id = $1
         AND status = 'paid'
         AND period_start <= now()
         AND period_end > now()
       ORDER BY period_start DESC
       LIMIT 1`,
      [subscriptionId]
    );

    if (cycleResult.rows.length > 0) {
      const cycle = cycleResult.rows[0];
      const periodStart = new Date(cycle.period_start);
      const periodEnd = new Date(cycle.period_end);
      const now = new Date();
      const totalMs = periodEnd.getTime() - periodStart.getTime();
      const remainingMs = Math.max(0, periodEnd.getTime() - now.getTime());
      const chargedAmount = parseFloat(cycle.amount);
      const refundedAmount = parseFloat(cycle.refunded_amount ?? 0);
      const refundableAmount = Math.max(0, chargedAmount - refundedAmount);

      if (totalMs > 0 && refundableAmount > 0) {
        return {
          amount: Math.round(refundableAmount * (remainingMs / totalMs) * 100) / 100,
          hostingBillingCycleId: cycle.id,
          originalTransactionId: cycle.payment_transaction_id || undefined,
        };
      }

      return {
        amount: 0,
        hostingBillingCycleId: cycle.id,
        originalTransactionId: cycle.payment_transaction_id || undefined,
      };
    }

    // No paid billing cycle covers "now". We only refund money actually charged
    // for a period that includes the current moment, so there is nothing
    // legitimately refundable here. The previous fallback (recomputing a refund
    // from `last_billed_at || created_at` over a hardcoded 30-day window using
    // the current plan price) could return the full monthly price for a
    // subscription with no cycle — an over-refund / abuse path. Returning 0
    // closes that path; the cancellation itself still succeeds (the cancel route
    // treats a null refundId as non-fatal).
    console.warn(
      `[refundService] Hosting subscription ${subscriptionId} has no paid billing cycle covering now(); no prorated refund issued.`
    );
    return { amount: 0 };
  }

  static async createProratedVpsRefund(billingCycleId: string, actorUserId: string): Promise<string | null> {
    const amount = await this.calculateProratedVpsRefund(billingCycleId);
    if (amount <= 0) return null;

    const cycleResult = await query(
      `SELECT c.organization_id, c.total_amount, vi.created_by AS user_id
       FROM vps_billing_cycles c
       JOIN vps_instances vi ON vi.id = c.vps_instance_id
       WHERE c.id = $1`,
      [billingCycleId]
    );
    if (cycleResult.rows.length === 0) return null;

    const cycle = cycleResult.rows[0];
    const { refundId } = await this.createRefund({
      organizationId: cycle.organization_id,
      userId: cycle.user_id,
      originalBillingCycleId: billingCycleId,
      amount,
      currency: 'USD',
      reason: 'Prorated refund for VPS deletion',
      initiatedBy: actorUserId,
      initiatedByType: 'system_prorated',
    });

    // Wallet credit only (no PayPal). Amount comes from calculateProratedVpsRefund
    // (prepaid unused hours via last_billed_at), capped by cycle total minus priors.
    await transaction(async (client) => {
      const lockedCycleResult = await client.query(
        `SELECT total_amount, billing_period_start, billing_period_end
         FROM vps_billing_cycles
         WHERE id = $1
         FOR UPDATE`,
        [billingCycleId],
      );
      if (lockedCycleResult.rows.length === 0) {
        await client.query(
          `UPDATE refunds SET status = 'cancelled', updated_at = now() WHERE id = $1`,
          [refundId],
        );
        return;
      }
      const priorRefundResult = await client.query(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM refunds
         WHERE original_billing_cycle_id = $1
           AND status IN ('completed', 'processing')
           AND id <> $2`,
        [billingCycleId, refundId],
      );
      const priorRefunded = Number(priorRefundResult.rows[0]?.total ?? 0);
      if (priorRefunded > 0) {
        await client.query(
          `UPDATE refunds SET status = 'cancelled', amount = 0, updated_at = now() WHERE id = $1`,
          [refundId],
        );
        return;
      }
      const lockedCycle = lockedCycleResult.rows[0];
      const remainingAmount = Math.max(0, Number(lockedCycle.total_amount) - priorRefunded);
      const actualAmount = Math.min(amount, remainingAmount);
      if (actualAmount <= 0) {
        await client.query(
          `UPDATE refunds SET status = 'cancelled', amount = 0, updated_at = now() WHERE id = $1`,
          [refundId],
        );
        return;
      }
      const walletResult = await client.query(
        `SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE`,
        [cycle.organization_id],
      );
      if (walletResult.rows.length === 0) {
        throw new Error(`Wallet not found for organization ${cycle.organization_id}`);
      }

      const wallet = walletResult.rows[0];
      const balanceBefore = parseFloat(wallet.balance);
      const balanceAfter = Number((balanceBefore + actualAmount).toFixed(6));

      await client.query(
        `UPDATE wallets SET balance = $1, updated_at = now() WHERE id = $2`,
        [balanceAfter, wallet.id],
      );

      await client.query(
        `INSERT INTO payment_transactions (
           organization_id, amount, currency, payment_method, payment_provider,
           status, description, metadata
         )
         VALUES ($1, $2, 'USD', 'wallet_credit', 'internal', 'refunded', $3, $4)`,
        [
          cycle.organization_id,
          actualAmount,
          'Prorated refund for VPS deletion',
          JSON.stringify({
            wallet_type: 'main',
            refund_id: refundId,
            original_billing_cycle_id: billingCycleId,
            balance_before: balanceBefore,
            balance_after: balanceAfter,
          }),
        ],
      );

      await client.query(
        `UPDATE refunds SET status = 'completed', amount = $1, updated_at = now() WHERE id = $2`,
        [actualAmount, refundId],
      );
    });

    return refundId;
  }

  static async createProratedHostingRefund(subscriptionId: string, actorUserId: string): Promise<string | null> {
    const refundDetails = await this.calculateProratedHostingRefundDetails(subscriptionId);
    if (refundDetails.amount <= 0) return null;

    const subResult = await query(
      `SELECT organization_id, created_by FROM hosting_subscriptions WHERE id = $1`,
      [subscriptionId]
    );
    if (subResult.rows.length === 0) return null;

    const sub = subResult.rows[0];
    const { refundId } = await this.createRefund({
      organizationId: sub.organization_id,
      userId: sub.created_by,
      originalTransactionId: refundDetails.originalTransactionId,
      originalHostingSubscriptionId: subscriptionId,
      originalHostingBillingCycleId: refundDetails.hostingBillingCycleId,
      amount: refundDetails.amount,
      currency: 'USD',
      reason: 'Prorated refund for hosting cancellation',
      initiatedBy: actorUserId,
      initiatedByType: 'system_prorated',
    });

    await transaction(async (client) => {
      let actualAmount = refundDetails.amount;
      if (refundDetails.hostingBillingCycleId) {
        const lockedCycleResult = await client.query(
          `SELECT amount, refunded_amount, period_start, period_end
           FROM hosting_billing_cycles
           WHERE id = $1
           FOR UPDATE`,
          [refundDetails.hostingBillingCycleId],
        );
        if (lockedCycleResult.rows.length === 0) return;
        const priorRefundResult = await client.query(
          `SELECT 1
           FROM refunds
           WHERE original_hosting_billing_cycle_id = $1
             AND status IN ('completed', 'processing')
             AND id <> $2
           LIMIT 1`,
          [refundDetails.hostingBillingCycleId, refundId],
        );
        if (priorRefundResult.rows.length > 0) {
          await client.query(
            `UPDATE refunds SET status = 'cancelled', amount = 0, updated_at = now() WHERE id = $1`,
            [refundId],
          );
          return;
        }
        const lockedCycle = lockedCycleResult.rows[0];
        const cycleAmount = Number(lockedCycle.amount);
        const alreadyRefunded = Number(lockedCycle.refunded_amount ?? 0);
        const remaining = Math.max(0, cycleAmount - alreadyRefunded);
        const totalMs = Math.max(
          0,
          new Date(lockedCycle.period_end).getTime() -
            new Date(lockedCycle.period_start).getTime(),
        );
        const remainingMs = Math.max(
          0,
          new Date(lockedCycle.period_end).getTime() - Date.now(),
        );
        actualAmount = totalMs > 0
          ? Math.min(remaining, Math.round(remaining * (remainingMs / totalMs) * 1_000_000) / 1_000_000)
          : 0;
        if (actualAmount <= 0) {
          await client.query(
            `UPDATE refunds SET status = 'cancelled', amount = 0, updated_at = now() WHERE id = $1`,
            [refundId],
          );
          return;
        }
      }

      await this.creditHostingWalletForRefund(client, {
        organizationId: sub.organization_id,
        subscriptionId,
        refundId,
        amount: actualAmount,
        reason: 'Prorated refund for hosting cancellation',
        hostingBillingCycleId: refundDetails.hostingBillingCycleId,
      });

      if (refundDetails.hostingBillingCycleId) {
        await client.query(
          `UPDATE hosting_billing_cycles
           SET refunded_amount = refunded_amount + $1,
               status = CASE
                 WHEN refunded_amount + $1 >= amount THEN 'refunded'::hosting_billing_cycle_status
                 ELSE status
               END,
               updated_at = now()
           WHERE id = $2`,
          [actualAmount, refundDetails.hostingBillingCycleId]
        );
      }

      await client.query(
        `UPDATE refunds SET status = 'completed', amount = $1, updated_at = now() WHERE id = $2`,
        [actualAmount, refundId]
      );
    });

    return refundId;
  }

  static async processHostingWalletRefund(refundId: string): Promise<{ success: boolean; message: string }> {
    await this.ensureHostingRefundSchema();

    const refundResult = await query(`SELECT * FROM refunds WHERE id = $1`, [refundId]);
    if (refundResult.rows.length === 0) {
      return { success: false, message: 'Refund not found' };
    }

    const refund = refundResult.rows[0];
    if (!refund.original_hosting_subscription_id) {
      return { success: false, message: 'Refund is not linked to a hosting subscription' };
    }
    if (refund.status !== 'pending') {
      return { success: false, message: `Refund is ${refund.status}, not pending` };
    }

    await transaction(async (client) => {
      await this.creditHostingWalletForRefund(client, {
        organizationId: refund.organization_id,
        subscriptionId: refund.original_hosting_subscription_id,
        refundId,
        amount: parseFloat(refund.amount),
        reason: refund.reason,
        hostingBillingCycleId: refund.original_hosting_billing_cycle_id || undefined,
      });

      if (refund.original_hosting_billing_cycle_id) {
        await client.query(
          `UPDATE hosting_billing_cycles
           SET refunded_amount = refunded_amount + $1,
               status = CASE
                 WHEN refunded_amount + $1 >= amount THEN 'refunded'::hosting_billing_cycle_status
                 ELSE status
               END,
               updated_at = now()
           WHERE id = $2`,
          [refund.amount, refund.original_hosting_billing_cycle_id]
        );
      }

      await client.query(
        `UPDATE refunds SET status = 'completed', updated_at = now() WHERE id = $1`,
        [refundId]
      );
    });

    await logActivity({
      userId: refund.initiated_by,
      organizationId: refund.organization_id,
      eventType: 'billing.refund.completed',
      entityType: 'refund',
      entityId: refundId,
      message: `Hosting refund of ${refund.amount} ${refund.currency} credited to the main wallet`,
      status: 'success',
      metadata: {
        amount: refund.amount,
        hosting_subscription_id: refund.original_hosting_subscription_id,
      },
    });

    return { success: true, message: 'Hosting refund credited to the main wallet successfully' };
  }

  private static async creditHostingWalletForRefund(
    client: { query: PoolClient['query'] },
    input: {
      organizationId: string;
      subscriptionId: string;
      refundId: string;
      amount: number;
      reason: string;
      hostingBillingCycleId?: string;
    }
  ): Promise<void> {
    // Hosting refunds credit the single main wallet (hosting_wallets was
    // merged into wallets by migration 178).
    await client.query(
      `INSERT INTO wallets (organization_id, balance, currency)
       VALUES ($1, 0, 'USD')
       ON CONFLICT (organization_id) DO NOTHING`,
      [input.organizationId]
    );

    const walletResult = await client.query(
      `SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE`,
      [input.organizationId]
    );
    if (walletResult.rows.length === 0) {
      throw new Error('Wallet not found');
    }

    const wallet = walletResult.rows[0];
    const balanceBefore = parseFloat(wallet.balance);
    const balanceAfter = Number((balanceBefore + input.amount).toFixed(6));

    await client.query(
      `UPDATE wallets SET balance = $1, updated_at = now() WHERE id = $2`,
      [balanceAfter, wallet.id]
    );

    await client.query(
      `INSERT INTO payment_transactions (
         organization_id, amount, currency, payment_method, payment_provider,
         status, description, metadata
       )
       VALUES ($1, $2, 'USD', 'wallet_credit', 'internal', 'refunded', $3, $4)`,
      [
        input.organizationId,
        input.amount,
        input.reason,
        JSON.stringify({
          wallet_type: 'main',
          refund_id: input.refundId,
          hosting_subscription_id: input.subscriptionId,
          hosting_billing_cycle_id: input.hostingBillingCycleId || null,
          balance_before: balanceBefore,
          balance_after: balanceAfter,
        }),
      ]
    );
  }

  static async listRefunds(filters: {
    organizationId?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<any[]> {
    let sql = `SELECT r.*, u.email as user_email, org.name as organization_name, ib.email as initiated_by_email
               FROM refunds r
               JOIN users u ON u.id = r.user_id
               JOIN organizations org ON org.id = r.organization_id
               LEFT JOIN users ib ON ib.id = r.initiated_by
               WHERE 1=1`;
    const params: any[] = [];
    let paramIndex = 1;

    if (filters.organizationId) {
      sql += ` AND r.organization_id = $${paramIndex++}`;
      params.push(filters.organizationId);
    }
    if (filters.status) {
      sql += ` AND r.status = $${paramIndex++}`;
      params.push(filters.status);
    }

    sql += ` ORDER BY r.created_at DESC`;

    if (filters.limit) {
      sql += ` LIMIT $${paramIndex++}`;
      params.push(filters.limit);
    }
    if (filters.offset) {
      sql += ` OFFSET $${paramIndex++}`;
      params.push(filters.offset);
    }

    const result = await query(sql, params);
    return result.rows;
  }
}
