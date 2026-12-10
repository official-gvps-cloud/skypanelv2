/**
 * Billing correctness — Round 4 leftovers
 * Egress purchase purpose gating, sticky suspended, prorated VPS refund SQL.
 * (The PayPal invoice-parse and egress-finalize suites were removed with the
 * PayPal rail — PayRam equivalents live in tests/unit/payramWebhook.test.ts.)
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

vi.mock('../../api/config/index.js', () => ({
  config: {
    STARTUP_SIDE_EFFECTS_ENABLED: false,
    CLIENT_URL: 'http://localhost:5173',
    COMPANY_BRAND_NAME: 'Test',
  },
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

import { purchaseEgressCredits } from '../../api/services/egressCreditService.js';
import { RefundService } from '../../api/services/refundService.js';
import { normalizeProviderStatus } from '../../api/routes/vps/shared/types.js';
import { getSuspendedPowerBlock } from '../../api/routes/vps/shared/utils.js';

const queryMock = mockedQuery as Mock;
const transactionMock = mockedTransaction as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  transactionMock.mockImplementation(
    async (fn: (client: { query: typeof clientQuery }) => Promise<unknown>) =>
      fn({ query: clientQuery }),
  );
});

describe('purchaseEgressCredits metadata gate', () => {
  it('rejects completed wallet deposits without egress purpose', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{ value: [{ id: '100gb', gb: 100, price: 5 }] }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            amount: '5.00',
            currency: 'USD',
            status: 'completed',
            credited_at: '2026-07-31T00:00:00Z',
            metadata: { wallet_type: 'main', purpose: 'wallet' },
          },
        ],
      });

    await expect(
      purchaseEgressCredits('org-1', '100gb', 'ptx-wallet-1', 'user-1'),
    ).rejects.toThrow(/not created for an egress credit pack/i);
  });

  it('rejects pack id mismatch on egress-purpose payment', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{ value: [{ id: '100gb', gb: 100, price: 5 }] }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            amount: '5.00',
            currency: 'USD',
            status: 'completed',
            credited_at: '2026-07-31T00:00:00Z',
            metadata: {
              purpose: 'egress_credits',
              egress_pack_id: '1tb',
            },
          },
        ],
      });

    await expect(
      purchaseEgressCredits('org-1', '100gb', 'ptx-egress-1', 'user-1'),
    ).rejects.toThrow(/does not match requested pack/i);
  });
});

describe('normalizeProviderStatus sticky suspended', () => {
  it('keeps suspended when provider reports running', () => {
    expect(normalizeProviderStatus('running', 'suspended')).toBe('suspended');
    expect(normalizeProviderStatus('offline', 'suspended')).toBe('suspended');
    expect(normalizeProviderStatus('running', 'migrating')).toBe('migrating');
    expect(normalizeProviderStatus('running', 'provisioning')).toBe('running');
  });
});

describe('getSuspendedPowerBlock', () => {
  it('blocks wallet_depleted when balance below floor', async () => {
    queryMock.mockResolvedValueOnce({ rows: [{ balance: '0.01' }] });
    // BillingService.getVPSHourlyRate uses query
    queryMock.mockResolvedValueOnce({ rows: [{ hourly_rate: '0.05' }] });

    const block = await getSuspendedPowerBlock({
      id: 'vps-1',
      status: 'suspended',
      suspended_reason: 'wallet_depleted',
      organization_id: 'org-1',
    });

    expect(block).not.toBeNull();
    expect(block?.status).toBe(402);
    expect(block?.body.code).toBe('WALLET_DEPLETED');
  });

  it('allows non-suspended instances', async () => {
    const block = await getSuspendedPowerBlock({
      id: 'vps-1',
      status: 'running',
      suspended_reason: null,
      organization_id: 'org-1',
    });
    expect(block).toBeNull();
  });
});

describe('calculateProratedVpsRefund', () => {
  it('joins vps_instances.last_billed_at and refunds prepaid remainder', async () => {
    const future = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    queryMock.mockResolvedValueOnce({
      rows: [
        {
          hourly_rate: '0.10',
          billing_period_end: future,
          last_billed_at: future,
        },
      ],
    });

    const amount = await RefundService.calculateProratedVpsRefund('cycle-1');
    expect(amount).toBeGreaterThan(0);
    expect(amount).toBeLessThanOrEqual(0.1);

    const sql = String(queryMock.mock.calls[0][0]);
    expect(sql).toMatch(/JOIN vps_instances/i);
    expect(sql).toMatch(/last_billed_at/i);
    expect(sql).not.toMatch(/FROM vps_billing_cycles WHERE id/i);
  });

  it('returns 0 when cursor is in the past', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [
        {
          hourly_rate: '0.10',
          billing_period_end: '2020-01-01T00:00:00Z',
          last_billed_at: '2020-01-01T00:00:00Z',
        },
      ],
    });
    const amount = await RefundService.calculateProratedVpsRefund('cycle-2');
    expect(amount).toBe(0);
  });
});
