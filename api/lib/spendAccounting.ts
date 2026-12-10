/**
 * Spend accounting for wallet ledger metrics.
 *
 * "Spent" means real service consumption charged to a wallet — not funding,
 * refunds, admin adjustments, or internal moves between main ↔ hosting.
 *
 * All product charge paths (VPS hourly, volumes, egress, hosting renewals,
 * generic deductFundsFromWallet) write `payment_method = 'wallet_debit'`.
 * Internal main↔hosting moves write `wallet_transfer` (debit) + a credit method.
 */

/** Ledger payment_methods that represent real service consumption. */
export const SPEND_PAYMENT_METHODS = ['wallet_debit'] as const;

export type SpendPaymentMethod = (typeof SPEND_PAYMENT_METHODS)[number];

/**
 * True when a completed negative ledger row should count toward
 * totalSpentThisMonth / totalSpentAllTime.
 */
export function isSpendPaymentMethod(
  paymentMethod: string | null | undefined,
): boolean {
  if (!paymentMethod) return false;
  return (SPEND_PAYMENT_METHODS as readonly string[]).includes(paymentMethod);
}

/**
 * SQL fragment (no leading AND) that restricts rows to real spend.
 * Bind `SPEND_PAYMENT_METHODS` (or a copy) at the parameter index used for `$N`.
 *
 * Example:
 *   WHERE ... AND amount < 0 AND status = 'completed'
 *     AND payment_method = ANY($3::text[])
 *   params: [..., [...SPEND_PAYMENT_METHODS]]
 */
export function spendPaymentMethodSql(paramIndex: number): string {
  return `payment_method = ANY($${paramIndex}::text[])`;
}

/**
 * SQL fragment (no leading AND) that restricts positive payment ledger rows
 * to external cash receipts. Internal rows represent wallet transfers,
 * credits, refunds, or service charges and must not inflate revenue metrics.
 *
 * `IS DISTINCT FROM` intentionally keeps legacy rows with a NULL provider
 * eligible while excluding internal and administrator-issued ledger movements.
 */
export function externalCashReceiptSql(): string {
  return `payment_provider IS DISTINCT FROM 'internal' AND payment_provider IS DISTINCT FROM 'admin'`;
}

/** True when a ledger provider represents an external customer payment. */
export function isExternalCashReceiptProvider(
  paymentProvider: string | null | undefined,
): boolean {
  return paymentProvider !== 'internal' && paymentProvider !== 'admin';
}
