import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

const {
  persistFlpBlock,
  upsertAdminFraudIpDecision,
  listFraudIpDecisionsPage,
  getActiveFraudIpDecision,
  clearFraudIpDecisionCache,
  TrustedIpConflictError,
  riskCategoryFromResult,
} = await import('../../api/services/fraudIpDecisionService.js');

function decisionRow(overrides: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  return {
    id: 'dec-1',
    ip_address: '203.0.113.10',
    decision: 'blocked',
    origin: 'fraudlabspro',
    reason: 'VPN usage detected',
    risk_category: 'vpn',
    fraud_check_id: 'check-1',
    created_by: null,
    expires_at: null,
    created_at: now,
    updated_at: now,
    created_by_email: null,
    created_by_name: null,
    ...overrides,
  };
}

beforeEach(() => {
  mockQuery.mockReset();
  clearFraudIpDecisionCache();
});

describe('riskCategoryFromResult', () => {
  it('maps payment screens to fraud and registration signals to vpn/proxy/tor', () => {
    expect(riskCategoryFromResult({ isVpn: true }, 'payment')).toBe('fraud');
    expect(riskCategoryFromResult({ isVpn: true }, 'registration')).toBe('vpn');
    expect(riskCategoryFromResult({ isProxy: true }, 'registration')).toBe('proxy');
    expect(riskCategoryFromResult({}, 'registration')).toBe('high_score');
  });
});

describe('persistFlpBlock', () => {
  it('writes a fraudlabspro block linked to the check id', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [decisionRow()] });
    const decision = await persistFlpBlock({
      ipAddress: '203.0.113.10',
      reason: 'VPN usage detected',
      riskCategory: 'vpn',
      fraudCheckId: 'check-1',
    });
    expect(decision.fraudCheckId).toBe('check-1');
    expect(decision.origin).toBe('fraudlabspro');
    expect(mockQuery.mock.calls[0][1]).toEqual([
      '203.0.113.10',
      'VPN usage detected',
      'vpn',
      'check-1',
      null,
    ]);
  });

  it('refuses to overwrite an existing trusted decision', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(
      persistFlpBlock({
        ipAddress: '203.0.113.10',
        reason: 'VPN usage detected',
        riskCategory: 'vpn',
        fraudCheckId: 'check-1',
      }),
    ).rejects.toBeInstanceOf(TrustedIpConflictError);
  });
});

describe('upsertAdminFraudIpDecision', () => {
  it('can create a trusted decision', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [decisionRow({ decision: 'trusted', origin: 'manual', risk_category: 'manual' })],
    });
    const decision = await upsertAdminFraudIpDecision({
      ipAddress: '203.0.113.10',
      decision: 'trusted',
      reason: 'office',
      createdBy: 'user-1',
    });
    expect(decision.decision).toBe('trusted');
    expect(decision.origin).toBe('manual');
  });
});

describe('getActiveFraudIpDecision cache', () => {
  it('reuses the 30s cache for the same IP', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [decisionRow()] });
    const first = await getActiveFraudIpDecision('203.0.113.10');
    const second = await getActiveFraudIpDecision('203.0.113.10');
    expect(first?.id).toBe('dec-1');
    expect(second?.id).toBe('dec-1');
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe('listFraudIpDecisionsPage', () => {
  it('returns paginated decisions with a global summary', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ total: 3, blocked: 2, trusted: 1 }] })
      .mockResolvedValueOnce({ rows: [{ total: 2 }] })
      .mockResolvedValueOnce({
        rows: [
          decisionRow(),
          decisionRow({ id: 'dec-2', ip_address: '203.0.113.11' }),
        ],
      });

    const page = await listFraudIpDecisionsPage({
      limit: 25,
      offset: 0,
      decision: 'blocked',
    });
    expect(page.decisions).toHaveLength(2);
    expect(page.total).toBe(2);
    expect(page.summary).toEqual({ total: 3, blocked: 2, trusted: 1 });
  });

  it('returns empty data when the table does not exist yet', async () => {
    mockQuery.mockRejectedValueOnce(
      new Error('relation "fraud_ip_decisions" does not exist'),
    );
    const page = await listFraudIpDecisionsPage();
    expect(page.decisions).toEqual([]);
    expect(page.summary.total).toBe(0);
  });
});
