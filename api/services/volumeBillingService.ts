/**
 * Volume Billing Service — hourly billing for Block Storage volumes.
 *
 * Charges a volume from creation until deletion, exactly how Linode bills the
 * platform, regardless of VM power/attach state. Mirrors BillingService.runHourlyBilling
 * for VPS instances:
 *   - getActiveVolumes(): SELECT volumes WHERE status='active' and (cursor stale or NULL)
 *   - billVolume(): inside transaction(); deduct wallet, insert volume_billing, advance cursor
 *   - finalizeVolume(): one-shot partial-period settle on delete so the tail isn't lost
 *
 * Pricing is read from the singleton `volume_pricing` row at bill time, so admin
 * price edits immediately affect subsequent billing cycles (no stale snapshots).
 */

import { getVolumePricing, perGbHourlyRate } from "./volumePricingService.js";
import { query, transaction } from "../lib/database.js";

/**
 * Round to 6 decimals — mirrors `roundCurrencyAmount` in walletService.ts.
 * Used for the inline wallet debit so balance arithmetic matches the
 * rest of the platform's NUMERIC(10,4) / NUMERIC(10,6) precision.
 */
const roundCurrencyAmount = (amount: number): number =>
  Number.isFinite(amount) ? Number(amount.toFixed(6)) : 0;

export interface VolumeBillingResult {
  success: boolean;
  billedVolumes: number;
  totalAmount: number;
  totalHours: number;
  failedVolumes: string[];
  errors: string[];
}

export interface ActiveVolumeRow {
  id: string;
  organization_id: string;
  label: string;
  status: string;
  size_gb: number;
  last_billed_at: Date | null;
  created_at: Date;
}

const MS_PER_HOUR = 60 * 60 * 1000;

export class VolumeBillingService {
  /**
   * Run hourly billing for every active volume with a stale billing cursor.
   * Idempotent and safe to run multiple times per hour — only fully-elapsed
   * hours are ever charged, and the cursor is advanced atomically per volume.
   */
  static async runHourlyBilling(): Promise<VolumeBillingResult> {
    console.log("🔄 Starting hourly volume billing process...");

    const result: VolumeBillingResult = {
      success: true,
      billedVolumes: 0,
      totalAmount: 0,
      totalHours: 0,
      failedVolumes: [],
      errors: [],
    };

    try {
      const cfg = await getVolumePricing();
      if (!cfg.is_active) {
        console.log("⏭️ Volume pricing disabled; skipping volume billing.");
        return result;
      }
      const hourlyPerGb = perGbHourlyRate(cfg);

      const volumes = await this.getActiveVolumes();
      console.log(`📊 Found ${volumes.length} volumes to process`);

      const BATCH_SIZE = 50;
      for (let i = 0; i < volumes.length; i += BATCH_SIZE) {
        const batch = volumes.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (vol) => {
            try {
              const outcome = await this.billVolume(vol, hourlyPerGb);
              if (!outcome.success) {
                result.failedVolumes.push(vol.id);
                result.errors.push(
                  `Failed to bill volume ${vol.label} (${vol.id})`,
                );
                console.error(
                  `❌ Failed to bill volume ${vol.label} (${vol.id})`,
                );
                return;
              }
              if (outcome.hoursCharged === 0) {
                console.log(
                  `⏭️ No billable hours yet for volume ${vol.label} (${vol.id}); skipping.`,
                );
                return;
              }
              result.billedVolumes++;
              result.totalAmount += outcome.amountCharged;
              result.totalHours += outcome.hoursCharged;
              console.log(
                `✅ Billed volume ${vol.label} (${vol.id}) - ${outcome.hoursCharged}h (charged $${outcome.amountCharged.toFixed(6)})`,
              );
            } catch (error) {
              result.failedVolumes.push(vol.id);
              result.errors.push(
                `Error billing volume ${vol.label}: ${error instanceof Error ? error.message : "Unknown error"}`,
              );
              console.error("❌ Error billing volume:", {
                volumeId: vol.id,
                label: vol.label,
                error,
              });
            }
          }),
        );
      }

