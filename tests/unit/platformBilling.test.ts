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
  logActivity: vi.fn(async () => undefined),
}));

vi.mock('../../api/services/emailService.js', () => ({
  sendPlatformCancelledEmail: vi.fn(async () => undefined),
  sendPlatformRenewalFailedEmail: vi.fn(async () => undefined),
  resolveUserEmailAndName: vi.fn(async () => ({ email: 'owner@example.com', displayName: 'Owner' })),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {
    deleteLinodeInstance: vi.fn(async () => undefined),
    deleteFirewall: vi.fn(async () => undefined),
    getLinodeInstance: vi.fn(async () => ({ id: 1 })),
    suspendLinode: vi.fn(async () => undefined),
    shutdownLinodeInstance: vi.fn(async () => undefined),
    bootLinodeInstance: vi.fn(async () => undefined),
  },
}));

import { PlatformBillingPaymentError, PlatformBillingService } from '../../api/services/platformBillingService.js';
import { sendPlatformRenewalFailedEmail } from '../../api/services/emailService.js';
import { linodeService } from '../../api/services/linodeService.js';

const queryMock = mockedQuery as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  // Vitest 4: clearAllMocks does not drain mockResolvedValueOnce queues.
  clientQuery.mockReset();
  queryMock.mockReset();
  mockedTransaction.mockReset();
  mockedTransaction.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
  // quoteOrderPrice / checkout toggles call query() outside the transaction.
  queryMock.mockResolvedValue({ rows: [] });
});

describe('PlatformBillingService purchase locking', () => {
  it('SELECTs the main wallet FOR UPDATE before debiting a purchase', async () => {
    clientQuery
      .mockResolvedValueOnce({ rows: [] }) // ensureWallet insert
      .mockResolvedValueOnce({
        rows: [{ id: 'plan-1', name: 'Starter', price_monthly: '20.00', is_active: true }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: 'srv-1', label: 'app-1', deploy_type: 'docker' }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: 'wal-1', balance: '50.00' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 'txn-1' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'cycle-1' }] });

    const result = await PlatformBillingService.purchaseServer({
      organizationId: 'org-1',
      userId: 'user-1',
      planId: 'plan-1',
      region: 'us-east',
      deployType: 'docker',
      label: 'app-1',
    });

    expect(result.server.id).toBe('srv-1');
    const lockSql = String(clientQuery.mock.calls[3][0]);
    expect(lockSql).toMatch(/FROM wallets/i);
    expect(lockSql).toMatch(/FOR UPDATE/i);
    const updateSql = String(clientQuery.mock.calls[4][0]);
    expect(updateSql).toMatch(/UPDATE wallets/i);
  });
});

