import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedTransaction, mockedIsTransactionReceipted, createInvoice } =
  vi.hoisted(() => ({
    mockedQuery: vi.fn(),
    mockedTransaction: vi.fn(),
    mockedIsTransactionReceipted: vi.fn(),
    createInvoice: vi.fn().mockResolvedValue('inv-1'),
  }));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
}));

vi.mock('../../api/services/invoiceService.js', () => ({
  InvoiceService: {
    generateInvoiceFromHostingCycles: vi.fn().mockReturnValue({
      title: '',
      description: '',
      status: 'paid',
      total: 12,
      currency: 'USD',
      walletBalanceBefore: null,
      walletBalanceAfter: null,
      items: [],
    }),
    generateInvoiceHTML: vi.fn().mockResolvedValue('<html>hosting</html>'),
    createInvoice,
  },
}));

// Keep the real USAGE_STATEMENT_LOCK_KEY (and coverage helpers); only the
// receipted check is stubbed so the test can assert how it is called.
vi.mock('../../api/services/usageStatementService.js', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, isTransactionReceipted: mockedIsTransactionReceipted };
});

vi.mock('../../api/services/themeService.js', () => ({
  themeService: { getThemeConfig: vi.fn().mockResolvedValue({}) },
  resolveThemePalette: vi.fn().mockReturnValue({}),
}));

vi.mock('../../api/services/enhanceToggle.js', () => ({
  EnhanceToggleService: { isEffectivelyEnabled: vi.fn().mockResolvedValue(true) },
}));

vi.mock('../../api/services/activityLogger.js', () => ({ logActivity: vi.fn() }));

vi.mock('../../api/services/provisioningQueueService.js', () => ({
  enqueueProvisioningJob: vi.fn(),
  processProvisioningJobById: vi.fn(),
}));

vi.mock('../../api/services/orderPricingService.js', () => ({
  OrderPricingError: class OrderPricingError extends Error {},
  quoteOrderPrice: vi.fn(),
  redeemCoupon: vi.fn(),
}));

vi.mock('../../api/services/emailService.js', () => ({
  sendHostingSuspendedEmail: vi.fn(),
  sendHostingRecoveryEmail: vi.fn(),
  sendHostingRenewalEmail: vi.fn(),
  sendHostingSuspensionWarningEmail: vi.fn(),
  sendHostingTrialExpiredEmail: vi.fn(),
  resolveUserEmailAndName: vi.fn(),
}));

vi.mock('../../api/lib/hostingEnhanceOrg.js', () => ({
  getEnhanceWebsiteOrgId: vi.fn(),
}));

import { HostingBillingService } from '../../api/services/hostingBillingService.js';
import { USAGE_STATEMENT_LOCK_KEY } from '../../api/services/usageStatementService.js';

function cycleRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cycle-1',
    organization_id: 'org-1',
    hosting_subscription_id: 'sub-1',
    plan_name: 'Starter',
    domain: 'example.com',
    cycle_type: 'renewal',
    period_start: new Date('2026-09-05T00:00:00.000Z'),
    period_end: new Date('2026-10-05T00:00:00.000Z'),
    amount: '12.000000',
    currency: 'USD',
    status: 'paid',
    payment_transaction_id: 'txn-9',
    invoice_id: null,
    created_at: new Date('2026-09-05T00:05:00.000Z'),
    transaction_created_at: new Date('2026-09-05T00:04:30.000Z'),
    created_by: 'user-1',
    user_name: 'Owner',
    user_email: 'owner@example.com',
    organization_name: 'Acme',
    transaction_metadata: { balance_before: 50, balance_after: 38 },
    ...overrides,
  };
}

