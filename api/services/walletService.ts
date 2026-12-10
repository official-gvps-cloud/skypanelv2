/**
 * Wallet Service for SkyPanelV2
 *
 * Provider-independent wallet helpers (balance read, credit, debit, ledger
 * history) shared by billing, refunds, invoices and payment providers.
 * Extracted from the retired paypalService so the wallet ledger does not
 * depend on any single payment rail.
 *
 * All writes follow the repo-wide concurrency pattern: lock the wallet row
 * with SELECT ... FOR UPDATE inside a transaction, then update by locked id.
 */

import { query, transaction } from '../lib/database.js';

export interface WalletTransaction {
  id: string;
  organizationId: string;
  amount: number;
  currency: string;
  type: 'credit' | 'debit';
  description: string;
  /** Ledger payment_method (e.g. wallet_debit, wallet_transfer). Used for spend metrics. */
  paymentMethod?: string;
  paymentId?: string;
  balanceBefore: number | null;
  balanceAfter: number | null;
  walletType: 'main' | 'hosting' | 'platform';
  createdAt: string;
}

export function roundCurrencyAmount(amount: number): number {
  if (!Number.isFinite(amount)) {
    return 0;
  }

  return Number(amount.toFixed(6));
}

const toNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

function normalizeWalletType(walletType: unknown): 'main' | 'hosting' | 'platform' {
  if (walletType === 'hosting') return 'hosting';
  if (walletType === 'platform') return 'platform';
  return 'main';
}

/**
 * Add funds to organization wallet
 */
