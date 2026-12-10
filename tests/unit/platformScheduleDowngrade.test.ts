/**
 * Regression test: schedulePlanDowngrade must lock, validate, and write the
 * pending_plan_id all on the same transaction client (not the pool-level
 * `query()`), matching chargeProratedAddOn / applyPlanUpgradeNow. Using the
 * pool for the FOR UPDATE lock is a no-op — the lock is released as soon as
 * that single statement completes, so a concurrent request could interleave
 * between the lock and the later write.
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
  logActivity: vi.fn(async () => undefined),
}));

vi.mock('../../api/services/emailService.js', () => ({
  sendPlatformCancelledEmail: vi.fn(async () => undefined),
  sendPlatformRenewalFailedEmail: vi.fn(async () => undefined),
  resolveUserEmailAndName: vi.fn(async () => ({ email: 'owner@example.com', displayName: 'Owner' })),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {},
}));

import { PlatformBillingPaymentError, PlatformBillingService } from '../../api/services/platformBillingService.js';

const queryMock = mockedQuery as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  mockedTransaction.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('PlatformBillingService.schedulePlanDowngrade transaction safety', () => {
  it('runs the row lock, plan lookups, and UPDATE on the same transaction client', async () => {
    clientQuery
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-1',
          organization_id: 'org-1',
          label: 'app-1',
          status: 'ready',
          plan_id: 'plan-current',
          pending_plan_id: null,
          period_end: new Date().toISOString(),
          created_by: 'user-1',
        }],
      })
      .mockResolvedValueOnce({ rows: [{ id: 'plan-current', name: 'Pro', price_monthly: '20.00' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'plan-target', name: 'Starter', price_monthly: '10.00' }] })
      .mockResolvedValueOnce({
        rows: [{
          id: 'srv-1',
          organization_id: 'org-1',
          label: 'app-1',
          status: 'ready',
          plan_id: 'plan-current',
          pending_plan_id: 'plan-target',
          period_end: new Date().toISOString(),
        }],
      });

    const result = await PlatformBillingService.schedulePlanDowngrade({
      serverId: 'srv-1',
      organizationId: 'org-1',
      targetPlanId: 'plan-target',
      actorUserId: 'user-1',
    });

    expect(result.plan.id).toBe('plan-target');
    // The pool-level query() must never be used for any of this work — every
    // statement (lock, lookups, write) has to go through the same client.
    expect(queryMock).not.toHaveBeenCalled();

    const lockSql = String(clientQuery.mock.calls[0][0]);
    expect(lockSql).toMatch(/platform_servers/);
    expect(lockSql).toMatch(/FOR UPDATE/i);

    const updateCall = clientQuery.mock.calls.find((c) => String(c[0]).includes('SET pending_plan_id'));
    expect(updateCall).toBeTruthy();
    expect(String(updateCall![0])).toMatch(/AND organization_id = \$3/);
    expect(updateCall![1]).toEqual(['srv-1', 'plan-target', 'org-1']);
  });

  it('rejects an upgrade (more expensive target) without writing anything', async () => {
    clientQuery.mockResolvedValueOnce({
      rows: [{
        id: 'srv-1',
        organization_id: 'org-1',
        label: 'app-1',
        status: 'ready',
        plan_id: 'plan-current',
        pending_plan_id: null,
      }],
    })
      .mockResolvedValueOnce({ rows: [{ id: 'plan-current', name: 'Starter', price_monthly: '10.00' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'plan-target', name: 'Pro', price_monthly: '20.00' }] });

    await expect(
      PlatformBillingService.schedulePlanDowngrade({
        serverId: 'srv-1',
        organizationId: 'org-1',
        targetPlanId: 'plan-target',
      }),
    ).rejects.toThrow(PlatformBillingPaymentError);

    expect(clientQuery.mock.calls.some((c) => String(c[0]).includes('SET pending_plan_id'))).toBe(false);
  });

  it('propagates a not-found error when the server row disappears', async () => {
    clientQuery.mockResolvedValueOnce({ rows: [] });

    await expect(
      PlatformBillingService.schedulePlanDowngrade({
        serverId: 'srv-missing',
        organizationId: 'org-1',
        targetPlanId: 'plan-target',
      }),
    ).rejects.toThrow(/not found/);
  });
});
