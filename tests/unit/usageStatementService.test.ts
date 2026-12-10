import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedTransaction, generateInvoiceFromTransactions, createInvoice } =
  vi.hoisted(() => ({
    mockedQuery: vi.fn(),
    mockedTransaction: vi.fn(),
    generateInvoiceFromTransactions: vi.fn(() => ({
      title: '',
      description: '',
      status: 'issued',
      total: 7.5,
      currency: 'USD',
      walletBalanceBefore: null,
      walletBalanceAfter: null,
      items: [],
    })),
    createInvoice: vi.fn().mockResolvedValue('inv-123'),
  }));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
}));

vi.mock('../../api/services/invoiceService.js', () => ({
  InvoiceService: {
    generateInvoiceFromTransactions,
    generateInvoiceHTML: vi.fn().mockResolvedValue('<html>statement</html>'),
    createInvoice,
  },
}));

vi.mock('../../api/services/themeService.js', () => ({
  themeService: { getThemeConfig: vi.fn().mockResolvedValue({}) },
  resolveThemePalette: vi.fn().mockReturnValue({}),
}));

import {
  buildStatementGroups,
  deriveInvoiceCoverage,
  deriveStatementWalletBalances,
  findReceiptedTransactionIds,
  generateDailyUsageStatements,
  isTransactionReceipted,
  type UsageStatementCandidate,
} from '../../api/services/usageStatementService.js';

function candidate(overrides: Partial<UsageStatementCandidate> = {}): UsageStatementCandidate {
  return {
    id: 'txn-1',
    organizationId: 'org-1',
    organizationName: 'Acme',
    ownerId: 'user-1',
    ownerName: 'Owner',
    ownerEmail: 'owner@example.com',
    amount: -1.5,
    currency: 'USD',
    description: 'VPS Hourly Billing - web-1 (1h)',
    createdAt: new Date('2026-10-03T14:00:00.000Z'),
    metadata: null,
    statementDay: '2026-10-03',
    ...overrides,
  };
}

describe('buildStatementGroups', () => {
  it('buckets rows by organization, UTC day, and currency', () => {
    const groups = buildStatementGroups([
      candidate(),
      candidate({ id: 'txn-2', createdAt: new Date('2026-10-03T22:30:00.000Z'), statementDay: '2026-10-03' }),
      candidate({ id: 'txn-3', createdAt: new Date('2026-10-04T01:00:00.000Z'), statementDay: '2026-10-04' }),
      candidate({ id: 'txn-4', organizationId: 'org-2', statementDay: '2026-10-03' }),
      candidate({ id: 'txn-5', currency: 'EUR', statementDay: '2026-10-03' }),
    ]);

    expect(groups.size).toBe(4);
    expect(groups.get('org-1|2026-10-03|USD')?.map((row) => row.id)).toEqual(['txn-1', 'txn-2']);
    expect(groups.get('org-1|2026-10-04|USD')?.map((row) => row.id)).toEqual(['txn-3']);
    expect(groups.get('org-2|2026-10-03|USD')?.map((row) => row.id)).toEqual(['txn-4']);
    expect(groups.get('org-1|2026-10-03|EUR')?.map((row) => row.id)).toEqual(['txn-5']);
  });

  it('keeps rows in insertion order inside a bucket', () => {
    const groups = buildStatementGroups([
      candidate({ id: 'late', createdAt: new Date('2026-10-03T23:00:00.000Z') }),
      candidate({ id: 'early', createdAt: new Date('2026-10-03T01:00:00.000Z') }),
    ]);

    expect(groups.get('org-1|2026-10-03|USD')?.map((row) => row.id)).toEqual(['late', 'early']);
  });
});

describe('deriveStatementWalletBalances', () => {
  it('uses the first transaction balance_before and last balance_after', () => {
    const balances = deriveStatementWalletBalances([
      candidate({
        createdAt: new Date('2026-10-03T14:00:00.000Z'),
        metadata: { balance_before: 50, balance_after: 48.5 },
      }),
      candidate({
        id: 'txn-2',
        createdAt: new Date('2026-10-03T20:00:00.000Z'),
        metadata: { balance_before: 48.5, balance_after: 47 },
      }),
    ]);

    expect(balances).toEqual({ walletBalanceBefore: 50, walletBalanceAfter: 47 });
  });

  it('returns nulls when balances were never recorded', () => {
    expect(deriveStatementWalletBalances([candidate()])).toEqual({
      walletBalanceBefore: null,
      walletBalanceAfter: null,
    });
  });

  it('sorts by creation time regardless of input order', () => {
    const balances = deriveStatementWalletBalances([
      candidate({
        createdAt: new Date('2026-10-03T20:00:00.000Z'),
        metadata: { balance_after: 47 },
      }),
      candidate({
        createdAt: new Date('2026-10-03T14:00:00.000Z'),
        metadata: { balance_before: 50 },
      }),
    ]);

    expect(balances).toEqual({ walletBalanceBefore: 50, walletBalanceAfter: 47 });
  });
});

