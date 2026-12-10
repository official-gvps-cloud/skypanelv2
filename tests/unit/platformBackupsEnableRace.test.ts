/**
 * Regression test for the backup-enable idempotency fix: a concurrent second
 * request must never double-charge the wallet. The route guards the final
 * flip with `backups_enabled = false` and refunds its own charge when that
 * guard loses the race.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/middleware/auth.js', () => ({
  authenticateToken: (req: any, _res: any, next: () => void) => {
    req.user = { id: 'user-1', organizationId: 'org-1', role: 'user' };
    next();
  },
  requireOrganization: (_req: any, _res: any, next: () => void) => next(),
}));

vi.mock('../../api/middleware/platform.js', () => ({
  requirePlatformEnabledForUsers: (_req: any, _res: any, next: () => void) => next(),
  requirePlatformPermission: () => (_req: any, _res: any, next: () => void) => next(),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {
    enableLinodeBackups: vi.fn(async () => undefined),
    getLinodeInstanceBackups: vi.fn(async () => ({ automatic: [], snapshot: {} })),
    getLinodeInstance: vi.fn(async () => ({ backups: {} })),
  },
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(async () => undefined),
}));

const chargeProratedAddOn = vi.fn(async () => ({ amount: 3, transactionId: 'txn-1', cycleId: 'cycle-1' }));
const refundAdjustmentCycle = vi.fn(async () => ({ refunded: true }));

vi.mock('../../api/services/platformBillingService.js', () => ({
  PlatformBillingService: {
    chargeProratedAddOn: (...args: unknown[]) => chargeProratedAddOn(...args),
    refundAdjustmentCycle: (...args: unknown[]) => refundAdjustmentCycle(...args),
  },
  PlatformBillingPaymentError: class PlatformBillingPaymentError extends Error {},
}));

vi.mock('../../api/services/platformAppService.js', () => ({
  getOrgServer: vi.fn(async () => ({
    id: 'srv-1',
    organization_id: 'org-1',
    label: 'app-1',
    status: 'ready',
    backups_enabled: false,
    provider_instance_id: '999',
  })),
  PlatformAppError: class PlatformAppError extends Error {
    statusCode: number;
    constructor(message: string, statusCode = 400) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

import backupsRouter from '../../api/routes/platform/backups.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/platform', backupsRouter);
  return app;
}

describe('POST /servers/:id/backups/enable — idempotency race guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chargeProratedAddOn.mockResolvedValue({ amount: 3, transactionId: 'txn-1', cycleId: 'cycle-1' });
    refundAdjustmentCycle.mockResolvedValue({ refunded: true });
    // loadBackupPriceMonthly's pricing lookup.
    mockedQuery.mockResolvedValue({ rows: [{ price_monthly: 10 }] });
  });

  it('flips backups_enabled once and returns 200 when the guarded UPDATE wins', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('UPDATE platform_servers SET backups_enabled = true')) {
        return { rows: [{ backups_enabled: true }] };
      }
      return { rows: [{ price_monthly: 10 }] };
    });

    const res = await request(makeApp()).post('/api/platform/servers/srv-1/backups/enable');

    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(true);
    expect(refundAdjustmentCycle).not.toHaveBeenCalled();
  });

  it('refunds its own charge and returns 400 when a concurrent enable already flipped the row', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('UPDATE platform_servers SET backups_enabled = true')) {
        // Zero rows: the guarded WHERE backups_enabled = false matched nothing
        // because a concurrent request already flipped it first.
        return { rows: [] };
      }
      return { rows: [{ price_monthly: 10 }] };
    });

    const res = await request(makeApp()).post('/api/platform/servers/srv-1/backups/enable');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/already enabled/);
    expect(refundAdjustmentCycle).toHaveBeenCalledTimes(1);
    expect(refundAdjustmentCycle).toHaveBeenCalledWith(
      expect.objectContaining({ cycleId: 'cycle-1', organizationId: 'org-1' }),
    );
  });

  it('charges the wallet exactly once even on the race-loss path (no double charge)', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      const s = String(sql);
      if (s.includes('UPDATE platform_servers SET backups_enabled = true')) {
        return { rows: [] };
      }
      return { rows: [{ price_monthly: 10 }] };
    });

    await request(makeApp()).post('/api/platform/servers/srv-1/backups/enable');

    expect(chargeProratedAddOn).toHaveBeenCalledTimes(1);
  });
});