describe('PlatformBillingService cancel', () => {
  it('marks cancel-at-period-end and never credits the wallet', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-1',
          label: 'app-1',
          period_end: new Date().toISOString(),
          cancel_at_period_end: false,
          provider_instance_id: '12345',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-1',
          label: 'app-1',
          period_end: new Date().toISOString(),
          cancel_at_period_end: true,
          provider_instance_id: '12345',
        }],
      });

    await PlatformBillingService.cancelAtPeriodEnd('srv-1', 'org-1', 'user-1');

    const sqlJoined = queryMock.mock.calls.map((c) => String(c[0])).join('\n');
    expect(sqlJoined).toMatch(/cancel_at_period_end = true/i);
    expect(sqlJoined).not.toMatch(/DELETE FROM platform_servers/i);
    expect(sqlJoined).not.toMatch(/UPDATE wallets/i);
    expect(sqlJoined).not.toMatch(/wallet_credit/i);
    expect(sqlJoined).not.toMatch(/INSERT INTO wallets/i);
  });

  it('marks cancel-at-period-end even when no Linode exists yet and never deletes the paid row', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-fail',
          label: 'app-fail',
          organization_id: 'org-1',
          provider_instance_id: null,
          vps_instance_id: null,
          cancel_at_period_end: false,
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-fail',
          label: 'app-fail',
          organization_id: 'org-1',
          provider_instance_id: null,
          cancel_at_period_end: true,
        }],
      });

    const result = await PlatformBillingService.cancelAtPeriodEnd('srv-fail', 'org-1', 'user-1');

    expect(result.deleted).toBeUndefined();
    expect(result.cancel_at_period_end).toBe(true);
    const sqlJoined = queryMock.mock.calls.map((c) => String(c[0])).join('\n');
    expect(sqlJoined).toMatch(/cancel_at_period_end = true/i);
    expect(sqlJoined).not.toMatch(/DELETE FROM platform_servers/i);
    expect(sqlJoined).not.toMatch(/DELETE FROM vps_instances/i);
    expect(sqlJoined).not.toMatch(/UPDATE wallets/i);
    expect(sqlJoined).not.toMatch(/wallet_credit/i);
  });

  it('marks destroyed when the Linode is already gone (404) and never credits the wallet', async () => {
    const missing = Object.assign(new Error('404 Not Found'), { status: 404 });
    (linodeService.deleteLinodeInstance as Mock).mockRejectedValueOnce(missing);
    queryMock.mockResolvedValue({ rows: [] });

    await PlatformBillingService.destroyServerRecord({
      id: 'srv-gone',
      label: 'app-server',
      organization_id: 'org-1',
      provider_instance_id: '102750175',
      vps_instance_id: null,
      created_by: 'user-1',
    });

    expect(linodeService.deleteLinodeInstance).toHaveBeenCalledWith(102750175);
    const sqlJoined = queryMock.mock.calls.map((c) => String(c[0])).join('\n');
    expect(sqlJoined).toMatch(/status = 'destroyed'/);
    expect(sqlJoined).toMatch(/platform_apps SET status = 'deleted'/);
    expect(sqlJoined).toMatch(/DELETE FROM platform_app_domains/);
    expect(sqlJoined).toMatch(/UPDATE platform_jobs/);
    expect(sqlJoined).toMatch(/status = 'cancelled'/);
    expect(sqlJoined).not.toMatch(/UPDATE wallets/i);
    expect(sqlJoined).not.toMatch(/wallet_credit/i);
    expect(sqlJoined).not.toMatch(/DELETE FROM platform_servers/i);
    expect(sqlJoined).not.toMatch(/DELETE FROM vps_instances/i);
  });

  it('deletes the attached Cloud Firewall before the Linode and still soft-destroys the row', async () => {
    queryMock.mockResolvedValue({ rows: [] });

    await PlatformBillingService.destroyServerRecord({
      id: 'srv-fw',
      label: 'app-server',
      organization_id: 'org-1',
      provider_instance_id: '102750175',
      firewall_id: '8899',
      vps_instance_id: null,
      created_by: 'user-1',
    });

    expect(linodeService.deleteFirewall).toHaveBeenCalledWith(8899);
    expect(linodeService.deleteLinodeInstance).toHaveBeenCalledWith(102750175);
    const firewallOrder = (linodeService.deleteFirewall as Mock).mock.invocationCallOrder[0];
    const linodeOrder = (linodeService.deleteLinodeInstance as Mock).mock.invocationCallOrder[0];
    expect(firewallOrder).toBeLessThan(linodeOrder);
    const sqlJoined = queryMock.mock.calls.map((c) => String(c[0])).join('\n');
    expect(sqlJoined).toMatch(/firewall_id = NULL/);
    expect(sqlJoined).toMatch(/status = 'destroyed'/);
    expect(sqlJoined).not.toMatch(/DELETE FROM platform_servers/i);
    expect(sqlJoined).not.toMatch(/DELETE FROM vps_instances/i);
  });

  it('still marks destroyed when firewall delete fails and Linode is already gone', async () => {
    (linodeService.deleteFirewall as Mock).mockRejectedValueOnce(new Error('firewall busy'));
    const missing = Object.assign(new Error('404 Not Found'), { status: 404 });
    (linodeService.deleteLinodeInstance as Mock).mockRejectedValueOnce(missing);
    queryMock.mockResolvedValue({ rows: [] });

    await PlatformBillingService.destroyServerRecord({
      id: 'srv-fw-fail',
      label: 'app-server',
      organization_id: 'org-1',
      provider_instance_id: '55',
      firewall_id: 12,
      vps_instance_id: null,
      created_by: 'user-1',
    });

    const sqlJoined = queryMock.mock.calls.map((c) => String(c[0])).join('\n');
    expect(sqlJoined).toMatch(/status = 'destroyed'/);
  });
});