describe('deriveInvoiceCoverage', () => {
  it('marks org/day/currency buckets covered by an existing statement', () => {
    const coverage = deriveInvoiceCoverage([
      {
        organizationId: 'org-1',
        data: {
          sourceType: 'daily_usage_statement',
          statementDay: '2026-10-03',
          currency: 'usd',
          coveredTransactionIds: ['txn-9'],
        },
      },
    ]);

    expect(coverage.statementKeys.has('org-1|2026-10-03|USD')).toBe(true);
    expect(coverage.statementKeys.has('org-1|2026-10-04|USD')).toBe(false);
    expect(coverage.statementKeys.has('org-2|2026-10-03|USD')).toBe(false);
    expect(coverage.receiptedTransactionIds.has('txn-9')).toBe(true);
  });

  it('defaults statement currency to USD when absent', () => {
    const coverage = deriveInvoiceCoverage([
      {
        organizationId: 'org-1',
        data: { sourceType: 'daily_usage_statement', statementDay: '2026-10-03' },
      },
    ]);

    expect(coverage.statementKeys.has('org-1|2026-10-03|USD')).toBe(true);
  });

  it('marks sourceTransactionId receipts as covered', () => {
    const coverage = deriveInvoiceCoverage([
      {
        organizationId: 'org-1',
        data: { sourceType: 'transaction', sourceTransactionId: 'txn-7' },
      },
    ]);

    expect(coverage.receiptedTransactionIds.has('txn-7')).toBe(true);
    expect(coverage.statementKeys.size).toBe(0);
  });

  it('ignores invoices without data and non-string identifiers', () => {
    const coverage = deriveInvoiceCoverage([
      { organizationId: 'org-1', data: null },
      { organizationId: 'org-1', data: { sourceTransactionId: 123 } },
    ]);

    expect(coverage.statementKeys.size).toBe(0);
    expect(coverage.receiptedTransactionIds.size).toBe(0);
  });

  it('derives a point window from a legacy marker-less single-transaction receipt', () => {
    const coverage = deriveInvoiceCoverage([
      {
        organizationId: 'org-1',
        data: {
          title: 'Billing Statement',
          description: 'Payment transactions from 2026-09-20T10:00:00.000Z to 2026-09-20T10:00:00.000Z',
        },
        createdAt: new Date('2026-09-20T10:05:00.000Z'),
      },
    ]);

    expect(coverage.receiptedTransactionIds.size).toBe(0);
    expect(coverage.legacyReceiptWindows).toEqual([
      {
        organizationId: 'org-1',
        from: new Date('2026-09-20T10:00:00.000Z'),
        to: new Date('2026-09-20T10:00:00.000Z'),
        invoiceCreatedAt: new Date('2026-09-20T10:05:00.000Z'),
      },
    ]);
  });

  it('derives a range window from a legacy marker-less batch receipt', () => {
    const coverage = deriveInvoiceCoverage([
      {
        organizationId: 'org-1',
        data: {
          description: 'Payment transactions from 2026-09-01T00:00:00.000Z to 2026-09-30T23:00:00.000Z',
        },
        createdAt: '2026-10-01T08:00:00.000Z',
      },
    ]);

    expect(coverage.legacyReceiptWindows).toHaveLength(1);
    expect(coverage.legacyReceiptWindows[0].from).toEqual(new Date('2026-09-01T00:00:00.000Z'));
    expect(coverage.legacyReceiptWindows[0].to).toEqual(new Date('2026-09-30T23:00:00.000Z'));
  });

  it('ignores legacy-shaped descriptions that are unparseable or foreign', () => {
    const coverage = deriveInvoiceCoverage([
      // generateInvoiceFromTransactions substitutes 'unknown' when createdAt is missing.
      {
        organizationId: 'org-1',
        data: { description: 'Payment transactions from unknown to unknown' },
        createdAt: new Date('2026-09-20T10:05:00.000Z'),
      },
      // Hosting/VPS statements use different deterministic descriptions.
      {
        organizationId: 'org-1',
        data: { description: 'Enhance hosting billing from 9/1/2026 to 9/30/2026' },
        createdAt: new Date('2026-10-01T08:00:00.000Z'),
      },
      // Without the invoice row's created_at the window cannot be bounded.
      {
        organizationId: 'org-1',
        data: { description: 'Payment transactions from 2026-09-01T00:00:00.000Z to 2026-09-30T23:00:00.000Z' },
      },
    ]);

    expect(coverage.legacyReceiptWindows).toEqual([]);
  });
});

