/**
 * Reserved IP Billing Service — hourly billing for reserved public IPv4s.
 *
 * Mirrors VolumeBillingService: charge from reservation until release,
 * whether or not the IP is assigned to a VPS. Pricing is read live from
 * reserved_ip_pricing at bill time.
 */

import {
  customerHourlyRate,
  getReservedIpPricing,
  getReservedIpPricingSafe,
} from "./reservedIpPricingService.js";
import { query, transaction } from "../lib/database.js";

const roundCurrencyAmount = (amount: number): number =>
  Number.isFinite(amount) ? Number(amount.toFixed(6)) : 0;

export interface ReservedIpBillingResult {
  success: boolean;
  billedCount: number;
  totalAmount: number;
  totalHours: number;
  failedIds: string[];
  errors: string[];
}

export interface ActiveReservedIpRow {
  id: string;
  organization_id: string;
  address: string;
  region: string;
  status: string;
  last_billed_at: Date | null;
  created_at: Date;
}

const MS_PER_HOUR = 60 * 60 * 1000;

export class ReservedIpBillingService {
  static async runHourlyBilling(): Promise<ReservedIpBillingResult> {
    console.log("Starting hourly reserved IP billing...");

    const result: ReservedIpBillingResult = {
      success: true,
      billedCount: 0,
      totalAmount: 0,
      totalHours: 0,
      failedIds: [],
      errors: [],
    };

    try {
      const cfg = await getReservedIpPricing();
      if (!cfg.is_active) {
        console.log("Reserved IP pricing disabled; skipping billing.");
        return result;
      }
      const hourlyRate = customerHourlyRate(cfg);

      const rows = await this.getActiveReservedIps();
      console.log(`Found ${rows.length} reserved IPs to process`);

      const BATCH_SIZE = 50;
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const batch = rows.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (row) => {
            try {
              const outcome = await this.billReservedIp(row, hourlyRate);
              if (!outcome.success) {
                result.failedIds.push(row.id);
                result.errors.push(
                  `Failed to bill reserved IP ${row.address} (${row.id})`,
                );
                return;
              }
              if (outcome.hoursCharged === 0) {
                return;
              }
              result.billedCount++;
              result.totalAmount += outcome.amountCharged;
              result.totalHours += outcome.hoursCharged;
            } catch (error) {
              result.failedIds.push(row.id);
              result.errors.push(
                `Error billing reserved IP ${row.address}: ${
                  error instanceof Error ? error.message : "Unknown error"
                }`,
              );
            }
          }),
        );
      }

      if (result.failedIds.length > 0) {
        result.success = false;
      }
      return result;
    } catch (error) {
      console.error("Critical error in reserved IP billing:", error);
      result.success = false;
      result.errors.push(
        `Critical reserved IP billing error: ${
          error instanceof Error ? error.message : "Unknown error"
        }`,
      );
      return result;
    }
  }

  static async chargeCreation(
    organizationId: string,
    reservedIpId: string,
    address: string,
    hourlyRate: number,
  ): Promise<boolean> {
    try {
      const result = await transaction(async (client) => {
        const walletResult = await client.query(
          "SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
          [organizationId],
        );
        if (walletResult.rows.length === 0) {
          return false;
        }
        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < hourlyRate) {
          return false;
        }

        const newBalance = roundCurrencyAmount(currentBalance - hourlyRate);
        await client.query(
          "UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2",
          [newBalance, walletResult.rows[0].id],
        );

        const description = `Reserved IP Creation - ${address} (Initial Hour)`;
        const txnInsert = await client.query(
          `INSERT INTO payment_transactions
             (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
           RETURNING id`,
          [
            organizationId,
            -hourlyRate,
            description,
            JSON.stringify({
              balance_before: currentBalance,
              balance_after: newBalance,
            }),
          ],
        );
        const paymentTransactionId = txnInsert.rows[0]?.id;
        if (!paymentTransactionId) {
          throw new Error(
            `Failed to insert payment_transaction for reserved IP ${reservedIpId}`,
          );
        }

        const billingPeriodStart = new Date();
        const billingPeriodEnd = new Date(
          billingPeriodStart.getTime() + MS_PER_HOUR,
        );
        await client.query(
          `INSERT INTO reserved_ip_billing (
             reserved_ip_id, organization_id, hourly_rate, hours_billed, total_amount,
             billing_period_start, billing_period_end, status, payment_transaction_id, metadata
           ) VALUES ($1, $2, $3, 1, $4, $5, $6, 'billed', $7, $8)`,
          [
            reservedIpId,
            organizationId,
            hourlyRate,
            hourlyRate,
            billingPeriodStart,
            billingPeriodEnd,
            paymentTransactionId,
            JSON.stringify({ type: "creation", address }),
          ],
        );

        await client.query(
          "UPDATE reserved_ips SET last_billed_at = $1 WHERE id = $2",
          [billingPeriodEnd, reservedIpId],
        );
        return true;
      });
      return Boolean(result);
    } catch (error) {
      console.error("Error billing reserved IP creation:", { address, error });
      return false;
    }
  }

  private static async getActiveReservedIps(): Promise<ActiveReservedIpRow[]> {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - MS_PER_HOUR);
    const result = await query(
      `SELECT id, organization_id, address, region, status, last_billed_at, created_at
       FROM reserved_ips
       WHERE status = 'active'
         AND (last_billed_at IS NULL OR last_billed_at <= $1)
       ORDER BY created_at ASC`,
      [oneHourAgo],
    );
    return result.rows.map((row) => ({
      id: row.id,
      organization_id: row.organization_id,
      address: row.address,
      region: row.region,
      status: row.status,
      last_billed_at: row.last_billed_at ? new Date(row.last_billed_at) : null,
      created_at: new Date(row.created_at),
    }));
  }

  private static async billReservedIp(
    row: ActiveReservedIpRow,
    hourlyRate: number,
  ): Promise<{ success: boolean; amountCharged: number; hoursCharged: number }> {
    return await transaction(async (client) => {
      const locked = await client.query(
        `SELECT id, organization_id, address, region, status, last_billed_at, created_at
         FROM reserved_ips WHERE id = $1 FOR UPDATE`,
        [row.id],
      );
      if (locked.rows.length === 0) {
        return { success: true, amountCharged: 0, hoursCharged: 0 };
      }
      const live = locked.rows[0];
      if (String(live.status || "").toLowerCase() !== "active") {
        return { success: true, amountCharged: 0, hoursCharged: 0 };
      }

      const now = new Date();
      const billingPeriodStart = live.last_billed_at
        ? new Date(live.last_billed_at)
        : new Date(live.created_at);
      const elapsedMs = Math.max(0, now.getTime() - billingPeriodStart.getTime());
      const hoursToCharge = Math.floor(elapsedMs / MS_PER_HOUR);
      if (hoursToCharge < 1) {
        return { success: true, amountCharged: 0, hoursCharged: 0 };
      }

      const billingPeriodEnd = new Date(
        billingPeriodStart.getTime() + hoursToCharge * MS_PER_HOUR,
      );
      const totalAmount = Number((hourlyRate * hoursToCharge).toFixed(6));

      const liveRow: ActiveReservedIpRow = {
        id: live.id,
        organization_id: live.organization_id,
        address: live.address,
        region: live.region,
        status: live.status,
        last_billed_at: billingPeriodStart,
        created_at: new Date(live.created_at),
      };

      if (totalAmount <= 0) {
        await client.query(
          "UPDATE reserved_ips SET last_billed_at = $1 WHERE id = $2",
          [billingPeriodEnd, liveRow.id],
        );
        return { success: true, amountCharged: 0, hoursCharged: hoursToCharge };
      }

      const walletResult = await client.query(
        "SELECT balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
        [liveRow.organization_id],
      );

      if (walletResult.rows.length === 0) {
        await this.recordBilling(
          client,
          liveRow,
          billingPeriodStart,
          billingPeriodEnd,
          hourlyRate,
          hoursToCharge,
          totalAmount,
          "failed",
          { reason: "no_wallet" },
        );
        return { success: false, amountCharged: 0, hoursCharged: hoursToCharge };
      }

      const currentBalance = parseFloat(walletResult.rows[0].balance);
      if (currentBalance < totalAmount) {
        await this.recordBilling(
          client,
          liveRow,
          billingPeriodStart,
          billingPeriodEnd,
          hourlyRate,
          hoursToCharge,
          totalAmount,
          "failed",
          { reason: "insufficient_balance", wallet_balance: currentBalance },
        );
        await client.query(
          "UPDATE reserved_ips SET last_billed_at = $1, status = 'suspended', updated_at = NOW() WHERE id = $2",
          [billingPeriodEnd, liveRow.id],
        );
        return { success: false, amountCharged: 0, hoursCharged: hoursToCharge };
      }

      const newBalance = roundCurrencyAmount(currentBalance - totalAmount);
      await client.query(
        "UPDATE wallets SET balance = $1, updated_at = NOW() WHERE organization_id = $2",
        [newBalance, liveRow.organization_id],
      );

      const description = `Reserved IP Hourly Billing - ${liveRow.address} (${hoursToCharge}h)`;
      const txnInsert = await client.query(
        `INSERT INTO payment_transactions
           (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
         VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
         RETURNING id`,
        [
          liveRow.organization_id,
          -totalAmount,
          description,
          JSON.stringify({
            balance_before: currentBalance,
            balance_after: newBalance,
          }),
        ],
      );
      const paymentTransactionId = txnInsert.rows[0]?.id;
      if (!paymentTransactionId) {
        throw new Error(
          `Failed to insert payment_transaction for reserved IP ${liveRow.id}`,
        );
      }

      await this.recordBilling(
        client,
        liveRow,
        billingPeriodStart,
        billingPeriodEnd,
        hourlyRate,
        hoursToCharge,
        totalAmount,
        "billed",
        { address: liveRow.address, region: liveRow.region },
        paymentTransactionId,
      );

      await client.query(
        "UPDATE reserved_ips SET last_billed_at = $1 WHERE id = $2",
        [billingPeriodEnd, liveRow.id],
      );

      return {
        success: true,
        amountCharged: totalAmount,
        hoursCharged: hoursToCharge,
      };
    });
  }

  /**
   * Settle remaining fractional hours on release. Never blocks release —
   * underfunded still advances cursor and writes a failed ledger row.
   */
  static async finalizeReservedIp(reservedIpId: string): Promise<void> {
    try {
      const cfg = await getReservedIpPricing();
      const hourlyRate = customerHourlyRate(cfg);

      await transaction(async (client) => {
        const locked = await client.query(
          `SELECT id, organization_id, address, region, status, last_billed_at, created_at
           FROM reserved_ips WHERE id = $1 FOR UPDATE`,
          [reservedIpId],
        );
        if (locked.rows.length === 0) return;
        const live = locked.rows[0];
        const status = String(live.status || "").toLowerCase();
        if (status === "released") return;

        const now = new Date();
        const billingPeriodStart = live.last_billed_at
          ? new Date(live.last_billed_at)
          : new Date(live.created_at);
        const elapsedMs = Math.max(
          0,
          now.getTime() - billingPeriodStart.getTime(),
        );
        const hoursElapsed = elapsedMs / MS_PER_HOUR;
        if (hoursElapsed <= 0.0001) {
          await client.query(
            "UPDATE reserved_ips SET last_billed_at = $1 WHERE id = $2",
            [now, reservedIpId],
          );
          return;
        }

        const totalAmount = Number((hourlyRate * hoursElapsed).toFixed(6));
        const row: ActiveReservedIpRow = {
          id: live.id,
          organization_id: live.organization_id,
          address: live.address,
          region: live.region,
          status: live.status,
          last_billed_at: billingPeriodStart,
          created_at: new Date(live.created_at),
        };

        if (totalAmount <= 0) {
          await client.query(
            "UPDATE reserved_ips SET last_billed_at = $1 WHERE id = $2",
            [now, reservedIpId],
          );
          return;
        }

        const walletResult = await client.query(
          "SELECT balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
          [row.organization_id],
        );
        const currentBalance =
          walletResult.rows.length > 0
            ? parseFloat(walletResult.rows[0].balance)
            : 0;

        if (walletResult.rows.length === 0 || currentBalance < totalAmount) {
          await this.recordBilling(
            client,
            row,
            billingPeriodStart,
            now,
            hourlyRate,
            Number(hoursElapsed.toFixed(4)),
            totalAmount,
            "failed",
            {
              reason:
                walletResult.rows.length === 0
                  ? "no_wallet"
                  : "insufficient_balance",
              type: "finalize",
            },
          );
          await client.query(
            "UPDATE reserved_ips SET last_billed_at = $1 WHERE id = $2",
            [now, reservedIpId],
          );
          return;
        }

        const newBalance = roundCurrencyAmount(currentBalance - totalAmount);
        await client.query(
          "UPDATE wallets SET balance = $1, updated_at = NOW() WHERE organization_id = $2",
          [newBalance, row.organization_id],
        );
        const description = `Reserved IP Release Settle - ${row.address}`;
        const txnInsert = await client.query(
          `INSERT INTO payment_transactions
             (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
           RETURNING id`,
          [
            row.organization_id,
            -totalAmount,
            description,
            JSON.stringify({
              balance_before: currentBalance,
              balance_after: newBalance,
            }),
          ],
        );
        await this.recordBilling(
          client,
          row,
          billingPeriodStart,
          now,
          hourlyRate,
          Number(hoursElapsed.toFixed(4)),
          totalAmount,
          "billed",
          { type: "finalize", address: row.address },
          txnInsert.rows[0]?.id,
        );
        await client.query(
          "UPDATE reserved_ips SET last_billed_at = $1 WHERE id = $2",
          [now, reservedIpId],
        );
      });
    } catch (error) {
      console.error("Error finalizing reserved IP billing:", {
        reservedIpId,
        error,
      });
    }
  }

  static async resumeSuspendedForOrg(organizationId: string): Promise<void> {
    try {
      const walletRow = await query(
        "SELECT balance FROM wallets WHERE organization_id = $1",
        [organizationId],
      );
      if (walletRow.rows.length === 0) return;
      let remaining = parseFloat(walletRow.rows[0].balance);

      const pricing = await getReservedIpPricingSafe();
      if (!pricing?.is_active) return;
      const hourlyRate = customerHourlyRate(pricing);
      const resumeFloor = Math.max(hourlyRate, 0.01);

      const suspended = await query(
        `SELECT id, address
         FROM reserved_ips
         WHERE organization_id = $1 AND status = 'suspended'`,
        [organizationId],
      );

      for (const row of suspended.rows) {
        if (remaining < resumeFloor) {
          continue;
        }

        await query(
          `UPDATE reserved_ips
           SET status = 'active', updated_at = NOW()
           WHERE id = $1 AND status = 'suspended'`,
          [row.id],
        );
        remaining = Number((remaining - resumeFloor).toFixed(6));
        console.log(
          `✅ Resumed suspended reserved IP ${row.address} (${row.id}) after wallet top-up`,
        );
      }
    } catch (error) {
      console.error("Error resuming suspended reserved IPs for org:", error);
    }
  }

  private static async recordBilling(
    client: {
      query: (
        text: string,
        params?: unknown[],
      ) => Promise<{ rows: Array<Record<string, unknown>> }>;
    },
    row: ActiveReservedIpRow,
    billingPeriodStart: Date,
    billingPeriodEnd: Date,
    hourlyRate: number,
    hoursBilled: number,
    totalAmount: number,
    status: "billed" | "failed",
    metadata: Record<string, unknown>,
    paymentTransactionId?: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO reserved_ip_billing (
         reserved_ip_id, organization_id, hourly_rate, hours_billed, total_amount,
         billing_period_start, billing_period_end, status, payment_transaction_id, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        row.id,
        row.organization_id,
        hourlyRate,
        hoursBilled,
        totalAmount,
        billingPeriodStart,
        billingPeriodEnd,
        status,
        paymentTransactionId || null,
        JSON.stringify(metadata),
      ],
    );
  }
}
