import type { PoolClient } from 'pg';
import { query, transaction } from '../lib/database.js';
import { logActivity } from './activityLogger.js';
import { linodeService } from './linodeService.js';
import {
  PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL,
  computePlatformBackupPriceMonthly,
  prorateMonthlyAmount,
} from '../lib/platformBillingMath.js';
import {
  sendPlatformCancelledEmail,
  sendPlatformRenewalFailedEmail,
  resolveUserEmailAndName,
} from './emailService.js';
import {
  OrderPricingError,
  quoteOrderPrice,
  redeemCoupon,
} from './orderPricingService.js';

const toCurrency = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? 0));
  return Number.isFinite(parsed) ? Number(parsed.toFixed(6)) : 0;
};

const addMonths = (date: Date, months: number): Date => {
  const next = new Date(date.getTime());
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const daysInTarget = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, daysInTarget));
  return next;
};

export class PlatformBillingPaymentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlatformBillingPaymentError';
  }
}

export class PlatformBillingService {
  static async ensureWallet(organizationId: string, client?: PoolClient): Promise<void> {
    const sql = `INSERT INTO wallets (organization_id, balance, currency)
                 VALUES ($1, 0, 'USD')
                 ON CONFLICT (organization_id) DO NOTHING`;
    if (client) await client.query(sql, [organizationId]);
    else await query(sql, [organizationId]);
  }

  static async getBalance(organizationId: string): Promise<number> {
    await this.ensureWallet(organizationId);
    const result = await query(
      `SELECT balance FROM wallets WHERE organization_id = $1`,
      [organizationId],
    );
    return toCurrency(result.rows[0]?.balance);
  }

  /**
   * Debit a prepaid month from the main org wallet. Caller must already hold
   * the wallet row lock (`SELECT … FOR UPDATE`) on the same client.
   */
  static async debitLockedWallet(
    client: PoolClient,
    organizationId: string,
    amount: number,
    description: string,
    metadata: Record<string, unknown>,
  ): Promise<{ transactionId: string; balanceBefore: number; balanceAfter: number }> {
    const walletResult = await client.query(
      `SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE`,
      [organizationId],
    );
    if (walletResult.rows.length === 0) {
      throw new PlatformBillingPaymentError('Wallet not found');
    }
    const balanceBefore = toCurrency(walletResult.rows[0].balance);
    const debit = toCurrency(amount);
    if (balanceBefore < debit) {
      throw new PlatformBillingPaymentError('Insufficient wallet balance');
    }
    const balanceAfter = toCurrency(balanceBefore - debit);
    await client.query(
      `UPDATE wallets SET balance = $1, updated_at = now() WHERE id = $2`,
      [balanceAfter, walletResult.rows[0].id],
    );
    const tx = await client.query(
      `INSERT INTO payment_transactions (
         organization_id, amount, currency, payment_method, payment_provider,
         status, description, metadata
       )
       VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
       RETURNING id`,
      [
        organizationId,
        -debit,
        description,
        JSON.stringify({ ...metadata, wallet_type: 'main', balance_before: balanceBefore, balance_after: balanceAfter }),
      ],
    );
    return { transactionId: tx.rows[0].id, balanceBefore, balanceAfter };
  }

  /**
   * Credit a prepaid month back to the main org wallet. Caller must already
   * hold the wallet row lock (`SELECT … FOR UPDATE`) on the same client.
   */
  static async creditLockedWallet(
    client: PoolClient,
    organizationId: string,
    amount: number,
    description: string,
    metadata: Record<string, unknown>,
  ): Promise<{ transactionId: string; balanceBefore: number; balanceAfter: number }> {
    const walletResult = await client.query(
      `SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE`,
      [organizationId],
    );
    if (walletResult.rows.length === 0) {
      throw new PlatformBillingPaymentError('Wallet not found');
    }
    const balanceBefore = toCurrency(walletResult.rows[0].balance);
    const credit = toCurrency(amount);
    const balanceAfter = toCurrency(balanceBefore + credit);
    await client.query(
      `UPDATE wallets SET balance = $1, updated_at = now() WHERE id = $2`,
      [balanceAfter, walletResult.rows[0].id],
    );
    const tx = await client.query(
      `INSERT INTO payment_transactions (
         organization_id, amount, currency, payment_method, payment_provider,
         status, description, metadata
       )
       VALUES ($1, $2, 'USD', 'wallet_credit', 'internal', 'completed', $3, $4)
       RETURNING id`,
      [
        organizationId,
        credit,
        description,
        JSON.stringify({ ...metadata, wallet_type: 'main', balance_before: balanceBefore, balance_after: balanceAfter }),
      ],
    );
    return { transactionId: tx.rows[0].id, balanceBefore, balanceAfter };
  }