describe('generateDailyUsageStatements', () => {
  const clientQuery = vi.fn();
  const now = new Date('2026-10-05T12:00:00.000Z');

  function debitRow(overrides: Record<string, unknown> = {}) {
    return {
      id: 't1',
      organization_id: 'orgA',
      amount: '-2.5',
      currency: 'USD',
      description: 'VPS Hourly Billing - web-1 (1h)',
      created_at: new Date('2026-10-03T10:00:00.000Z'),
      metadata: { balance_before: 15, balance_after: 12.5 },
      ...overrides,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockedTransaction.mockImplementation(async (fn: (c: unknown) => unknown) =>
      fn({ query: clientQuery }),
    );
  });

  function setupClient(responses: {
    locked?: boolean;
    debits?: Array<Record<string, unknown>>;
    coverage?: Array<Record<string, unknown>>;
    /** Successive FROM billing_invoices responses: discovery first, then
     *  each locked re-check. Later calls fall back to []. */
    coverageSequence?: Array<Array<Record<string, unknown>>>;
    window?: Array<Record<string, unknown>>;
    orgs?: Array<Record<string, unknown>>;
    users?: Array<Record<string, unknown>>;
  }) {
    const seen: Array<{ sql: string; params: unknown[] }> = [];
    let coverageCall = 0;
    clientQuery.mockReset();
    clientQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
      seen.push({ sql, params });
      if (sql.includes('pg_try_advisory_xact_lock')) {
        return { rows: [{ locked: responses.locked ?? true }] };
      }
      if (sql.includes('FROM billing_invoices')) {
        if (responses.coverageSequence) {
          return { rows: responses.coverageSequence[coverageCall++] ?? [] };
        }
        return { rows: responses.coverage ?? [] };
      }
      if (sql.includes('FROM organizations o')) {
        return {
          rows: responses.orgs ?? [{ id: 'orgA', name: 'Acme', owner_id: 'u1' }],
        };
      }
      if (sql.includes('FROM users u')) {
        return { rows: responses.users ?? [{ id: 'u1', name: 'Owner', email: 'o@example.com' }] };
      }
      if (sql.includes('pt.status = $3') && sql.includes('pt.status = $4')) {
        // Day-balance window query (credits included) — has two status binds,
        // unlike the debits query which only has one.
        return { rows: responses.window ?? [] };
      }
      if (sql.includes('FROM payment_transactions pt')) {
        return { rows: responses.debits ?? [] };
      }
      return { rows: [] };
    });
    return seen;
  }

  it('returns locked=false and creates nothing when another pass holds the advisory lock', async () => {
    setupClient({ locked: false });
    const result = await generateDailyUsageStatements({ now });
    expect(result).toEqual({ created: [], locked: false });
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it('creates one statement per bucket with linkage data and true day balances', async () => {
    setupClient({
      debits: [debitRow()],
      window: [
        {
          organization_id: 'orgA',
          created_at: new Date('2026-10-03T09:00:00.000Z'),
          metadata: { balance_before: 5, balance_after: 15 },
        },
        debitRow(),
      ],
    });

    const result = await generateDailyUsageStatements({ now, generatedBy: 'admin' });

    expect(result.locked).toBe(true);
    expect(result.created).toHaveLength(1);
    const statement = result.created[0];
    expect(statement).toMatchObject({
      organizationId: 'orgA',
      organizationName: 'Acme',
      statementDay: '2026-10-03',
      currency: 'USD',
      transactionCount: 1,
      totalAmount: 7.5,
      invoiceId: 'inv-123',
    });
    expect(statement.invoiceNumber).toMatch(/^INV-DAILY-/);

    expect(createInvoice).toHaveBeenCalledTimes(1);
    const callArgs = createInvoice.mock.calls[0];
    const data = callArgs[3];
    expect(data.sourceType).toBe('daily_usage_statement');
    expect(data.statementDay).toBe('2026-10-03');
    expect(data.coveredTransactionIds).toEqual(['t1']);
    expect(data.generatedBy).toBe('admin');
    expect(data.walletBalanceBefore).toBe(5);
    expect(data.walletBalanceAfter).toBe(12.5);
    expect(callArgs[4]).toBe(7.5);
    expect(callArgs[5]).toBe('USD');
    expect(callArgs[6]).toBeDefined();
  });

  it('is idempotent: debits already covered by a prior statement are skipped entirely', async () => {
    const seen = setupClient({
      debits: [debitRow()],
      coverage: [
        {
          organization_id: 'orgA',
          data: {
            sourceType: 'daily_usage_statement',
            statementDay: '2026-10-03',
            currency: 'USD',
            coveredTransactionIds: ['t1'],
          },
        },
      ],
    });

    const result = await generateDailyUsageStatements({ now });

    expect(result).toEqual({ created: [], locked: true });
    expect(createInvoice).not.toHaveBeenCalled();
    // Directory/day-balance scans must not run when there is nothing to invoice.
    expect(seen.some((call) => call.sql.includes('FROM organizations o'))).toBe(false);
  });

  it('skips debits covered by a legacy marker-less receipt (description window)', async () => {
    // Pre-marker receipts stored no transaction ids — without the legacy
    // window parse the first cron run would re-invoice every historically
    // receipted debit as a fresh daily statement (AR double-count).
    const seen = setupClient({
      debits: [debitRow()],
      coverage: [
        {
          organization_id: 'orgA',
          data: {
            title: 'Billing Statement',
            description: 'Payment transactions from 2026-10-03T10:00:00.000Z to 2026-10-03T10:00:00.000Z',
          },
          created_at: new Date('2026-10-03T10:05:00.000Z'),
        },
      ],
    });

    const result = await generateDailyUsageStatements({ now });

    expect(result).toEqual({ created: [], locked: true });
    expect(createInvoice).not.toHaveBeenCalled();
    // Directory/day-balance scans must not run when there is nothing to invoice.
    expect(seen.some((call) => call.sql.includes('FROM organizations o'))).toBe(false);
  });

  it('skips the insert when a receipt lands between discovery and the locked re-check', async () => {
    // Receipt generators take the same advisory lock, so they can only race
    // the statement pass in the gap where HTML renders outside the lock. The
    // locked re-check must see the racing receipt and skip the bucket; the
    // hourly billing.daily_usage_statements tick re-plans the uncovered
    // remainder on its next run.
    setupClient({
      debits: [debitRow()],
      coverageSequence: [
        [], // discovery: the debit is uncovered
        // locked re-check: a receipt created while HTML was rendering
        [{ organization_id: 'orgA', data: { sourceType: 'transaction', sourceTransactionId: 't1' } }],
      ],
    });

    const result = await generateDailyUsageStatements({ now });

    expect(result).toEqual({ created: [], locked: true });
    expect(createInvoice).not.toHaveBeenCalled();
  });

  it('clamps the lookback window to the configured maximum', async () => {
    const seen = setupClient({ debits: [] });
    await generateDailyUsageStatements({ now, lookbackDays: 500 });
    const debitCall = seen.find((call) => call.sql.includes('FROM payment_transactions pt'));
    expect(debitCall).toBeDefined();
    // cutoff = 2026-10-05T00:00:00Z, max lookback 90 days → since = 2026-07-07T00:00:00Z
    expect(debitCall?.params[0]).toEqual(new Date('2026-07-07T00:00:00.000Z'));
    expect(debitCall?.params[1]).toEqual(new Date('2026-10-05T00:00:00.000Z'));
  });
});