      if (result.failedVolumes.length > 0) {
        result.success = false;
      }

      console.log(
        `🏁 Volume billing completed: ${result.billedVolumes} billed, ${result.failedVolumes.length} failed, ${result.totalHours}h charged, $${result.totalAmount.toFixed(6)} total`,
      );
      return result;
    } catch (error) {
      console.error("💥 Critical error in hourly volume billing process:", error);
      result.success = false;
      result.errors.push(
        `Critical volume billing error: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      return result;
    }
  }

  /**
   * Charge the customer's wallet for the first hour of a newly created volume.
   * Mirrors `BillingService.billVPSCreation` for VPS instances — charges the
   * full hourly rate at creation time, inserts a ledger row, and advances the
   * billing cursor so the hourly cron picks up from NOW() onward.
   */
  static async chargeVolumeCreation(
    organizationId: string,
    volumeId: string,
    label: string,
    sizeGb: number,
    hourlyRate: number,
  ): Promise<boolean> {
    try {
      console.log(
        `💳 Processing initial billing for volume ${label} - $${hourlyRate.toFixed(6)}/hour`,
      );

      const result = await transaction(async (client) => {
        // Lock the wallet row so concurrent volume/VP S billing serialises.
        const walletResult = await client.query(
          "SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
          [organizationId],
        );

        if (walletResult.rows.length === 0) {
          console.error(`No wallet found for organization ${organizationId}`);
          return false;
        }

        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < hourlyRate) {
          console.warn(
            `Insufficient balance for volume ${label}: required $${hourlyRate.toFixed(6)}, available $${currentBalance.toFixed(6)}`,
          );
          return false;
        }

        // Debit the wallet.
        const newBalance = roundCurrencyAmount(currentBalance - hourlyRate);
        await client.query(
          "UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2",
          [newBalance, walletResult.rows[0].id],
        );

        // Record the payment transaction.
        const description = `Volume Creation - ${label} (Initial Hour)`;
        const txnInsert = await client.query(
          `INSERT INTO payment_transactions
             (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            organizationId,
            -hourlyRate,
            "USD",
            "wallet_debit",
            "internal",
            "completed",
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
            `Failed to insert payment_transaction for volume ${volumeId} (no RETURNING id)`,
          );
        }

        // Write the volume_billing ledger row.
        const billingPeriodStart = new Date();
        const billingPeriodEnd = new Date(
          billingPeriodStart.getTime() + MS_PER_HOUR,
        );
        const perGbHour = sizeGb > 0 ? hourlyRate / sizeGb : 0;
        await client.query(
          `INSERT INTO volume_billing (
             volume_id, organization_id, size_gb, price_per_gb_hour,
             hours_billed, total_amount, billing_period_start, billing_period_end,
             status, payment_transaction_id, metadata
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            volumeId,
            organizationId,
            sizeGb,
            Number(perGbHour.toFixed(8)),
            1,
            hourlyRate,
            billingPeriodStart,
            billingPeriodEnd,
            "billed",
            paymentTransactionId,
            JSON.stringify({ type: "creation", label }),
          ],
        );

        // Cursor must be the end of the prepaid hour, otherwise hourly billing
        // re-charges [start, start+1h] on the next tick (double first hour).
        await client.query(
          "UPDATE volumes SET last_billed_at = $1 WHERE id = $2",
          [billingPeriodEnd, volumeId],
        );

        return true;
      });

      if (result) {
        console.log(
          `✅ Successfully charged initial hour for volume ${label}`,
        );
      }
      return result;
    } catch (error) {
      console.error("Error billing volume creation:", { label, error });
      return false;
    }
  }

  private static async getActiveVolumes(): Promise<ActiveVolumeRow[]> {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - MS_PER_HOUR);

    const result = await query(
      `SELECT id, organization_id, label, status, size_gb, last_billed_at, created_at
       FROM volumes
       WHERE status = 'active'
         AND (last_billed_at IS NULL OR last_billed_at <= $1)
       ORDER BY created_at ASC`,
      [oneHourAgo],
    );

    return result.rows.map((row) => ({
      id: row.id,
      organization_id: row.organization_id,
      label: row.label,
      status: row.status,
      size_gb: Number(row.size_gb),
      last_billed_at: row.last_billed_at ? new Date(row.last_billed_at) : null,
      created_at: new Date(row.created_at),
    }));
  }

  /**
   * Bill a single volume for all fully-elapsed hours since its last charge.
   * Wallet deduction + ledger insert + cursor advance all run in one
   * transaction; on insufficient funds a 'failed' ledger row is written instead.
   */
  private static async billVolume(
    volume: ActiveVolumeRow,
    hourlyPerGb: number,
  ): Promise<{ success: boolean; amountCharged: number; hoursCharged: number }> {
    return await transaction(async (client) => {
      // Round 4: lock volume row so concurrent grow/delete cannot race a stale
      // size_gb / last_billed_at / status snapshot.
      const locked = await client.query(
        `SELECT id, organization_id, label, status, size_gb, last_billed_at, created_at
         FROM volumes
         WHERE id = $1
         FOR UPDATE`,
        [volume.id],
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
      const rawHoursElapsed = elapsedMs / MS_PER_HOUR;
      const hoursToCharge = Math.floor(rawHoursElapsed);

      if (hoursToCharge < 1) {
        return { success: true, amountCharged: 0, hoursCharged: 0 };
      }

      const billingPeriodEnd = new Date(
        billingPeriodStart.getTime() + hoursToCharge * MS_PER_HOUR,
      );

      const sizeGb = Number(live.size_gb);
      const hourlyRate = Number((hourlyPerGb * sizeGb).toFixed(8));
      const totalAmount = Number((hourlyRate * hoursToCharge).toFixed(6));

      // Use locked row identity for the rest of this txn.
      volume = {
        id: live.id,
        organization_id: live.organization_id,
        label: live.label,
        status: live.status,
        size_gb: sizeGb,
        last_billed_at: billingPeriodStart,
        created_at: new Date(live.created_at),
      };

      if (totalAmount <= 0) {
        // Nothing to charge but advance the cursor to avoid reprocessing.
        await client.query(
          "UPDATE volumes SET last_billed_at = $1 WHERE id = $2",
          [billingPeriodEnd, volume.id],
        );
        return { success: true, amountCharged: 0, hoursCharged: hoursToCharge };
      }

      // Wallet debit + ledger insert + cursor advance ALL run inside this
      // single transaction on the same `client`. Previously this called
      // deductFundsFromWallet (walletService), which opens its own nested
      // transaction() on a DIFFERENT pool client — that meant the wallet
      // debit could commit on Client B while the outer transaction on
      // Client A rolled back, leaving the customer charged for hours the
      // ledger never recorded (and the cursor never advanced → re-billed
      // next cycle = double charge). Inlining all four steps on `client`
      // makes the debit + ledger + cursor atomic.
      //
      // `FOR UPDATE` row-locks the wallet so concurrent volume billing for
      // the same org (e.g. the per-VPS-batch fan-out in runHourlyBilling)
      // serialises rather than double-spending.
      const walletResult = await client.query(
        "SELECT balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
        [volume.organization_id],
      );

      if (walletResult.rows.length === 0) {
        console.error(
          `No wallet found for organization ${volume.organization_id}`,
        );
        await this.recordBilling(
          client,
          volume,
          billingPeriodStart,
          billingPeriodEnd,
          hourlyRate,
          hoursToCharge,
          totalAmount,
          "failed",
          { reason: "no_wallet" },
        );
        // Do NOT advance the cursor — the same hours will be retried next
        // cycle once the wallet exists, so no revenue is silently lost.
        return { success: false, amountCharged: 0, hoursCharged: hoursToCharge };
      }

      const currentBalance = parseFloat(walletResult.rows[0].balance);
      if (currentBalance < totalAmount) {
        console.warn(
          `Insufficient balance for volume ${volume.label}: required $${totalAmount.toFixed(6)}, available $${currentBalance.toFixed(6)}`,
        );
        await this.recordBilling(
          client,
          volume,
          billingPeriodStart,
          billingPeriodEnd,
          hourlyRate,
          hoursToCharge,
          totalAmount,
          "failed",
          {
            reason: "insufficient_balance",
            wallet_balance: currentBalance,
          },
        );
        // Align with VPS wallet_depleted: advance the cursor so failed hours
        // do not pile up / re-expand every tick, and suspend so hourly
        // selection (status='active') stops until the customer funds and
        // reactivates the volume.
        await client.query(
          "UPDATE volumes SET last_billed_at = $1, status = 'suspended', updated_at = NOW() WHERE id = $2",
          [billingPeriodEnd, volume.id],
        );
        return {
          success: false,
          amountCharged: 0,
          hoursCharged: hoursToCharge,
        };
      }

      // 1) Debit the wallet on the SAME client (atomic with the ledger).
      const newBalance = roundCurrencyAmount(currentBalance - totalAmount);
      await client.query(
        "UPDATE wallets SET balance = $1, updated_at = NOW() WHERE organization_id = $2",
        [newBalance, volume.organization_id],
      );

      // 2) Record the payment_transaction and grab its id via RETURNING.
      //    The previous code did a fragile `description LIKE` lookup to link
      //    the volume_billing row back to its payment_transaction — that
      //    could match the wrong org's row if two orgs both had a volume
      //    with the same label billed in the same minute. RETURNING id
      //    eliminates the ambiguity.
      const description = `Volume Hourly Billing - ${volume.label} (${hoursToCharge}h)`;
      const txnInsert = await client.query(
        `INSERT INTO payment_transactions
           (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          volume.organization_id,
          -totalAmount,
          "USD",
          "wallet_debit",
          "internal",
          "completed",
          description,
          JSON.stringify({
            balance_before: currentBalance,
            balance_after: newBalance,
          }),
        ],
      );
      const paymentTransactionId = txnInsert.rows[0]?.id;
      if (!paymentTransactionId) {
        // RETURNING should always yield a row — if it doesn't, the txn is in
        // an unknown state. Throw so the surrounding transaction() rolls back
        // the wallet debit; we'll retry the cycle and the customer is never
        // left with a charge and no linked ledger row.
        throw new Error(
          `Failed to insert payment_transaction for volume ${volume.id} (no RETURNING id)`,
        );
      }

      // 3) Write the volume_billing ledger row, linked to the txn above.
      await this.recordBilling(
        client,
        volume,
        billingPeriodStart,
        billingPeriodEnd,
        hourlyRate,
        hoursToCharge,
        totalAmount,
        "billed",
        {
          base_per_gb_hour: hourlyPerGb,
          size_gb: volume.size_gb,
          volume_label: volume.label,
        },
        paymentTransactionId,
      );

      // 4) Advance the billing cursor. Now that the debit, the ledger row,
      //    and the cursor are all on the same transaction, a rollback of
      //    any one undoes all three — no more stuck-without-cursor state.
      await client.query(
        "UPDATE volumes SET last_billed_at = $1 WHERE id = $2",
        [billingPeriodEnd, volume.id],
      );

      return {
        success: true,
        amountCharged: totalAmount,
        hoursCharged: hoursToCharge,
      };
    });
  }

  /**
   * Settle the open partial period at the current size before a mid-period
   * rate change (grow). Advances last_billed_at so the next hour bills the
   * new size only. Underfunded settle is logged as failed but still advances
   * the cursor so grow can proceed (same posture as deletion settle).
   */
  static async settleBeforeRateChange(volumeId: string): Promise<void> {
    await this.finalizeVolume(volumeId);
  }

  /**
   * Settle the final partial billing period for a volume being deleted.
   * Prorates remaining time since last_billed_at at 6dp (same formula as
   * VPS plan-change / deletion settle) — not floor-hours — so sub-hour
   * tails are not written off. Delete always proceeds even if underfunded.
   */
  static async finalizeVolume(volumeId: string): Promise<void> {
    try {
      const volRes = await query(
        `SELECT id, organization_id, label, size_gb, last_billed_at, created_at, status
         FROM volumes WHERE id = $1`,
        [volumeId],
      );
      const row = volRes.rows[0];
      if (!row) return;

      if (row.status === "deleted") return; // already finalized

      const cfg = await getVolumePricing();
      const hourlyPerGb = perGbHourlyRate(cfg);
      const volume: ActiveVolumeRow = {
        id: row.id,
        organization_id: row.organization_id,
        label: row.label,
        status: row.status,
        size_gb: Number(row.size_gb),
        last_billed_at: row.last_billed_at
          ? new Date(row.last_billed_at)
          : null,
        created_at: new Date(row.created_at),
      };

      await transaction(async (client) => {
        const lockedVolumeResult = await client.query(
          `SELECT organization_id, size_gb, last_billed_at, created_at, status
           FROM volumes
           WHERE id = $1
           FOR UPDATE`,
          [volume.id],
        );
        if (lockedVolumeResult.rows.length === 0 || lockedVolumeResult.rows[0].status === "deleted") {
          return;
        }
        const lockedVolume = lockedVolumeResult.rows[0];
        const billingPeriodStart = lockedVolume.last_billed_at
          ? new Date(lockedVolume.last_billed_at)
          : new Date(lockedVolume.created_at);
        const billingPeriodEnd = new Date();
        const hoursElapsed = Math.max(
          (billingPeriodEnd.getTime() - billingPeriodStart.getTime()) /
            MS_PER_HOUR,
          0,
        );
        const hourlyRate = Number((hourlyPerGb * Number(lockedVolume.size_gb)).toFixed(8));
        const totalAmount = Number((hourlyRate * hoursElapsed).toFixed(6));

        if (totalAmount <= 0) {
          await client.query(
            "UPDATE volumes SET last_billed_at = $1 WHERE id = $2",
            [billingPeriodEnd, volume.id],
          );
          return;
        }

        const walletResult = await client.query(
          "SELECT balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
          [volume.organization_id],
        );

        if (walletResult.rows.length === 0) {
          await this.recordBilling(
            client,
            volume,
            billingPeriodStart,
            billingPeriodEnd,
            hourlyRate,
            hoursElapsed,
            totalAmount,
            "failed",
            { reason: "no_wallet", type: "deletion_settle" },
          );
          await client.query(
            "UPDATE volumes SET last_billed_at = $1 WHERE id = $2",
            [billingPeriodEnd, volume.id],
          );
          return;
        }

        const currentBalance = parseFloat(walletResult.rows[0].balance);
        if (currentBalance < totalAmount) {
          await this.recordBilling(
            client,
            volume,
            billingPeriodStart,
            billingPeriodEnd,
            hourlyRate,
            hoursElapsed,
            totalAmount,
            "failed",
            {
              reason: "insufficient_balance",
              type: "deletion_settle",
              wallet_balance: currentBalance,
            },
          );
          // Still advance cursor — volume is being deleted; don't leave a
          // stale active cursor. Write-off is logged via failed ledger row.
          await client.query(
            "UPDATE volumes SET last_billed_at = $1 WHERE id = $2",
            [billingPeriodEnd, volume.id],
          );
          return;
        }

        const newBalance = roundCurrencyAmount(currentBalance - totalAmount);
        await client.query(
          "UPDATE wallets SET balance = $1, updated_at = NOW() WHERE organization_id = $2",
          [newBalance, volume.organization_id],
        );

        const txnInsert = await client.query(
          `INSERT INTO payment_transactions
             (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, 'USD', 'wallet_debit', 'internal', 'completed', $3, $4)
           RETURNING id`,
          [
            volume.organization_id,
            -totalAmount,
            `Volume Deletion Settle - ${volume.label}`,
            JSON.stringify({
              balance_before: currentBalance,
              balance_after: newBalance,
              type: "deletion_settle",
              hours_elapsed: hoursElapsed,
            }),
          ],
        );

        await this.recordBilling(
          client,
          volume,
          billingPeriodStart,
          billingPeriodEnd,
          hourlyRate,
          hoursElapsed,
          totalAmount,
          "billed",
          {
            type: "deletion_settle",
            hours_elapsed: hoursElapsed,
            base_per_gb_hour: hourlyPerGb,
            size_gb: volume.size_gb,
          },
          txnInsert.rows[0]?.id,
        );

        await client.query(
          "UPDATE volumes SET last_billed_at = $1 WHERE id = $2",
          [billingPeriodEnd, volume.id],
        );
      });
    } catch (error) {
      // Never block a delete on a billing failure — log and move on.
      console.error(
        `⚠️ Finalize billing failed for volume ${volumeId} (non-fatal during delete):`,
        error,
      );
    }
  }

  private static async recordBilling(
    client: { query: (...a: unknown[]) => Promise<{ rows: unknown[] }> },
    volume: ActiveVolumeRow,
    start: Date,
    end: Date,
    hourlyRate: number,
    hours: number,
    amount: number,
    status: "billed" | "failed",
    metadata: Record<string, unknown>,
    paymentTransactionId?: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO volume_billing (
         volume_id, organization_id, size_gb, price_per_gb_hour,
         hours_billed, total_amount, billing_period_start, billing_period_end,
         status, payment_transaction_id, metadata
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        volume.id,
        volume.organization_id,
        volume.size_gb,
        hourlyRate,
        hours,
        amount,
        start,
        end,
        status,
        paymentTransactionId ?? null,
        JSON.stringify(metadata),
      ],
    );
  }

  /**
   * Resume volumes suspended for insufficient wallet balance after a top-up.
   * Only reactivates when the wallet covers at least one hour of that volume.
   */
  static async resumeSuspendedVolumesForOrg(organizationId: string): Promise<void> {
    try {
      const walletRow = await query(
        "SELECT balance FROM wallets WHERE organization_id = $1",
        [organizationId],
      );
      if (walletRow.rows.length === 0) return;
      let remaining = parseFloat(walletRow.rows[0].balance);

      const pricing = await getVolumePricing();
      if (!pricing?.is_active) return;
      const perGbHour = perGbHourlyRate(pricing);

      const suspended = await query(
        `SELECT id, label, size_gb
         FROM volumes
         WHERE organization_id = $1
           AND status = 'suspended'`,
        [organizationId],
      );

      for (const row of suspended.rows) {
        const hourlyFloor = Math.max(
          Number((perGbHour * Number(row.size_gb)).toFixed(6)),
          0.01,
        );
        if (remaining < hourlyFloor) {
          continue;
        }

        await query(
          `UPDATE volumes
           SET status = 'active', updated_at = NOW()
           WHERE id = $1 AND status = 'suspended'`,
          [row.id],
        );
        remaining = Number((remaining - hourlyFloor).toFixed(6));
        console.log(
          `✅ Resumed suspended volume ${row.label} (${row.id}) after wallet top-up`,
        );
      }
    } catch (error) {
      console.error("Error resuming suspended volumes for org:", error);
    }
  }
}
