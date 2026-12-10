/**
 * Billing correctness — Round 2
 * Create rollback semantics, egress month-boundary, resume balance accounting,
 * advisory lock client hold pattern.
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
  getDbClient: vi.fn(),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {
    bootLinodeInstance: vi.fn().mockResolvedValue(undefined),
    shutdownLinodeInstance: vi.fn().mockResolvedValue(undefined),
    deleteLinodeInstance: vi.fn().mockResolvedValue(undefined),
    getLinodeInstanceTransfer: vi.fn(),
  },
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../api/services/volumePricingService.js', () => ({
  getVolumePricing: vi.fn().mockResolvedValue({
    is_active: true,
    base_price_per_gb_month: 0.1,
    markup_price_per_gb_month: 0.05,
  }),
  perGbHourlyRate: vi.fn().mockReturnValue(0.000205479),
}));

import { BillingService } from '../../api/services/billingService.js';
import { VolumeBillingService } from '../../api/services/volumeBillingService.js';
import { assertVolumeNotSuspended, ValidationFailure } from '../../api/services/volumeHelpers.js';

const queryMock = mockedQuery as Mock;
const transactionMock = mockedTransaction as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  transactionMock.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('billVPSCreation atomicity', () => {
  it('debits wallet and advances last_billed_at in one transaction', async () => {
    clientQuery
      .mockResolvedValueOnce({
        rows: [{ id: 'w1', balance: '10.00' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ id: 'ptx-1' }] })
      .mockResolvedValueOnce({ rowCount: 1 })
      .mockResolvedValueOnce({ rowCount: 1 });

    // ensureLastBilledColumnExists uses query()
    queryMock.mockResolvedValue({ rows: [{ exists: true }] });

    const ok = await BillingService.billVPSCreation(
      'vps-1',
      'org-1',
      0.05,
      'test-vps',
    );

    expect(ok).toBe(true);
    expect(String(clientQuery.mock.calls[0][0])).toMatch(/FOR UPDATE/i);
    const allSql = clientQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(allSql).toMatch(/FOR UPDATE/i);
    expect(allSql).toMatch(/UPDATE wallets SET balance/i);
    expect(allSql).toMatch(/last_billed_at/i);
    expect(allSql).toMatch(/INSERT INTO vps_billing_cycles/i);
  });

  it('returns false without advancing cursor when underfunded', async () => {
    clientQuery.mockResolvedValueOnce({
      rows: [{ id: 'w1', balance: '0.01' }],
    });
    queryMock.mockResolvedValue({ rows: [{ exists: true }] });

    const ok = await BillingService.billVPSCreation(
      'vps-1',
      'org-1',
      0.05,
      'test-vps',
    );

    expect(ok).toBe(false);
    expect(clientQuery).toHaveBeenCalledTimes(1);
  });
});

describe('resumeSuspendedVPSesForOrg balance accounting', () => {
  it('only resumes as many VPS as the wallet can cover', async () => {
    const { linodeService } = await import('../../api/services/linodeService.js');

    // Resume now runs through the durable provisioning queue: enqueue +
    // inline drain, where the job handler performs the boot. Route the SQL by
    // shape — wallet balance $0.06 covers one $0.05 floor, not two.
    const jobRow = {
      id: 'job-1',
      organization_id: 'org-1',
      provider: 'linode',
      action: 'unsuspend',
      target_type: 'vps_instance',
      target_id: 'v1',
      payload: { vpsInstanceId: 'v1', providerInstanceId: 11, label: 'a' },
      status: 'running',
      attempts: 1,
      max_attempts: 3,
      last_error: null,
      run_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    queryMock.mockImplementation(async (text: string) => {
      const sql = String(text);
      if (sql.includes('SELECT balance FROM wallets')) {
        return { rows: [{ balance: '0.06' }] };
      }
      if (sql.includes("suspended_reason = 'wallet_depleted'")) {
        return {
          rows: [
            { id: 'v1', provider_instance_id: '11', label: 'a', plan_id: 'p' },
            { id: 'v2', provider_instance_id: '22', label: 'b', plan_id: 'p' },
          ],
        };
      }
      if (sql.includes('AS hourly_rate')) {
        return { rows: [{ hourly_rate: '0.05' }] };
      }
      if (sql.includes('INSERT INTO provisioning_jobs')) {
        return { rows: [{ ...jobRow, status: 'pending', attempts: 0 }] };
      }
      if (sql.includes('UPDATE provisioning_jobs')) {
        return { rows: [jobRow] };
      }
      return { rows: [], rowCount: 1 };
    });

    await BillingService.resumeSuspendedVPSesForOrg('org-1');

    expect(linodeService.bootLinodeInstance).toHaveBeenCalledTimes(1);
    expect(linodeService.bootLinodeInstance).toHaveBeenCalledWith(11);
  });
});

describe('volume suspend guards', () => {
  it('assertVolumeNotSuspended throws for suspended volumes', () => {
    expect(() =>
      assertVolumeNotSuspended({
        id: 'vol-1',
        organization_id: 'org-1',
        provider_volume_id: '1',
        label: 'v',
        region: 'us-east',
        size_gb: 10,
        status: 'suspended',
        vps_id: null,
        filesystem_path: null,
        hourly_price: 0.01,
        encryption_enabled: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        last_billed_at: null,
      } as any),
    ).toThrow(ValidationFailure);
  });

  it('resumeSuspendedVolumesForOrg reactivates when funded', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ balance: '5.00' }] })
      .mockResolvedValueOnce({
        rows: [{ id: 'vol-1', label: 'disk', size_gb: 20 }],
      })
      .mockResolvedValueOnce({ rowCount: 1 });

    await VolumeBillingService.resumeSuspendedVolumesForOrg('org-1');

    const updateSql = String(queryMock.mock.calls[2][0]);
    expect(updateSql).toMatch(/status = 'active'/i);
  });
});

describe('egress hourly month-boundary (source contract)', () => {
  it('documents that only negative delta triggers full MTD baseline', async () => {
    // Lightweight contract check: the source no longer keys off calendar month alone.
    const fs = await import('node:fs/promises');
    const src = await fs.readFile(
      new URL('../../api/services/egressHourlyBillingService.ts', import.meta.url),
      'utf8',
    );
    expect(src).toMatch(/rawDelta < 0/);
    expect(src).not.toMatch(/isMonthBoundary \|\| rawDelta < 0/);
  });
});

describe('advisory lock hold pattern (source contract)', () => {
  it('holds one PoolClient for lock and unlock', async () => {
    const fs = await import('node:fs/promises');
    const src = await fs.readFile(
      new URL('../../api/services/automationService.ts', import.meta.url),
      'utf8',
    );
    expect(src).toMatch(/getDbClient\(\)/);
    expect(src).toMatch(/client\.query\(\s*'SELECT pg_try_advisory_lock/);
    expect(src).toMatch(/client\.query\(\s*'SELECT pg_advisory_unlock/);
    expect(src).toMatch(/client\.release\(\)/);
  });
});