describe('isTransactionReceipted', () => {
  const queryMock = mockedQuery as Mock;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns true when an invoice names the transaction as its source', async () => {
    queryMock.mockResolvedValue({
      rows: [{ data: { sourceType: 'transaction', sourceTransactionId: 't9' } }],
    });
    await expect(isTransactionReceipted('orgA', 't9', new Date())).resolves.toBe(true);
  });

  it('returns true when a daily statement covered the transaction', async () => {
    queryMock.mockResolvedValue({
      rows: [
        {
          data: {
            sourceType: 'daily_usage_statement',
            statementDay: '2026-10-03',
            coveredTransactionIds: ['t1', 't2'],
          },
        },
      ],
    });
    await expect(isTransactionReceipted('orgA', 't2', new Date())).resolves.toBe(true);
  });

  it('returns false when nothing names the transaction', async () => {
    queryMock.mockResolvedValue({
      rows: [{ data: { sourceType: 'daily_usage_statement', coveredTransactionIds: ['other'] } }],
    });
    await expect(isTransactionReceipted('orgA', 't9', new Date())).resolves.toBe(false);
  });

  it('returns true for a legacy marker-less receipt whose window contains the transaction', async () => {
    queryMock.mockResolvedValue({
      rows: [
        {
          data: { description: 'Payment transactions from 2026-09-20T10:00:00.000Z to 2026-09-20T10:00:00.000Z' },
          created_at: new Date('2026-09-20T10:05:00.000Z'),
        },
      ],
    });
    await expect(
      isTransactionReceipted(
        'orgA',
        { id: 't9', createdAt: new Date('2026-09-20T10:00:00.000Z') },
        new Date('2026-09-20T10:00:00.000Z'),
      ),
    ).resolves.toBe(true);
  });
});

