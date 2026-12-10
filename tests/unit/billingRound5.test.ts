/**
 * Billing Round 5 — egress deduct+reading atomicity and prorated refunds.
 * (The PayPal refund debit-first suites were removed with the PayPal rail;
 * provider refunds no longer exist — refunds are wallet-credit only.)
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { clientQuery, mockedQuery, mockedTransaction } = vi.hoisted(() => ({
  clientQuery: vi.fn(),
  mockedQuery: vi.fn(),
  mockedTransaction: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: mockedTransaction,
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {
    bootLinodeInstance: vi.fn(),
    shutdownLinodeInstance: vi.fn(),
  },
}));

import {
  deductEgressCreditsAndRecordReading,
  getEgressCreditBalance,
  withEgressVpsBillingLock,
  computeEgressRefundableLimits,
} from '../../api/services/egressCreditService.js';
import { RefundService } from '../../api/services/refundService.js';

const queryMock = mockedQuery as Mock;
const transactionMock = mockedTransaction as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks does not drain mockResolvedValueOnce queues — reset those
  // so leftover responses cannot leak across tests.
  clientQuery.mockReset();
  queryMock.mockReset();
  transactionMock.mockReset();
  transactionMock.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('deductEgressCreditsAndRecordReading atomicity', () => {
  it('runs credit deduct and reading insert on the same client transaction', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [{ credits_gb: '10' }] }) // FOR UPDATE balance
      .mockResolvedValueOnce({ rowCount: 1 }) // UPDATE credits
      .mockResolvedValueOnce({ rowCount: 1 }); // INSERT reading

    const balance = await deductEgressCreditsAndRecordReading({
      organizationId: 'org-1',
      gbToDeduct: 1.5,
      vpsInstanceId: 'vps-1',
      providerInstanceId: 42,
      transferUsedGb: 100,
      deltaGb: 2,
    });

    expect(balance).toBe(8.5);
    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(clientQuery).toHaveBeenCalledTimes(3);

    const sqls = clientQuery.mock.calls.map((c) => String(c[0]));
    expect(sqls[0]).toMatch(/organization_egress_credits.*FOR UPDATE/i);
    expect(sqls[1]).toMatch(/UPDATE organization_egress_credits SET credits_gb/i);
    expect(sqls[2]).toMatch(/INSERT INTO vps_egress_hourly_readings/i);

    // Reading insert uses the deducted GB, not a separate pool query.
    expect(mockedQuery).not.toHaveBeenCalled();
    const readingParams = clientQuery.mock.calls[2][1] as unknown[];
    expect(readingParams[5]).toBe(1.5);
  });

  it('rolls back deduct when reading insert throws (transaction rejects)', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [{ credits_gb: '10' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockRejectedValueOnce(new Error('reading insert failed'));

    await expect(
      deductEgressCreditsAndRecordReading({
        organizationId: 'org-1',
        gbToDeduct: 1,
        vpsInstanceId: 'vps-1',
        providerInstanceId: 42,
        transferUsedGb: 50,
        deltaGb: 1,
      }),
    ).rejects.toThrow(/reading insert failed/i);

    // Single transaction wrapper — caller sees failure; real pg would roll back.
    expect(transactionMock).toHaveBeenCalledTimes(1);
  });
});

describe('egress billing concurrency guards', () => {
  it('serializes VPS cursor work with a transaction advisory lock', async () => {
    clientQuery.mockResolvedValueOnce({ rows: [] });
    await withEgressVpsBillingLock('vps-1', async (client) => {
      await client.query('SELECT 1');
      return true;
    });

    expect(transactionMock).toHaveBeenCalledTimes(1);
    expect(String(clientQuery.mock.calls[0][0])).toMatch(/pg_advisory_xact_lock/i);
  });

  it('initializes a missing organization balance without a unique-key race', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ credits_gb: '0' }] });

    await expect(getEgressCreditBalance('org-1')).resolves.toBe(0);
    expect(String(queryMock.mock.calls[1][0])).toMatch(/ON CONFLICT\s+\(organization_id\)/i);
  });
});

describe('computeEgressRefundableLimits purchased-only', () => {
  it('blocks refunding admin-granted GB after purchased GB was consumed', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [
          {
            purchased_value: '0.50',
            purchased_gb: '100',
            refunded_value: '0',
            refunded_gb: '0',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ consumed_gb: '100' }],
      });

    const limits = await computeEgressRefundableLimits('org-1', 100, 0.005);
    expect(limits.refundableGb).toBe(0);
    expect(limits.maxRefundableUsd).toBe(0);
  });

  it('allows refund only for unconsumed purchased remainder', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [
          {
            purchased_value: '0.50',
            purchased_gb: '100',
            refunded_value: '0',
            refunded_gb: '0',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ consumed_gb: '40' }],
      });

    const limits = await computeEgressRefundableLimits('org-1', 60, 0.005);
    expect(limits.refundableGb).toBe(60);
    expect(limits.maxRefundableUsd).toBeCloseTo(0.3, 6);
  });
});

describe('createProratedVpsRefund column fix', () => {
  it('locks total_amount/billing_period_* and prior refunds via original_billing_cycle_id', async () => {
    const future = new Date(Date.now() + 45 * 60 * 1000).toISOString();
    queryMock.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (
        /CREATE TABLE|DO \$\$|ALTER TABLE|CREATE INDEX/i.test(s)
      ) {
        return { rows: [], rowCount: 0 };
      }
      if (/hourly_rate.*billing_period_end.*last_billed_at/i.test(s) || /FROM vps_billing_cycles c/i.test(s) && /last_billed_at/i.test(s)) {
        return {
          rows: [
            {
              hourly_rate: '0.12',
              billing_period_end: future,
              last_billed_at: future,
            },
          ],
        };
      }
      if (/vi\.created_by/i.test(s)) {
        return {
          rows: [
            {
              organization_id: 'org-1',
              total_amount: '0.12',
              user_id: 'user-1',
            },
          ],
        };
      }
      if (/INSERT INTO refunds/i.test(s)) {
        return { rows: [{ id: 'refund-new', status: 'pending' }] };
      }
      return { rows: [], rowCount: 0 };
    });

    clientQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (/SELECT total_amount, billing_period_start/i.test(s)) {
        return {
          rows: [
            {
              total_amount: '0.12',
              billing_period_start: new Date(Date.now() - 3600_000).toISOString(),
              billing_period_end: future,
            },
          ],
        };
      }
      if (/original_billing_cycle_id/i.test(s) && /SUM\(amount\)/i.test(s)) {
        return { rows: [{ total: '0' }] };
      }
      if (/FROM wallets/i.test(s)) {
        return { rows: [{ id: 'w1', balance: '1.00' }] };
      }
      return { rows: [], rowCount: 1 };
    });

    const refundId = await RefundService.createProratedVpsRefund('cycle-1', 'actor-1');
    expect(refundId).toBe('refund-new');

    const allSql = [
      ...queryMock.mock.calls.map((c) => String(c[0])),
      ...clientQuery.mock.calls.map((c) => String(c[0])),
    ].join('\n');
    expect(allSql).toMatch(/total_amount/i);
    expect(allSql).toMatch(/billing_period_start/i);
    expect(allSql).toMatch(/original_billing_cycle_id/i);
    expect(allSql).not.toMatch(/vps_billing_cycle_id/i);
    expect(allSql).toMatch(/vi\.created_by/i);
  });
});
