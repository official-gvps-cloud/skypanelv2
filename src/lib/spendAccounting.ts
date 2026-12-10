/**
 * Client-side mirror of api/lib/spendAccounting.ts.
 *
 * Keep the allowlist in sync with the server. "Spent" is real service
 * consumption (`wallet_debit`), not internal wallet transfers or funding.
 */

/** Ledger payment_methods that represent real service consumption. */
export const SPEND_PAYMENT_METHODS = ['wallet_debit'] as const;

/**
 * True when a wallet transaction should count toward monthly / all-time spend.
 * Prefer paymentMethod when present; fall back to treating unknown debits as
 * non-spend once the API always sends paymentMethod (safer than over-counting).
 */
export function isSpendTransaction(tx: {
  type?: string;
  amount?: number;
  paymentMethod?: string | null;
}): boolean {
  const isDebit =
    tx.type === 'debit' ||
    (typeof tx.amount === 'number' && tx.amount < 0);
  if (!isDebit) return false;

  // Without paymentMethod we cannot distinguish transfer debits from charges.
  // Prefer under-counting over inflating "spent" with internal transfers.
  if (!tx.paymentMethod) return false;

  return (SPEND_PAYMENT_METHODS as readonly string[]).includes(tx.paymentMethod);
}