describe('PlatformBillingService creditUnfulfilledPurchase', () => {
  it('credits the wallet and destroys the row when no Linode exists', async () => {
    const server = {
      id: 'srv-1',
      organization_id: 'org-1',
      plan_id: 'plan-1',
      label: 'app-1',
      status: 'provisioning',
      provider_instance_id: null,
      created_by: 'user-1',
    };
    clientQuery
      .mockResolvedValueOnce({ rows: [server] })
      .mockResolvedValueOnce({ rows: [{ id: 'cyc-1', amount: '20.00', status: 'paid' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'wal-1', balance: '5.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 'txn-credit' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await PlatformBillingService.creditUnfulfilledPurchase({
      serverId: 'srv-1',
      organizationId: 'org-1',
      reason: 'Linode create failed',
      actorUserId: 'user-1',
    });

    expect(result.credited).toBe(true);
    const sqlJoined = clientQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(sqlJoined).toMatch(/FOR UPDATE/i);
    expect(sqlJoined).toMatch(/wallet_credit/);
    expect(sqlJoined).toMatch(/status = 'cancelled'/);
    expect(sqlJoined).toMatch(/status = 'destroyed'/);
    expect(sqlJoined).not.toMatch(/DELETE FROM platform_servers/i);
  });

  it('does not credit when a Linode id already exists', async () => {
    clientQuery.mockResolvedValueOnce({
      rows: [{
        id: 'srv-1',
        organization_id: 'org-1',
        status: 'degraded',
        provider_instance_id: '999',
      }],
    });

    const result = await PlatformBillingService.creditUnfulfilledPurchase({
      serverId: 'srv-1',
      organizationId: 'org-1',
      reason: 'later failure',
    });

    expect(result.credited).toBe(false);
    expect(clientQuery.mock.calls.some((c) => String(c[0]).includes('wallet_credit'))).toBe(false);
  });

  it('does not double-credit after the initial cycle is already cancelled', async () => {
    const server = {
      id: 'srv-1',
      organization_id: 'org-1',
      status: 'provisioning',
      provider_instance_id: null,
      created_by: 'user-1',
    };
    clientQuery
      .mockResolvedValueOnce({ rows: [server] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await PlatformBillingService.creditUnfulfilledPurchase({
      serverId: 'srv-1',
      reason: 'watchdog retry',
    });

    expect(result.credited).toBe(false);
    expect(clientQuery.mock.calls.some((c) => String(c[0]).includes('wallet_credit'))).toBe(false);
  });
});

describe('PlatformBillingService renewal failure', () => {
  it('writes one failed cycle with the real plan name and emails once', async () => {
    const server = {
      id: 'srv-1',
      organization_id: 'org-1',
      plan_id: 'plan-1',
      label: 'app-1',
      status: 'ready',
      period_end: new Date().toISOString(),
      cancel_at_period_end: false,
      created_by: 'user-1',
      provider_instance_id: '99',
    };
    mockedTransaction.mockRejectedValue(
      new PlatformBillingPaymentError('Insufficient wallet balance'),
    );
    let failedLookups = 0;
    queryMock.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('cancel_at_period_end = true')) return { rows: [] };
      if (s.includes('period_end <= now()')) return { rows: [server] };
      if (s.includes("status = 'failed'")) {
        failedLookups += 1;
        return { rows: failedLookups === 1 ? [] : [{ id: 'cyc-fail' }] };
      }
      if (s.includes('FROM platform_plans')) return { rows: [{ name: 'Starter' }] };
      if (s.includes('INSERT INTO platform_billing_cycles')) return { rows: [{ id: 'cyc-1' }] };
      return { rows: [] };
    });

    await PlatformBillingService.runMonthlyBilling('test');
    await PlatformBillingService.runMonthlyBilling('test');

    const inserts = queryMock.mock.calls.filter((c) => String(c[0]).includes('INSERT INTO platform_billing_cycles'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1][1]).toBe('Starter');
    expect(sendPlatformRenewalFailedEmail).toHaveBeenCalledTimes(1);
  });
});

describe('PlatformBillingService renewal lock', () => {
  it('SELECTs platform_servers FOR UPDATE and skips debit when the period is no longer due', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const listed = {
      id: 'srv-1',
      organization_id: 'org-1',
      plan_id: 'plan-1',
      status: 'ready',
      period_end: past,
      cancel_at_period_end: false,
    };
    queryMock.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('period_end <= now()')) return { rows: [listed] };
      if (s.includes("cancel_at_period_end = true")) return { rows: [] };
      return { rows: [] };
    });
    clientQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ...listed, period_end: future }] });

    await PlatformBillingService.runMonthlyBilling('test');

    expect(String(clientQuery.mock.calls[1][0])).toMatch(/FROM platform_servers WHERE id = \$1 FOR UPDATE/);
    expect(clientQuery.mock.calls.some((c) => String(c[0]).includes('FROM wallets') && String(c[0]).includes('FOR UPDATE'))).toBe(false);
  });

  it('debits only after locking the server row when the period is still due', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const listed = {
      id: 'srv-1',
      organization_id: 'org-1',
      plan_id: 'plan-1',
      label: 'app-1',
      status: 'ready',
      period_end: past,
      cancel_at_period_end: false,
      provider_instance_id: '99',
    };
    queryMock.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('period_end <= now()')) return { rows: [listed] };
      if (s.includes("cancel_at_period_end = true")) return { rows: [] };
      return { rows: [] };
    });
    clientQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [listed] })
      .mockResolvedValueOnce({ rows: [{ id: 'plan-1', name: 'Starter', price_monthly: '20.00' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'wal-1', balance: '50.00' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 'txn-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    await PlatformBillingService.runMonthlyBilling('test');

    expect(String(clientQuery.mock.calls[1][0])).toMatch(/FROM platform_servers WHERE id = \$1 FOR UPDATE/);
    const walletLock = clientQuery.mock.calls.find((c) => String(c[0]).includes('FROM wallets') && String(c[0]).includes('FOR UPDATE'));
    expect(walletLock).toBeTruthy();
  });
});