  /**
   * Unfulfilled purchase: Linode was never created. Credit the initial debit
   * and keep the platform_servers row as destroyed (audit log — never DELETE).
   * No-op if a provider instance exists or the row is already destroyed/credited.
   */
  static async creditUnfulfilledPurchase(input: {
    serverId: string;
    organizationId?: string;
    reason: string;
    actorUserId?: string;
  }): Promise<{ credited: boolean; alreadyHandled?: boolean }> {
    return transaction(async (client) => {
      const found = input.organizationId
        ? await client.query(
            `SELECT * FROM platform_servers WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
            [input.serverId, input.organizationId],
          )
        : await client.query(
            `SELECT * FROM platform_servers WHERE id = $1 FOR UPDATE`,
            [input.serverId],
          );
      const server = found.rows[0];
      if (!server) return { credited: false, alreadyHandled: true };
      if (server.provider_instance_id) {
        return { credited: false, alreadyHandled: true };
      }
      if (!['provisioning', 'degraded'].includes(server.status)) {
        return { credited: false, alreadyHandled: true };
      }

      const cycle = await client.query(
        `SELECT * FROM platform_billing_cycles
         WHERE server_id = $1 AND cycle_type = 'initial' AND status = 'paid'
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE`,
        [server.id],
      );
      const paid = cycle.rows[0];
      if (!paid) {
        await client.query(
          `UPDATE platform_servers
           SET status = 'destroyed', cancel_at_period_end = true, agent_error = $2, updated_at = now()
           WHERE id = $1 AND status <> 'destroyed'`,
          [server.id, input.reason],
        );
        return { credited: false, alreadyHandled: true };
      }

      await this.ensureWallet(server.organization_id, client);
      const amount = toCurrency(paid.amount);
      await this.creditLockedWallet(
        client,
        server.organization_id,
        amount,
        `App Platform unfulfilled purchase: ${server.label}`,
        {
          plan_id: server.plan_id,
          server_id: server.id,
          cycle_id: paid.id,
          reason: input.reason,
        },
      );
      await client.query(
        `UPDATE platform_billing_cycles SET status = 'cancelled', updated_at = now() WHERE id = $1`,
        [paid.id],
      );
      await client.query(
        `UPDATE platform_servers
         SET status = 'destroyed', cancel_at_period_end = true, agent_error = $2, updated_at = now()
         WHERE id = $1 AND status <> 'destroyed'`,
        [server.id, input.reason],
      );

      await logActivity({
        userId: input.actorUserId || server.created_by || '00000000-0000-0000-0000-000000000000',
        organizationId: server.organization_id,
        eventType: 'platform.server.provision_refunded',
        entityType: 'platform_server',
        entityId: server.id,
        message: `App Platform server ${server.label} provision failed — wallet credited`,
        status: 'info',
        metadata: { reason: input.reason, amount, refunded: true },
      });

      return { credited: true };
    });
  }

  static async purchaseServer(input: {
    organizationId: string;
    userId: string;
    planId: string;
    region: string;
    deployType: 'docker';
    label: string;
    backupsEnabled?: boolean;
    pendingInstall?: { kind: 'template' | 'stack'; templateId: string } | null;
    couponCode?: string | null;
    taxCountry?: string | null;
    taxRegion?: string | null;
  }): Promise<{ server: any; plan: any; periodStart: Date; periodEnd: Date; backupMonthly: number }> {
    return transaction(async (client) => {
      await this.ensureWallet(input.organizationId, client);

      const planResult = await client.query(
        `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL} WHERE p.id = $1 AND p.is_active = true`,
        [input.planId],
      );
      if (planResult.rows.length === 0) {
        throw new Error('App Platform plan not found');
      }
      const plan = planResult.rows[0];
      const backupMonthly = computePlatformBackupPriceMonthly(plan);
      const catalogAmount = toCurrency(
        Number(plan.price_monthly) + (input.backupsEnabled ? backupMonthly : 0),
      );
      let amount = catalogAmount;
      let pricingBreakdown = null;
      try {
        pricingBreakdown = await quoteOrderPrice({
          organizationId: input.organizationId,
          subtotal: catalogAmount,
          kind: 'platform',
          couponCode: input.couponCode,
          taxCountry: input.taxCountry,
          taxRegion: input.taxRegion,
        });
        amount = toCurrency(pricingBreakdown.total);
      } catch (pricingError) {
        if (pricingError instanceof OrderPricingError) {
          throw pricingError;
        }
        throw pricingError;
      }
      const periodStart = new Date();
      const periodEnd = addMonths(periodStart, 1);

      const serverResult = await client.query(
        `INSERT INTO platform_servers (
           organization_id, plan_id, label, deploy_type, status, region,
           cancel_at_period_end, period_start, period_end, created_by, pending_install,
           backups_enabled
         )
         VALUES ($1, $2, $3, $4, 'provisioning', $5, false, $6, $7, $8, $9::jsonb, $10)
         RETURNING *`,
        [
          input.organizationId,
          plan.id,
          input.label,
          input.deployType,
          input.region,
          periodStart,
          periodEnd,
          input.userId,
          input.pendingInstall ? JSON.stringify(input.pendingInstall) : null,
          input.backupsEnabled === true,
        ],
      );
      const server = serverResult.rows[0];

      const debit = await this.debitLockedWallet(
        client,
        input.organizationId,
        amount,
        `App Platform purchase: ${plan.name}${input.backupsEnabled ? ' + backups' : ''}`,
        {
          plan_id: plan.id,
          server_id: server.id,
          cycle_type: 'initial',
          backups_enabled: input.backupsEnabled === true,
          backup_price_monthly: input.backupsEnabled ? backupMonthly : 0,
          pricing: pricingBreakdown,
        },
      );

      if (pricingBreakdown?.couponId) {
        await redeemCoupon(client, {
          organizationId: input.organizationId,
          userId: input.userId,
          kind: 'platform',
          orderRef: server.id,
          breakdown: pricingBreakdown,
        });
      }

      const cycle = await client.query(
        `INSERT INTO platform_billing_cycles (
           organization_id, server_id, plan_id, plan_name, cycle_type,
           period_start, period_end, amount, currency, status, payment_transaction_id
         )
         VALUES ($1, $2, $3, $4, 'initial', $5, $6, $7, 'USD', 'paid', $8)
         RETURNING id`,
        [
          input.organizationId,
          server.id,
          plan.id,
          plan.name,
          periodStart,
          periodEnd,
          amount,
          debit.transactionId,
        ],
      );

      await logActivity({
        userId: input.userId,
        organizationId: input.organizationId,
        eventType: 'platform.server.created',
        entityType: 'platform_server',
        entityId: server.id,
        message: `App Platform server ${server.label} purchased (${plan.name}${input.backupsEnabled ? ' + backups' : ''})`,
        status: 'success',
        metadata: {
          planId: plan.id,
          deployType: input.deployType,
          backupsEnabled: input.backupsEnabled === true,
          billingCycleId: cycle.rows[0].id,
        },
      });

      return { server, plan, periodStart, periodEnd, backupMonthly };
    });
  }

  /**
   * Customer cancel is always cancel-at-period-end. Paid rows are never
   * deleted here (no refund). If provision is still in flight, it sees
   * cancel_at_period_end and destroys the Linode if one was just created.
   */
  static async cancelAtPeriodEnd(serverId: string, organizationId: string, userId: string) {
    const found = await query(
      `SELECT * FROM platform_servers
       WHERE id = $1 AND organization_id = $2
         AND status NOT IN ('destroyed')`,
      [serverId, organizationId],
    );
    if (found.rows.length === 0) {
      throw new Error('App Platform server not found');
    }
    const server = found.rows[0];

    const result = await query(
      `UPDATE platform_servers
       SET cancel_at_period_end = true, updated_at = now()
       WHERE id = $1 AND organization_id = $2
         AND status NOT IN ('destroyed')
       RETURNING *`,
      [serverId, organizationId],
    );
    const updated = result.rows[0] || server;
    try {
      const { email, displayName } = await resolveUserEmailAndName(userId);
      if (email) {
        await sendPlatformCancelledEmail({
          to: email,
          displayName,
          serverLabel: updated.label,
        });
      }
    } catch (mailErr) {
      console.warn('platform_cancelled email failed:', mailErr);
    }
    await logActivity({
      userId,
      organizationId,
      eventType: 'platform.server.cancelled',
      entityType: 'platform_server',
      entityId: serverId,
      message: `App Platform server ${updated.label} will end at period close (no refund)`,
      status: 'info',
      metadata: { periodEnd: updated.period_end, refunded: false },
    });
    return updated;
  }

  /**
   * Charge a mid-period add-on (backup enable, plan upgrade delta) prorated to
   * the remaining time of the current billing period. One transaction: lock the
   * server + wallet rows, debit, and write an `adjustment` cycle row. An amount
   * that rounds to zero (period effectively over) is a no-op — the renewal
   * bills the full month. Throws PlatformBillingPaymentError on insufficient
   * balance (route maps to 402).
   */
  static async chargeProratedAddOn(input: {
    serverId: string;
    organizationId: string;
    monthlyPrice: number;
    description: string;
    kind: 'backups_enable' | 'plan_upgrade';
    actorUserId?: string;
  }): Promise<{ amount: number; transactionId: string | null; cycleId: string | null }> {
    return transaction(async (client) => {
      await this.ensureWallet(input.organizationId, client);
      const locked = await client.query(
        `SELECT s.*, p.name AS plan_name
         FROM platform_servers s
         LEFT JOIN platform_plans p ON p.id = s.plan_id
         WHERE s.id = $1 AND s.organization_id = $2
         FOR UPDATE OF s`,
        [input.serverId, input.organizationId],
      );
      const server = locked.rows[0];
      if (!server) throw new Error('App Platform server not found');

      const amount = prorateMonthlyAmount({
        monthlyPrice: input.monthlyPrice,
        periodStart: server.period_start,
        periodEnd: server.period_end,
      });
      if (amount <= 0) {
        return { amount: 0, transactionId: null, cycleId: null };
      }

      const debit = await this.debitLockedWallet(
        client,
        input.organizationId,
        amount,
        input.description,
        {
          server_id: server.id,
          plan_id: server.plan_id,
          cycle_type: 'adjustment',
          kind: input.kind,
        },
      );
      const cycle = await client.query(
        `INSERT INTO platform_billing_cycles (
           organization_id, server_id, plan_id, plan_name, cycle_type,
           period_start, period_end, amount, currency, status, payment_transaction_id, metadata
         )
         VALUES ($1, $2, $3, $4, 'adjustment', $5, $6, $7, 'USD', 'paid', $8, $9::jsonb)
         RETURNING id`,
        [
          input.organizationId,
          server.id,
          server.plan_id,
          server.plan_name || 'App Platform',
          server.period_start,
          server.period_end,
          amount,
          debit.transactionId,
          JSON.stringify({ kind: input.kind, description: input.description }),
        ],
      );
      return { amount, transactionId: debit.transactionId, cycleId: cycle.rows[0].id };
    });
  }

  /**
   * Apply a plan upgrade immediately: one transaction locks the server + wallet,
   * debits the prorated monthly delta, flips plan_id (platform row + hidden
   * vps_instances row) and enters `migrating`. The caller invokes the Linode
   * resize AFTER this resolves and, if Linode rejects it, calls
   * revertFailedPlanResize to refund and restore — same debit-then-provision
   * ordering as purchaseServer.
   */
  static async applyPlanUpgradeNow(input: {
    serverId: string;
    organizationId: string;
    targetPlanId: string;
    actorUserId?: string;
  }): Promise<{
    fromPlan: any;
    toPlan: any;
    charge: number;
    cycleId: string | null;
    previousStatus: string;
    previousHiddenPlanId: string | null;
    linodeType: string;
    providerInstanceId: string;
  }> {
    return transaction(async (client) => {
      await this.ensureWallet(input.organizationId, client);
      const locked = await client.query(
        `SELECT s.*, vi.plan_id AS hidden_plan_id
         FROM platform_servers s
         LEFT JOIN vps_instances vi ON vi.id = s.vps_instance_id
         WHERE s.id = $1 AND s.organization_id = $2
         FOR UPDATE OF s`,
        [input.serverId, input.organizationId],
      );
      const server = locked.rows[0];
      if (!server) throw new Error('App Platform server not found');
      if (!['ready', 'degraded', 'stopped'].includes(server.status)) {
        throw new PlatformBillingPaymentError(`Server is ${server.status} and cannot be resized right now`);
      }
      if (!server.provider_instance_id) {
        throw new PlatformBillingPaymentError('Server has no provider instance yet');
      }

      const fromRes = await client.query(
        `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL} WHERE p.id = $1`,
        [String(server.plan_id)],
      );
      const toRes = await client.query(
        `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL} WHERE p.id = $1 AND p.is_active = true`,
        [String(input.targetPlanId)],
      );
      const fromPlan = fromRes.rows[0];
      const toPlan = toRes.rows[0];
      if (!fromPlan) throw new Error('Current plan missing');
      if (!toPlan) throw new Error('Target plan not found or inactive');
      if (String(toPlan.id) === String(fromPlan.id)) {
        throw new PlatformBillingPaymentError('Server is already on that plan');
      }

      const monthlyDelta = Number(toPlan.price_monthly) - Number(fromPlan.price_monthly);
      const charge = monthlyDelta > 0
        ? prorateMonthlyAmount({
            monthlyPrice: monthlyDelta,
            periodStart: server.period_start,
            periodEnd: server.period_end,
          })
        : 0;

      let transactionId: string | null = null;
      let cycleId: string | null = null;
      if (charge > 0) {
        const debit = await this.debitLockedWallet(
          client,
          input.organizationId,
          charge,
          `App Platform plan change: ${fromPlan.name} → ${toPlan.name}`,
          {
            server_id: server.id,
            plan_id: toPlan.id,
            cycle_type: 'adjustment',
            kind: 'plan_upgrade',
          },
        );
        transactionId = debit.transactionId;
        const cycle = await client.query(
          `INSERT INTO platform_billing_cycles (
             organization_id, server_id, plan_id, plan_name, cycle_type,
             period_start, period_end, amount, currency, status, payment_transaction_id, metadata
           )
           VALUES ($1, $2, $3, $4, 'adjustment', $5, $6, $7, 'USD', 'paid', $8, $9::jsonb)
           RETURNING id`,
          [
            input.organizationId,
            server.id,
            toPlan.id,
            toPlan.name,
            server.period_start,
            server.period_end,
            charge,
            transactionId,
            JSON.stringify({
              kind: 'plan_upgrade',
              from_plan_id: fromPlan.id,
              to_plan_id: toPlan.id,
              from_plan_name: fromPlan.name,
              to_plan_name: toPlan.name,
            }),
          ],
        );
        cycleId = cycle.rows[0].id;
      }

      await client.query(
        `UPDATE platform_servers
         SET plan_id = $2, status = 'migrating', pending_plan_id = NULL, updated_at = now()
         WHERE id = $1`,
        [server.id, toPlan.id],
      );
      if (server.vps_instance_id && toPlan.vps_plan_id) {
        await client.query(
          `UPDATE vps_instances SET plan_id = $2, updated_at = now() WHERE id = $1 AND organization_id = $3`,
          [server.vps_instance_id, toPlan.vps_plan_id, input.organizationId],
        );
      }

      await logActivity({
        userId: input.actorUserId || server.created_by || '00000000-0000-0000-0000-000000000000',
        organizationId: input.organizationId,
        eventType: 'platform.server.resize',
        entityType: 'platform_server',
        entityId: server.id,
        message: `App Platform server ${server.label} plan change: ${fromPlan.name} → ${toPlan.name}`,
        status: 'success',
        metadata: {
          fromPlanId: fromPlan.id,
          toPlanId: toPlan.id,
          charge,
          monthlyDelta,
        },
      });

      return {
        fromPlan,
        toPlan,
        charge,
        cycleId,
        previousStatus: String(server.status),
        previousHiddenPlanId: server.hidden_plan_id ? String(server.hidden_plan_id) : null,
        linodeType: String(toPlan.linode_type || ''),
        providerInstanceId: String(server.provider_instance_id),
      };
    });
  }

  /**
   * Compensate an upgrade whose Linode resize was rejected: refund the prorated
   * delta, cancel the adjustment cycle, and restore the previous plan + status.
   * No-op when the row already moved on (e.g. the poller finalized it).
   */
  static async revertFailedPlanResize(input: {
    serverId: string;
    organizationId: string;
    targetPlanId: string;
    previousPlanId: string;
    previousStatus: string;
    previousHiddenPlanId: string | null;
    refund: number;
    cycleId: string | null;
    reason: string;
    actorUserId?: string;
  }): Promise<{ reverted: boolean }> {
    return transaction(async (client) => {
      const locked = await client.query(
        `SELECT * FROM platform_servers
         WHERE id = $1 AND organization_id = $2 AND status = 'migrating' AND plan_id = $3
         FOR UPDATE`,
        [input.serverId, input.organizationId, input.targetPlanId],
      );
      const server = locked.rows[0];
      if (!server) return { reverted: false };

      if (input.refund > 0) {
        await this.creditLockedWallet(
          client,
          input.organizationId,
          input.refund,
          `App Platform plan change refund: ${server.label}`,
          { server_id: server.id, plan_id: input.previousPlanId, kind: 'plan_upgrade_refund', reason: input.reason },
        );
      }
      if (input.cycleId) {
        await client.query(
          `UPDATE platform_billing_cycles SET status = 'cancelled', updated_at = now()
           WHERE id = $1 AND status = 'paid'`,
          [input.cycleId],
        );
      }
      await client.query(
        `UPDATE platform_servers
         SET plan_id = $2, status = $3, pending_plan_id = NULL, updated_at = now()
         WHERE id = $1`,
        [server.id, input.previousPlanId, input.previousStatus],
      );
      if (server.vps_instance_id && input.previousHiddenPlanId) {
        await client.query(
          `UPDATE vps_instances SET plan_id = $2, updated_at = now() WHERE id = $1 AND organization_id = $3`,
          [server.vps_instance_id, input.previousHiddenPlanId, input.organizationId],
        );
      }

      await logActivity({
        userId: input.actorUserId || server.created_by || '00000000-0000-0000-0000-000000000000',
        organizationId: input.organizationId,
        eventType: 'platform.server.resize',
        entityType: 'platform_server',
        entityId: server.id,
        message: `App Platform plan change for ${server.label} failed and was reverted`,
        status: 'error',
        metadata: { reason: input.reason, refunded: input.refund },
      });
      return { reverted: true };
    });
  }

  /**
   * Downgrades never charge: the target plan is recorded on pending_plan_id and
   * applied at the next renewal (renewServer flips plan_id and resizes).
   */
  static async schedulePlanDowngrade(input: {
    serverId: string;
    organizationId: string;
    targetPlanId: string;
    actorUserId?: string;
  }): Promise<{ server: any; plan: any }> {
    // Single transaction: the row lock, plan validation, and the
    // pending_plan_id UPDATE all run on the same client so a concurrent
    // downgrade/upgrade/cancel cannot interleave between the lock and the
    // write (same pattern as chargeProratedAddOn / applyPlanUpgradeNow).
    const result = await transaction(async (client) => {
      const locked = await client.query(
        `SELECT * FROM platform_servers
         WHERE id = $1 AND organization_id = $2
         FOR UPDATE`,
        [input.serverId, input.organizationId],
      );
      const server = locked.rows[0];
      if (!server) throw new Error('App Platform server not found');
      if (!['ready', 'degraded', 'stopped'].includes(server.status)) {
        throw new PlatformBillingPaymentError(`Server is ${server.status} and cannot change plan right now`);
      }
      if (String(server.pending_plan_id || '') === String(input.targetPlanId)) {
        throw new PlatformBillingPaymentError('That plan change is already scheduled');
      }

      const currentRes = await client.query(
        `SELECT id, name, price_monthly FROM platform_plans WHERE id = $1`,
        [String(server.plan_id)],
      );
      const targetRes = await client.query(
        `SELECT id, name, price_monthly FROM platform_plans WHERE id = $1 AND is_active = true`,
        [String(input.targetPlanId)],
      );
      const current = currentRes.rows[0];
      const target = targetRes.rows[0];
      if (!current) throw new Error('Current plan missing');
      if (!target) throw new Error('Target plan not found or inactive');
      if (String(target.id) === String(current.id)) {
        throw new PlatformBillingPaymentError('Server is already on that plan');
      }
      if (Number(target.price_monthly) >= Number(current.price_monthly)) {
        throw new PlatformBillingPaymentError('Only cheaper plans can be scheduled for renewal');
      }

      const updated = await client.query(
        `UPDATE platform_servers
         SET pending_plan_id = $2, updated_at = now()
         WHERE id = $1 AND organization_id = $3 AND status IN ('ready', 'degraded', 'stopped')
         RETURNING *`,
        [server.id, target.id, input.organizationId],
      );
      // The lock guarantees status/org cannot have changed since the checks
      // above, so zero rows here means the row itself vanished mid-transaction.
      if (!updated.rows.length) throw new Error('App Platform server not found');

      return { server: updated.rows[0], current, target };
    });

    await logActivity({
      userId: input.actorUserId || result.server.created_by || '00000000-0000-0000-0000-000000000000',
      organizationId: input.organizationId,
      eventType: 'platform.server.resize_scheduled',
      entityType: 'platform_server',
      entityId: result.server.id,
      message: `App Platform server ${result.server.label} downgrade scheduled: ${result.current.name} → ${result.target.name}`,
      status: 'info',
      metadata: {
        fromPlanId: result.current.id,
        toPlanId: result.target.id,
        appliesAt: result.server.period_end,
      },
    });
    return { server: result.server, plan: result.target };
  }

  /**
   * Refund a paid `adjustment` cycle (e.g. backup enable charged, then Linode
   * rejected the enable). Credits the wallet and cancels the cycle row.
   */
  static async refundAdjustmentCycle(input: {
    cycleId: string;
    organizationId: string;
    reason: string;
  }): Promise<{ refunded: boolean }> {
    return transaction(async (client) => {
      const found = await client.query(
        `SELECT * FROM platform_billing_cycles
         WHERE id = $1 AND organization_id = $2 AND cycle_type = 'adjustment' AND status = 'paid'
         FOR UPDATE`,
        [input.cycleId, input.organizationId],
      );
      const cycle = found.rows[0];
      if (!cycle) return { refunded: false };

      await this.creditLockedWallet(
        client,
        input.organizationId,
        toCurrency(cycle.amount),
        `App Platform adjustment refund: ${cycle.plan_name}`,
        {
          server_id: cycle.server_id,
          cycle_id: cycle.id,
          kind: 'adjustment_refund',
          reason: input.reason,
        },
      );
      await client.query(
        `UPDATE platform_billing_cycles SET status = 'cancelled', updated_at = now() WHERE id = $1`,
        [cycle.id],
      );
      return { refunded: true };
    });
  }

  static async runMonthlyBilling(trigger: string): Promise<void> {
    console.log(`🕐 App Platform monthly billing (${trigger})`);
    try {
      await this.processDueRenewals();
      await this.processPeriodEndCancellations();
    } catch (error) {
      console.error('App Platform monthly billing failed:', error);
    }
  }

  static async retryOverdueForOrganization(organizationId: string, userId?: string) {
    const due = await query(
      `SELECT * FROM platform_servers
       WHERE organization_id = $1
         AND status = 'suspended'
         AND cancel_at_period_end = false`,
      [organizationId],
    );
    for (const server of due.rows) {
      try {
        await this.renewServer(server, userId);
      } catch (err) {
        console.warn(`Platform retry failed for server ${server.id}:`, (err as Error).message);
      }
    }
    return { attempted: due.rows.length };
  }

  private static async processDueRenewals() {
    const due = await query(
      `SELECT * FROM platform_servers
       WHERE status NOT IN ('destroyed', 'provisioning')
         AND cancel_at_period_end = false
         AND period_end IS NOT NULL
         AND period_end <= now()`,
    );
    for (const server of due.rows) {
      try {
        await this.renewServer(server);
      } catch (err) {
        console.error(`Platform renewal failed for ${server.id}:`, err);
      }
    }
  }

  private static async renewServer(server: any, actorUserId?: string) {
    let shouldBoot = false;
    let shouldResize: { serverId: string; providerInstanceId: string; linodeType: string } | null = null;
    try {
      await transaction(async (client) => {
        await this.ensureWallet(server.organization_id, client);
        const locked = await client.query(
          `SELECT * FROM platform_servers WHERE id = $1 FOR UPDATE`,
          [server.id],
        );
        const row = locked.rows[0];
        if (!row || row.status === 'destroyed' || row.cancel_at_period_end) {
          return;
        }
        const periodEnd = row.period_end ? new Date(row.period_end) : null;
        const due = Boolean(periodEnd && periodEnd.getTime() <= Date.now());
        if (!due) {
          return;
        }

        // Downgrades scheduled mid-period apply here: the new period bills the
        // pending plan's price and the row flips to it; the Linode resize runs
        // after commit (shouldResize below).
        let effectivePlanId = row.plan_id;
        if (row.pending_plan_id && String(row.pending_plan_id) !== String(row.plan_id)) {
          const pendingPlan = await client.query(
            `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL} WHERE p.id = $1 AND p.is_active = true`,
            [row.pending_plan_id],
          );
          if (pendingPlan.rows[0]) effectivePlanId = pendingPlan.rows[0].id;
        }
        const planResult = await client.query(
          `${PLATFORM_PLAN_WITH_BACKUP_PRICING_SQL} WHERE p.id = $1`,
          [effectivePlanId],
        );
        const plan = planResult.rows[0];
        if (!plan) throw new Error('Plan missing');
        const planChanged = String(plan.id) !== String(row.plan_id);
        const backupMonthly = computePlatformBackupPriceMonthly(plan);
        const amount = toCurrency(
          Number(plan.price_monthly) + (row.backups_enabled === true ? backupMonthly : 0),
        );
        const periodStart = new Date(row.period_end || Date.now());
        const nextPeriodEnd = addMonths(periodStart, 1);

        const existingPaid = await client.query(
          `SELECT id FROM platform_billing_cycles
           WHERE server_id = $1 AND period_start = $2 AND status = 'paid'
           LIMIT 1`,
          [row.id, periodStart],
        );
        if (existingPaid.rows.length > 0) {
          return;
        }

        const debit = await this.debitLockedWallet(
          client,
          row.organization_id,
          amount,
          `App Platform renewal: ${plan.name}${row.backups_enabled === true ? ' + backups' : ''}`,
          {
            plan_id: plan.id,
            server_id: row.id,
            cycle_type: 'renewal',
            backups_enabled: row.backups_enabled === true,
            backup_price_monthly: row.backups_enabled === true ? backupMonthly : 0,
          },
        );
        await client.query(
          `INSERT INTO platform_billing_cycles (
             organization_id, server_id, plan_id, plan_name, cycle_type,
             period_start, period_end, amount, currency, status, payment_transaction_id
           ) VALUES ($1, $2, $3, $4, 'renewal', $5, $6, $7, 'USD', 'paid', $8)`,
          [
            row.organization_id,
            row.id,
            plan.id,
            plan.name,
            periodStart,
            nextPeriodEnd,
            amount,
            debit.transactionId,
          ],
        );
        // A renewal-applied plan change enters `migrating`; the platform resize
        // completion poller finalizes it once the live Linode type matches.
        const nextStatus = planChanged && row.provider_instance_id
          ? 'migrating'
          : (row.status === 'suspended' ? 'ready' : row.status);
        await client.query(
          `UPDATE platform_servers
           SET period_start = $1, period_end = $2, status = $3, agent_error = NULL,
               plan_id = $5, pending_plan_id = NULL, updated_at = now()
           WHERE id = $4`,
          [periodStart, nextPeriodEnd, nextStatus, row.id, plan.id],
        );
        shouldBoot = row.status === 'suspended' && Boolean(row.provider_instance_id);
        if (planChanged && row.provider_instance_id && plan.linode_type) {
          shouldResize = {
            serverId: String(row.id),
            providerInstanceId: String(row.provider_instance_id),
            linodeType: String(plan.linode_type),
          };
        }
        server.provider_instance_id = row.provider_instance_id;
      });

      if (shouldResize) {
        try {
          // Renewal-applied changes are downgrades: never auto-resize disks
          // (Linode cannot shrink them with auto-resize on).
          await linodeService.resizeLinodeInstance(
            Number(shouldResize.providerInstanceId),
            shouldResize.linodeType,
            { allow_auto_disk_resize: false },
          );
        } catch (err) {
          const reason = `Plan change resize failed: ${(err as Error).message}`;
          console.warn('App Platform renewal plan resize failed:', reason);
          await query(
            `UPDATE platform_servers SET status = 'ready', agent_error = $2, updated_at = now()
             WHERE id = $1 AND status = 'migrating'`,
            [shouldResize.serverId, reason],
          );
        }
      }

      if (shouldBoot && server.provider_instance_id) {
        try {
          await linodeService.bootLinodeInstance(Number(server.provider_instance_id));
        } catch (err) {
          console.warn('Failed to boot suspended App Platform Linode:', (err as Error).message);
        }
      }
    } catch (err) {
      const reason = err instanceof PlatformBillingPaymentError ? err.message : (err as Error).message;
      await query(
        `UPDATE platform_servers SET status = 'suspended', agent_error = $2, updated_at = now() WHERE id = $1`,
        [server.id, reason],
      );
      // Compute the failed-cycle period_start once in JS and reuse it in both
      // the dedup SELECT and the INSERT. The old code independently evaluated
      // COALESCE(..., now()) in two separate statements — when period_end was
      // NULL each call resolved to a different SQL now(), so the dedup check
      // could never match and every retry inserted a duplicate 'failed' row.
      const failedPeriodStart: Date = server.period_end ? new Date(server.period_end) : new Date();
      const alreadyFailed = await query(
        `SELECT id FROM platform_billing_cycles
         WHERE server_id = $1 AND cycle_type = 'renewal' AND status = 'failed'
           AND period_start = $2::timestamptz
         LIMIT 1`,
        [server.id, failedPeriodStart],
      );
      const firstFailure = alreadyFailed.rows.length === 0;
      if (firstFailure) {
        const planName = (await query(`SELECT name FROM platform_plans WHERE id = $1`, [server.plan_id])).rows[0]?.name
          || 'App Platform';
        await query(
          `INSERT INTO platform_billing_cycles (
             organization_id, server_id, plan_id, plan_name, cycle_type,
             period_start, period_end, amount, currency, status, failure_reason
           )
           SELECT organization_id, id, plan_id, $2, 'renewal', $4::timestamptz,
                  $4::timestamptz + interval '1 month', 0, 'USD', 'failed', $3
           FROM platform_servers WHERE id = $1`,
          [server.id, planName, reason, failedPeriodStart],
        );
      }
      if (server.provider_instance_id) {
        try {
          await linodeService.shutdownLinodeInstance(Number(server.provider_instance_id));
        } catch (shutdownErr) {
          console.warn('Failed to shutdown App Platform Linode after missed renewal:', (shutdownErr as Error).message);
        }
      }
      if (firstFailure) {
        const ownerId = actorUserId || server.created_by;
        if (ownerId) {
          try {
            const { email, displayName } = await resolveUserEmailAndName(ownerId);
            if (email) {
              await sendPlatformRenewalFailedEmail({
                to: email,
                displayName,
                serverLabel: server.label,
                reason,
              });
            }
          } catch (mailErr) {
            console.warn('platform_renewal_failed email failed:', mailErr);
          }
        }
        await logActivity({
          userId: ownerId || '00000000-0000-0000-0000-000000000000',
          organizationId: server.organization_id,
          eventType: 'platform.server.renewal_failed',
          entityType: 'platform_server',
          entityId: server.id,
          message: `App Platform renewal failed for ${server.label}`,
          status: 'error',
          metadata: { reason },
        });
      }
    }
  }

  static isMissingLinodeError(err: unknown): boolean {
    const status = (err as { status?: number; response?: { status?: number } })?.status
      ?? (err as { response?: { status?: number } })?.response?.status;
    const msg = err instanceof Error ? err.message : String(err || '');
    return status === 404 || /not found/i.test(msg);
  }

  /**
   * Destroy the Cloud Firewall then the Linode (404 = already gone), mark the
   * platform row destroyed, and hide any linked platform_included VPS row.
   * Rows stay as the audit log — never DELETE. No wallet credit.
   */
  static async destroyServerRecord(server: any, actorUserId?: string): Promise<void> {
    const firewallId = Number(server.firewall_id);
    if (Number.isFinite(firewallId) && firewallId > 0) {
      try {
        await linodeService.deleteFirewall(firewallId);
      } catch (err) {
        if (!this.isMissingLinodeError(err)) {
          console.warn(`App Platform firewall ${firewallId} delete failed:`, (err as Error).message);
        }
      }
    }

    if (server.vps_instance_id) {
      const attached = await query(
        `SELECT * FROM volumes
         WHERE vps_id = $1 AND status NOT IN ('deleted', 'deleting')`,
        [server.vps_instance_id],
      );
      const { detachVolume } = await import('./volumeHelpers.js');
      for (const volume of attached.rows) {
        try {
          await detachVolume(volume);
        } catch (err) {
          console.warn(
            `App Platform volume ${volume.id} detach-on-destroy failed:`,
            (err as Error).message,
          );
          await query(
            `UPDATE volumes SET vps_id = NULL, filesystem_path = NULL, updated_at = now()
             WHERE id = $1 AND status NOT IN ('deleted', 'deleting')`,
            [volume.id],
          );
        }
      }
    }

    if (server.provider_instance_id) {
      try {
        await linodeService.deleteLinodeInstance(Number(server.provider_instance_id));
      } catch (err) {
        if (this.isMissingLinodeError(err)) {
          console.warn(`App Platform Linode ${server.provider_instance_id} already gone`);
        } else {
          try {
            await linodeService.getLinodeInstance(Number(server.provider_instance_id));
            throw err;
          } catch (lookupErr) {
            if (!this.isMissingLinodeError(lookupErr)) throw err;
            console.warn(`App Platform Linode ${server.provider_instance_id} already gone after delete error`);
          }
        }
      }
    }

    await query(
      `UPDATE platform_servers
       SET status = 'destroyed', cancel_at_period_end = true, firewall_id = NULL, updated_at = now()
       WHERE id = $1 AND status <> 'destroyed'`,
      [server.id],
    );
    await query(
      `UPDATE platform_apps SET status = 'deleted', updated_at = now()
       WHERE server_id = $1 AND status <> 'deleted'`,
      [server.id],
    );
    await query(
      `DELETE FROM platform_app_domains
       WHERE app_id IN (SELECT id FROM platform_apps WHERE server_id = $1)`,
      [server.id],
    );
    await query(
      `UPDATE vps_instances SET status = 'deleted', deleted_at = now(), updated_at = now()
       WHERE status <> 'deleted'
         AND (
           id = $2
           OR provider_instance_id = $3
           OR configuration->>'platformServerId' = $1::text
         )`,
      [server.id, server.vps_instance_id || null, server.provider_instance_id || null],
    );

    // Unbind any create-time reserved IP. The reservation and its hourly
    // billing are retained — same as VPS delete.
    const { clearAssignmentsForPlatformServer } = await import('./reservedIpService.js');
    await clearAssignmentsForPlatformServer(String(server.id), actorUserId);

    const { cancelQueuedPlatformJobs } = await import('./platformJobs.js');
    await cancelQueuedPlatformJobs({
      serverId: server.id,
      reason: 'Cancelled: server destroyed',
    });

    const ownerId = actorUserId || server.created_by;
    await logActivity({
      userId: ownerId || '00000000-0000-0000-0000-000000000000',
      organizationId: server.organization_id,
      eventType: 'platform.server.destroyed',
      entityType: 'platform_server',
      entityId: server.id,
      message: `App Platform server ${server.label} destroyed (no refund)`,
      status: 'info',
      metadata: { refunded: false, providerInstanceId: server.provider_instance_id || null },
    });
  }

  static async destroyNow(serverId: string, organizationId?: string) {
    const found = organizationId
      ? await query(
          `SELECT * FROM platform_servers
           WHERE id = $1 AND organization_id = $2 AND status NOT IN ('destroyed')`,
          [serverId, organizationId],
        )
      : await query(
          `SELECT * FROM platform_servers WHERE id = $1 AND status NOT IN ('destroyed')`,
          [serverId],
        );
    if (!found.rows.length) return { alreadyDestroyed: true };
    await this.destroyServerRecord(found.rows[0]);
    return { destroyed: true, id: serverId };
  }

  private static async processPeriodEndCancellations() {
    const due = await query(
      `SELECT * FROM platform_servers
       WHERE cancel_at_period_end = true
         AND status NOT IN ('destroyed')
         AND period_end IS NOT NULL
         AND period_end <= now()`,
    );
    for (const server of due.rows) {
      try {
        await this.destroyServerRecord(server);
      } catch (err) {
        console.error(`Failed to destroy cancelled App Platform server ${server.id}:`, err);
      }
    }
  }
}