export async function addFundsToWallet(
  organizationId: string,
  amount: number,
  description: string,
  paymentId?: string,
  paymentTransactionId?: string,
  extraMetadata: Record<string, unknown> = {}
): Promise<boolean> {
  try {
    // Use database transaction for atomic operation
    return await transaction(async (client) => {
      // Lock the wallet row to prevent concurrent credit/debit lost-updates
      const walletResult = await client.query(
        'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
        [organizationId]
      );

      if (walletResult.rows.length === 0) {
        console.error('Wallet not found for organization:', organizationId);
        return false;
      }

      const currentBalance = parseFloat(walletResult.rows[0].balance);
      const newBalance = roundCurrencyAmount(currentBalance + amount);

      // Update wallet balance (keyed on locked row id)
      await client.query(
        'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2',
        [newBalance, walletResult.rows[0].id]
      );

      const metadataUpdate: Record<string, unknown> = {
        ...extraMetadata,
        balance_before: currentBalance,
        balance_after: newBalance,
        wallet_type: 'main',
      };

      if (paymentId) {
        metadataUpdate.payment_id = paymentId;
      }

      if (paymentTransactionId) {
        await client.query(
          `UPDATE payment_transactions
           SET metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
               status = 'completed',
               updated_at = NOW()
           WHERE id = $2 AND organization_id = $1`,
          [organizationId, paymentTransactionId, JSON.stringify(metadataUpdate)]
        );
      } else {
        await client.query(
          `INSERT INTO payment_transactions (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [organizationId, amount, 'USD', 'wallet_credit', 'internal', 'completed', description, JSON.stringify(metadataUpdate)]
        );
      }

      return true;
    });
  } catch (error) {
    console.error('Failed to add funds to wallet:', error);
    return false;
  }
}

/**
 * Deduct funds from organization wallet
 */
export async function deductFundsFromWallet(
  organizationId: string,
  amount: number,
  description: string
): Promise<boolean> {
  try {
    return await transaction(async (client) => {
      // Lock the wallet row so concurrent debits cannot both pass the balance check
      const walletResult = await client.query(
        'SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE',
        [organizationId]
      );

      if (walletResult.rows.length === 0) {
        console.error('Wallet not found for organization:', organizationId);
        return false;
      }

      const currentBalance = parseFloat(walletResult.rows[0].balance);

      if (currentBalance < amount) {
        console.error('Insufficient funds');
        return false;
      }

      const newBalance = roundCurrencyAmount(currentBalance - amount);

      // Update wallet balance (keyed on locked row id)
      await client.query(
        'UPDATE wallets SET balance = $1, updated_at = NOW() WHERE id = $2',
        [newBalance, walletResult.rows[0].id]
      );

      // Record transaction in payment_transactions table
      await client.query(
        `INSERT INTO payment_transactions (organization_id, amount, currency, payment_method, payment_provider, status, description, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          organizationId,
          -amount,
          'USD',
          'wallet_debit',
          'internal',
          'completed',
          description,
          JSON.stringify({ balance_before: currentBalance, balance_after: newBalance }),
        ]
      );

      return true;
    });
  } catch (error) {
    console.error('Failed to deduct funds from wallet:', error);
    return false;
  }
}

/**
 * Get wallet balance for organization
 */
export async function getWalletBalance(organizationId: string): Promise<number | null> {
  try {
    const result = await query(
      'SELECT balance FROM wallets WHERE organization_id = $1',
      [organizationId]
    );

    if (result.rows.length === 0) {
      console.error('Wallet not found for organization:', organizationId);
      return null;
    }

    return parseFloat(result.rows[0].balance);
  } catch (error) {
    console.error('Get wallet balance error:', error);
    return null;
  }
}

/**
 * Get wallet transactions for organization
 */
export async function getWalletTransactions(
  organizationId: string,
  limit: number = 50,
  offset: number = 0
): Promise<WalletTransaction[]> {
  try {
    const result = await query(
      `WITH ordered AS (
         SELECT
           id,
           organization_id,
           amount,
            currency,
           payment_method,
           description,
           provider_transaction_id,
           created_at,
           metadata,
           CASE
             WHEN metadata->>'wallet_type' = 'hosting' THEN 'hosting'
             WHEN metadata->>'wallet_type' = 'platform' THEN 'platform'
             ELSE 'main'
           END AS wallet_type,
           SUM(amount) OVER (
             PARTITION BY organization_id,
               CASE
                 WHEN metadata->>'wallet_type' = 'hosting' THEN 'hosting'
                 WHEN metadata->>'wallet_type' = 'platform' THEN 'platform'
                 ELSE 'main'
               END
             ORDER BY created_at ASC, id ASC
           ) AS balance_after
         FROM payment_transactions
         WHERE organization_id = $1 AND status IN ('completed', 'refunded')
       )
       SELECT
         id,
         organization_id,
         amount,
          currency,
         payment_method,
         description,
         provider_transaction_id,
         created_at,
         metadata,
         balance_after
       FROM ordered
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [organizationId, limit, offset]
    );

    return result.rows.map(row => {
      const amount = toNumber(row.amount) ?? 0;
      const metadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : (row.metadata || {});
      const walletType = normalizeWalletType(metadata.wallet_type);
      const metadataBalance =
        metadata.balance_after ??
        metadata.balanceAfter ??
        metadata.balance ??
        null;
      const rawBalance =
        metadataBalance !== null && metadataBalance !== undefined
          ? metadataBalance
          : row.balance_after ?? null;
      const balanceAfter = toNumber(rawBalance);

      const metadataBefore =
        metadata.balance_before ??
        metadata.balanceBefore ??
        null;
      const balanceBefore =
        toNumber(metadataBefore) ??
        (balanceAfter !== null
          ? parseFloat((balanceAfter - amount).toFixed(6))
          : null);

      return {
        id: row.id,
        organizationId: row.organization_id,
        amount,
        currency: row.currency || 'USD',
        type: amount >= 0 ? 'credit' : 'debit',
        description: row.description ?? 'Wallet adjustment',
        paymentMethod:
          typeof row.payment_method === 'string'
            ? row.payment_method
            : undefined,
        paymentId: row.provider_transaction_id || undefined,
        balanceBefore,
        balanceAfter,
        walletType,
        createdAt: row.created_at,
      };
    });
  } catch (error) {
    console.error('Get wallet transactions error:', error);
    return [];
  }
}
