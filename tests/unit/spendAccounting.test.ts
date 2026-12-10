/**
 * Spend accounting — transfers are not spend; only wallet_debit counts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: vi.fn(),
}));

import {
  SPEND_PAYMENT_METHODS,
  externalCashReceiptSql,
  isExternalCashReceiptProvider,
  isSpendPaymentMethod,
  spendPaymentMethodSql,
} from '../../api/lib/spendAccounting.js';
import { BillingService } from '../../api/services/billingService.js';
import { isSpendTransaction } from '../../src/lib/spendAccounting';

const queryMock = mockedQuery as Mock;

describe('isSpendPaymentMethod (API)', () => {
  it('treats wallet_debit as spend', () => {
    expect(isSpendPaymentMethod('wallet_debit')).toBe(true);
  });

  it('does not treat wallet_transfer as spend', () => {
    expect(isSpendPaymentMethod('wallet_transfer')).toBe(false);
  });

  it('does not treat funding / credit methods as spend', () => {
    expect(isSpendPaymentMethod('hosting_wallet_credit')).toBe(false);
    expect(isSpendPaymentMethod('wallet_credit')).toBe(false);
    expect(isSpendPaymentMethod('manual_adjustment')).toBe(false);
    expect(isSpendPaymentMethod(null)).toBe(false);
    expect(isSpendPaymentMethod(undefined)).toBe(false);
  });
});

describe('spendPaymentMethodSql', () => {
  it('emits ANY($N::text[]) at the given param index', () => {
    expect(spendPaymentMethodSql(3)).toBe('payment_method = ANY($3::text[])');
  });
});

describe('externalCashReceiptSql', () => {
  it('excludes internal and administrator-issued ledger rows in SQL', () => {
    expect(externalCashReceiptSql()).toBe(
      "payment_provider IS DISTINCT FROM 'internal' AND payment_provider IS DISTINCT FROM 'admin'",
    );
  });
});

describe('isExternalCashReceiptProvider', () => {
  it('counts an external capture provider as cash received', () => {
    expect(isExternalCashReceiptProvider('paypal')).toBe(true);
  });

  it('excludes both legs of internal wallet transfers', () => {
    expect(isExternalCashReceiptProvider('internal')).toBe(false);
  });

  it('excludes administrator-issued adjustments', () => {
    expect(isExternalCashReceiptProvider('admin')).toBe(false);
  });

  it('keeps legacy ledger rows without a provider eligible', () => {
    expect(isExternalCashReceiptProvider(null)).toBe(true);
    expect(isExternalCashReceiptProvider(undefined)).toBe(true);
  });
});

describe('isSpendTransaction (client)', () => {
  it('counts wallet_debit debits', () => {
    expect(
      isSpendTransaction({
        type: 'debit',
        amount: -10,
        paymentMethod: 'wallet_debit',
      }),
    ).toBe(true);
  });

  it('excludes wallet_transfer debits', () => {
    expect(
      isSpendTransaction({
        type: 'debit',
        amount: -25,
        paymentMethod: 'wallet_transfer',
      }),
    ).toBe(false);
  });

  it('excludes credits even if paymentMethod is wallet_debit', () => {
    expect(
      isSpendTransaction({
        type: 'credit',
        amount: 10,
        paymentMethod: 'wallet_debit',
      }),
    ).toBe(false);
  });

  it('excludes debits without paymentMethod (avoid over-counting transfers)', () => {
    expect(
      isSpendTransaction({ type: 'debit', amount: -5 }),
    ).toBe(false);
  });
});

describe('BillingService.getBillingSummary spend filter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters spend queries to wallet_debit only and ignores transfer-shaped totals', async () => {
    // ensureBackupFrequencyColumnExists → column exists
    queryMock
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      // monthly spend
      .mockResolvedValueOnce({ rows: [{ total: '10.5' }] })
      // all-time spend
      .mockResolvedValueOnce({ rows: [{ total: '10.5' }] })
      // active VPS / estimate
      .mockResolvedValueOnce({ rows: [{ count: '0', monthly_estimate: '0' }] });

    const summary = await BillingService.getBillingSummary('org-1');

    expect(summary.totalSpentThisMonth).toBe(10.5);
    expect(summary.totalSpentAllTime).toBe(10.5);

    // Call 0: backup column check; 1: monthly; 2: all-time; 3: VPS estimate
    const monthlySql = String(queryMock.mock.calls[1][0]);
    const monthlyParams = queryMock.mock.calls[1][1] as unknown[];
    expect(monthlySql).toMatch(/payment_method = ANY\(\$3::text\[\]\)/);
    expect(monthlySql).toMatch(/amount < 0/);
    expect(monthlyParams[2]).toEqual([...SPEND_PAYMENT_METHODS]);
    expect(monthlyParams[2]).toContain('wallet_debit');
    expect(monthlyParams[2]).not.toContain('wallet_transfer');

    const allTimeSql = String(queryMock.mock.calls[2][0]);
    const allTimeParams = queryMock.mock.calls[2][1] as unknown[];
    expect(allTimeSql).toMatch(/payment_method = ANY\(\$2::text\[\]\)/);
    expect(allTimeParams[1]).toEqual([...SPEND_PAYMENT_METHODS]);
  });

  it('returns zero spent when only transfer ledger rows would have matched pre-fix', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ exists: true }] })
      // Server already applied wallet_debit filter → transfers not summed
      .mockResolvedValueOnce({ rows: [{ total: '0' }] })
      .mockResolvedValueOnce({ rows: [{ total: '0' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0', monthly_estimate: '0' }] });

    const summary = await BillingService.getBillingSummary('org-transfer-only');

    expect(summary.totalSpentThisMonth).toBe(0);
    expect(summary.totalSpentAllTime).toBe(0);
  });
});