describe('findReceiptedTransactionIds', () => {
  const queryMock = mockedQuery as Mock;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('issues no query for empty input', async () => {
    await expect(findReceiptedTransactionIds('orgA', [], new Date())).resolves.toEqual(new Set());
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('returns only the subset of ids an existing statement covers', async () => {
    queryMock.mockResolvedValue({
      rows: [
        {
          data: {
            sourceType: 'daily_usage_statement',
            statementDay: '2026-10-03',
            coveredTransactionIds: ['t1', 't2'],
          },
          created_at: new Date('2026-10-04T00:00:00.000Z'),
        },
      ],
    });

    await expect(
      findReceiptedTransactionIds('orgA', ['t2', 't3'], new Date('2026-10-03T00:00:00.000Z')),
    ).resolves.toEqual(new Set(['t2']));
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it('covers candidates inside a legacy marker-less receipt window, created no later than the receipt', async () => {
    queryMock.mockResolvedValue({
      rows: [
        {
          data: {
            description: 'Payment transactions from 2026-09-01T00:00:00.000Z to 2026-09-30T23:00:00.000Z',
          },
          created_at: new Date('2026-09-30T23:30:00.000Z'),
        },
      ],
    });

    const receipted = await findReceiptedTransactionIds(
      'orgA',
      [
        { id: 'in-window', createdAt: new Date('2026-09-15T12:00:00.000Z') },
        { id: 'before-window', createdAt: new Date('2026-08-31T23:00:00.000Z') },
        { id: 'after-window', createdAt: new Date('2026-10-01T00:00:00.000Z') },
        // In the window but created after the receipt — the receipt cannot
        // have named it.
        { id: 'after-receipt', createdAt: new Date('2026-09-30T23:45:00.000Z') },
      ],
      new Date('2026-09-01T00:00:00.000Z'),
    );

    expect(receipted).toEqual(new Set(['in-window']));
  });

  it('leaves plain-id candidates uncovered when only a legacy marker-less receipt exists', async () => {
    // Known residual gap: without the candidate's createdAt there is nothing
    // to match a marker-less receipt against — its id linkage is unrecoverable.
    queryMock.mockResolvedValue({
      rows: [
        {
          data: { description: 'Payment transactions from 2026-09-01T00:00:00.000Z to 2026-09-30T23:00:00.000Z' },
          created_at: new Date('2026-09-30T23:30:00.000Z'),
        },
      ],
    });

    await expect(
      findReceiptedTransactionIds('orgA', ['t1'], new Date('2026-09-01T00:00:00.000Z')),
    ).resolves.toEqual(new Set());
  });

  it('runs the coverage scan on the caller transaction client when given', async () => {
    const clientQuery = vi.fn().mockResolvedValue({
      rows: [{ data: { sourceTransactionId: 't1' }, created_at: new Date() }],
    });

    await expect(
      findReceiptedTransactionIds(
        'orgA',
        ['t1'],
        new Date('2026-09-01T00:00:00.000Z'),
        { query: clientQuery } as never,
      ),
    ).resolves.toEqual(new Set(['t1']));
    expect(clientQuery).toHaveBeenCalledTimes(1);
    expect(queryMock).not.toHaveBeenCalled();
  });
});