describe('PlatformBillingService chargeProratedAddOn', () => {
  it('inserts a paid adjustment cycle for a mid-period backup enable', async () => {
    const periodStart = new Date('2026-08-01T00:00:00Z');
    const periodEnd = new Date('2026-09-01T00:00:00Z');
    const now = new Date('2026-08-16T12:00:00Z');
    vi.useFakeTimers();
    vi.setSystemTime(now);
    try {
      clientQuery
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({
          rows: [{
            id: 'srv-1',
            organization_id: 'org-1',
            plan_id: 'plan-1',
            plan_name: 'Starter',
            period_start: periodStart,
            period_end: periodEnd,
          }],
        })
        .mockResolvedValueOnce({ rows: [{ id: 'wal-1', balance: '50.00' }] })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ id: 'txn-1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'cycle-adj-1' }] });

      const result = await PlatformBillingService.chargeProratedAddOn({
        serverId: 'srv-1',
        organizationId: 'org-1',
        monthlyPrice: 6,
        description: 'App Platform backups enable: app-1',
        kind: 'backups_enable',
        actorUserId: 'user-1',
      });

      expect(result.cycleId).toBe('cycle-adj-1');
      expect(result.amount).toBe(3);
      const insert = clientQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO platform_billing_cycles'));
      expect(insert).toBeTruthy();
      expect(String(insert![0])).toMatch(/'adjustment'/);
      expect(insert![1][4]).toEqual(periodStart);
    } finally {
      vi.useRealTimers();
    }
  });
});