describe('HostingBillingService.ensureInvoiceForCycle', () => {
  const clientQuery = vi.fn();
  const client = { query: clientQuery };

  beforeEach(() => {
    vi.clearAllMocks();
    mockedTransaction.mockImplementation(async (fn: (c: unknown) => unknown) => fn(client));
  });

  function setupCycle(row: Record<string, unknown> = cycleRow()) {
    clientQuery.mockReset();
    clientQuery.mockResolvedValue({ rows: [] });
    mockedQuery.mockReset();
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM hosting_billing_cycles hbc')) {
        return { rows: [row] };
      }
      // ensureHostingBillingTables DDL and any other stray statement.
      return { rows: [] };
    });
    return row;
  }

  it('checks coverage, inserts the invoice, and links the cycle in one transaction holding the usage-statement advisory lock', async () => {
    setupCycle();
    mockedIsTransactionReceipted.mockResolvedValue(false);

    const invoiceId = await HostingBillingService.ensureInvoiceForCycle('cycle-1', null);

    expect(invoiceId).toBe('inv-1');
    expect(mockedTransaction).toHaveBeenCalledTimes(1);

    // The advisory lock is the first client statement, before any check/insert.
    const lockCall = clientQuery.mock.calls[0];
    expect(lockCall[0]).toContain('pg_advisory_xact_lock');
    expect(lockCall[1]).toEqual([USAGE_STATEMENT_LOCK_KEY]);

    // The coverage check runs inside that transaction, on its client. The
    // legacy-window candidate carries the DEBIT's created_at
    // (payment_transactions), not the cycle row's — the fixture keeps them
    // distinct so this assertion actually pins the source.
    expect(mockedIsTransactionReceipted).toHaveBeenCalledTimes(1);
    const checkArgs = (mockedIsTransactionReceipted as Mock).mock.calls[0];
    expect(checkArgs[0]).toBe('org-1');
    expect(checkArgs[1]).toEqual({
      id: 'txn-9',
      createdAt: new Date('2026-09-05T00:04:30.000Z'),
    });
    expect(checkArgs[2]).toEqual(new Date(new Date('2026-09-05T00:04:30.000Z').getTime() - 60_000));
    expect(checkArgs[3]).toBe(client);

    // The invoice insert uses the same client and names the covered debit.
    expect(createInvoice).toHaveBeenCalledTimes(1);
    const callArgs = createInvoice.mock.calls[0];
    expect(callArgs[0]).toBe('org-1');
    const data = callArgs[3];
    expect(data.sourceType).toBe('hosting_billing_cycle');
    expect(data.hostingBillingCycleIds).toEqual(['cycle-1']);
    expect(data.coveredTransactionIds).toEqual(['txn-9']);
    expect(callArgs[4]).toBe(12);
    expect(callArgs[5]).toBe('USD');
    expect(callArgs[6]).toBe(client);

    // The cycle link UPDATE runs on the transaction client, not the pool.
    const updateCall = clientQuery.mock.calls.find((call) =>
      String(call[0]).includes('UPDATE hosting_billing_cycles'),
    );
    expect(updateCall).toBeDefined();
    expect(updateCall?.[1]).toEqual(['inv-1', 'cycle-1']);
  });

  it('skips duplicate invoice creation when the debit is already covered by another invoice', async () => {
    setupCycle();
    mockedIsTransactionReceipted.mockResolvedValue(true);

    const invoiceId = await HostingBillingService.ensureInvoiceForCycle('cycle-1', null);

    expect(invoiceId).toBeNull();
    expect(createInvoice).not.toHaveBeenCalled();
    expect(
      clientQuery.mock.calls.some((call) => String(call[0]).includes('UPDATE hosting_billing_cycles')),
    ).toBe(false);
  });

  it('still creates the invoice atomically when a paid cycle has no payment transaction', async () => {
    setupCycle(cycleRow({ payment_transaction_id: null }));

    const invoiceId = await HostingBillingService.ensureInvoiceForCycle('cycle-1', null);

    expect(invoiceId).toBe('inv-1');
    expect(mockedIsTransactionReceipted).not.toHaveBeenCalled();
    expect(clientQuery.mock.calls[0][0]).toContain('pg_advisory_xact_lock');
    expect(createInvoice).toHaveBeenCalledTimes(1);
    const data = createInvoice.mock.calls[0][3];
    expect(data.coveredTransactionIds).toBeUndefined();
    expect(createInvoice.mock.calls[0][6]).toBe(client);
  });
});
