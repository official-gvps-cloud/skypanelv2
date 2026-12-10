/**
 * Billing correctness — egress persistProjection safety and retry cycles.
 * (The PayPal finalize idempotency suites lived here until the PayPal rail
 * was removed; the PayRam equivalents — credit exactly-once via credited_at,
 * unique-index reconciliation, under/overpay crediting — live in
 * tests/unit/payramWebhook.test.ts.)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { clientQuery, mockedQuery, mockedTransaction } = vi.hoisted(() => ({
  clientQuery: vi.fn(),
  mockedQuery: vi.fn(),
  mockedTransaction: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
}));

import { EgressBillingService } from '../../api/services/egressBillingService.js';

beforeEach(() => {
  vi.clearAllMocks();
  mockedTransaction.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('EgressBillingService.persistProjection safety', () => {
  const persist = (
    EgressBillingService as unknown as {
      persistProjection: (
        billingMonth: string,
        pools: unknown[],
      ) => Promise<void>;
    }
  ).persistProjection.bind(EgressBillingService);

  it('deletes only preview/pending cycles, never billed', async () => {
    clientQuery.mockReset();
    clientQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // monthly projection advisory lock
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rows: [] });

    await persist('2026-07-01', []);

    const deleteCyclesSql = String(clientQuery.mock.calls[2][0]);
    expect(deleteCyclesSql).toMatch(/DELETE FROM organization_egress_billing_cycles/i);
    expect(deleteCyclesSql).toMatch(/status IN \('preview', 'pending'\)/);
    expect(deleteCyclesSql).not.toMatch(
      /DELETE FROM organization_egress_billing_cycles\s+WHERE billing_month = \$1\s*$/,
    );
  });

  it('skips inserting preview for org+pool that already has billed/failed', async () => {
    const pool = {
      poolId: 'pool-1',
      poolScope: 'global',
      regionId: null,
      finalPricePerGb: 0.005,
      accountUsageGb: 0,
      accountQuotaGb: 0,
      accountBillableGb: 0,
      billingEnabled: true,
      items: [
        {
          organizationId: 'org-billed',
          organizationName: 'Billed Org',
          vpsInstanceId: null,
          providerInstanceId: '1',
          label: 'vps',
          regionId: null,
          measuredUsageGb: 10,
          usageShare: 1,
          allocatedPoolQuotaGb: 0,
          allocatedBillableGb: 10,
          unitPricePerGb: 0.005,
          amount: 0.05,
        },
      ],
    };

    clientQuery.mockReset();
    clientQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // monthly projection advisory lock
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({ rowCount: 0 })
      .mockResolvedValueOnce({
        rows: [{ organization_id: 'org-billed', pool_id: 'pool-1' }],
      });

    await persist('2026-07-01', [pool]);

    const terminalSelectSql = String(clientQuery.mock.calls[3][0]);
    expect(terminalSelectSql).toMatch(/status IN \('billed', 'failed', 'void'\)/);

    const allSql = clientQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(allSql).not.toMatch(/INSERT INTO organization_egress_billing_cycles/i);
  });

  it('skips inserting preview for org+pool that already has a void cycle', async () => {
    const pool = {
      poolId: 'global',
      poolScope: 'global',
      regionId: null,
      finalPricePerGb: 0.005,
      accountUsageGb: 0,
      accountQuotaGb: 0,
      accountBillableGb: 0,
      billingEnabled: true,
      items: [
        {
          organizationId: 'ee5c1b93-d673-423c-adaa-6ad566fc3303',
          organizationName: 'Voided Org',
          vpsInstanceId: null,
          providerInstanceId: '101476289',
          label: 'deleted-vps',
          regionId: null,
          measuredUsageGb: 50,
          usageShare: 1,
          allocatedPoolQuotaGb: 0,
          allocatedBillableGb: 50,
          unitPricePerGb: 0.005,
          amount: 0.25,
        },
      ],
    };

    clientQuery.mockReset();
    clientQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // advisory lock
      .mockResolvedValueOnce({ rowCount: 0 }) // delete allocations
      .mockResolvedValueOnce({ rowCount: 0 }) // delete preview/pending cycles
      .mockResolvedValueOnce({
        // Remaining void cycle from hourly-credit coverage still owns the unique key
        rows: [
          {
            organization_id: 'ee5c1b93-d673-423c-adaa-6ad566fc3303',
            pool_id: 'global',
          },
        ],
      });

    await persist('2026-07-01', [pool]);

    const allSql = clientQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(allSql).toMatch(/status IN \('billed', 'failed', 'void'\)/);
    expect(allSql).not.toMatch(/INSERT INTO organization_egress_billing_cycles/i);
  });

  it('uses ON CONFLICT DO NOTHING so duplicate unique keys cannot crash persistProjection', async () => {
    const pool = {
      poolId: 'global',
      poolScope: 'global',
      regionId: null,
      finalPricePerGb: 0.005,
      accountUsageGb: 0,
      accountQuotaGb: 0,
      accountBillableGb: 0,
      billingEnabled: true,
      items: [
        {
          organizationId: 'org-new',
          organizationName: 'New Org',
          vpsInstanceId: null,
          providerInstanceId: '1',
          label: 'vps',
          regionId: null,
          measuredUsageGb: 1,
          usageShare: 1,
          allocatedPoolQuotaGb: 0,
          allocatedBillableGb: 1,
          unitPricePerGb: 0.005,
          amount: 0.005,
        },
      ],
    };

    clientQuery.mockReset();
    clientQuery
      .mockResolvedValueOnce({ rowCount: 0 }) // advisory lock
      .mockResolvedValueOnce({ rowCount: 0 }) // delete allocations
      .mockResolvedValueOnce({ rowCount: 0 }) // delete preview/pending
      .mockResolvedValueOnce({ rows: [] }) // no terminal keys
      .mockResolvedValueOnce({ rows: [] }) // INSERT ... ON CONFLICT DO NOTHING (no returning id)
      ;

    await persist('2026-07-01', [pool]);

    const insertSql = String(
      clientQuery.mock.calls.find((c) =>
        /INSERT INTO organization_egress_billing_cycles/i.test(String(c[0])),
      )?.[0] ?? '',
    );
    expect(insertSql).toMatch(/ON CONFLICT \(billing_month, pool_id, organization_id\) DO NOTHING/i);
    // No allocation insert when cycle insert returned no id
    expect(
      clientQuery.mock.calls.some((c) =>
        /INSERT INTO organization_egress_billing_allocations/i.test(String(c[0])),
      ),
    ).toBe(false);
  });
});

describe('EgressBillingService.retryFailedCycles', () => {
  it('resets only failed cycles to preview for the given month/org', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [{ id: 'cycle-failed-1' }, { id: 'cycle-failed-2' }],
    });

    const result = await EgressBillingService.retryFailedCycles({
      month: '2026-07',
      organizationId: 'org-1',
      poolId: 'global',
    });

    expect(result.resetCount).toBe(2);
    expect(result.cycleIds).toEqual(['cycle-failed-1', 'cycle-failed-2']);

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toMatch(/status = 'preview'/i);
    expect(sql).toMatch(/status = 'failed'/i);
    expect(sql).toMatch(/organization_id/i);
    expect(sql).toMatch(/pool_id/i);
    expect(mockedQuery.mock.calls[0][1]).toEqual(
      expect.arrayContaining(['2026-07-01', 'org-1', 'global']),
    );
  });
});
