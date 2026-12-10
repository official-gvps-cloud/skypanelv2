import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const persistCalls: any[] = [];
const upsertCalls: any[] = [];
const deletedLinked: string[] = [];
const feedbackCalls: any[] = [];
let checkRow: any = {
  id: '11111111-1111-4111-8111-111111111111',
  ip_address: '203.0.113.9',
  action_taken: 'blocked',
  fraudlabspro_id: 'FLP-1',
};
let existingDecision: any = null;

vi.mock('../../api/middleware/auth.js', () => ({
  authenticateToken: (_req: any, _res: any, next: any) => {
    _req.user = { id: 'admin-1', organizationId: 'org-1', email: 'admin@example.com', role: 'admin' };
    next();
  },
  requireAdmin: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: async () => ({ rows: [] }),
  transaction: async (fn: (client: { query: typeof vi.fn }) => Promise<unknown>) => {
    const client = {
      query: async (text: string, params?: unknown[]) => {
        if (text.includes('DELETE FROM fraud_ip_decisions')) {
          deletedLinked.push(String(params?.[0]));
          return { rows: [{ ip_address: '203.0.113.9' }] };
        }
        return { rows: [] };
      },
    };
    return fn(client);
  },
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: async () => undefined,
}));

vi.mock('../../api/services/platformSettingsService.js', () => ({
  setPlatformSetting: async () => undefined,
}));

vi.mock('../../api/services/fraudLabsProService.js', () => ({
  FraudLabsProService: {
    getCheckById: async () => checkRow,
    submitFeedback: async (id: string, action: string, note?: string) => {
      feedbackCalls.push({ id, action, note });
      return true;
    },
    getEffectiveSettings: async () => ({ enabled: true }),
  },
  invalidateFraudLabsProSettingsCache: () => undefined,
}));

vi.mock('../../api/services/fraudIpDecisionService.js', () => {
  class TrustedIpConflictError extends Error {
    code = 'trusted_ip_conflict';
    constructor(ip: string) {
      super(`trusted ${ip}`);
      this.name = 'TrustedIpConflictError';
    }
  }
  return {
    TrustedIpConflictError,
    clearFraudIpDecisionCache: () => undefined,
    getActiveFraudIpDecision: async () => existingDecision,
    persistFlpBlock: async (opts: unknown) => {
      persistCalls.push(opts);
      if (existingDecision?.decision === 'trusted') {
        throw new TrustedIpConflictError('203.0.113.9');
      }
      return { id: 'dec-1' };
    },
    upsertAdminFraudIpDecision: async (opts: unknown) => {
      upsertCalls.push(opts);
      return { id: 'dec-1', ...(opts as object), createdAt: new Date(), updatedAt: new Date(), expiresAt: null };
    },
    deleteFraudIpDecision: async () => null,
    getFraudIpDecisionById: async () => null,
    listFraudIpDecisionsPage: async () => ({
      decisions: [],
      total: 0,
      summary: { total: 0, blocked: 0, trusted: 0 },
    }),
  };
});

vi.mock('../../api/lib/ipDetection.js', () => ({
  isValidIP: () => true,
  sanitizeIP: (ip: string) => ip,
}));

vi.mock('../../api/lib/errorHandling.js', () => ({
  sendSafeErrorResponse: (res: any, error: any, status: number, extra: any) => {
    res.status(status).json({ error: extra?.fallbackMessage || error?.message });
  },
}));

import fraudRouter from '../../api/routes/admin/fraud.js';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/fraud-checks', fraudRouter);
  return app;
}

beforeEach(() => {
  persistCalls.length = 0;
  upsertCalls.length = 0;
  deletedLinked.length = 0;
  feedbackCalls.length = 0;
  existingDecision = null;
  checkRow = {
    id: '11111111-1111-4111-8111-111111111111',
    ip_address: '203.0.113.9',
    action_taken: 'blocked',
    fraudlabspro_id: 'FLP-1',
  };
});

describe('POST /api/admin/fraud-checks/:id/review', () => {
  it('Allow removes only the linked FraudLabsPro block and submits APPROVE', async () => {
    const res = await request(buildApp())
      .post(`/api/admin/fraud-checks/${checkRow.id}/review`)
      .send({ action: 'allow', reason: 'False positive' });
    expect(res.status).toBe(200);
    expect(deletedLinked).toEqual([checkRow.id]);
    expect(persistCalls).toHaveLength(0);
    expect(feedbackCalls).toContainEqual({ id: 'FLP-1', action: 'APPROVE', note: 'False positive' });
  });

  it('Block creates a linked FLP block and submits REJECT', async () => {
    const res = await request(buildApp())
      .post(`/api/admin/fraud-checks/${checkRow.id}/review`)
      .send({ action: 'block', reason: 'Confirmed fraud' });
    expect(res.status).toBe(200);
    expect(persistCalls[0]).toMatchObject({
      ipAddress: '203.0.113.9',
      fraudCheckId: checkRow.id,
      reason: 'Confirmed fraud',
    });
    expect(feedbackCalls).toContainEqual({ id: 'FLP-1', action: 'REJECT', note: 'Confirmed fraud' });
  });

  it('Block returns 409 when the IP is already trusted', async () => {
    existingDecision = { decision: 'trusted' };
    const res = await request(buildApp())
      .post(`/api/admin/fraud-checks/${checkRow.id}/review`)
      .send({ action: 'block', reason: 'Confirmed fraud' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('trusted_ip_conflict');
  });

  it('Trust IP writes a manual trusted decision', async () => {
    const res = await request(buildApp())
      .post(`/api/admin/fraud-checks/${checkRow.id}/review`)
      .send({ action: 'trust', reason: 'Office NAT' });
    expect(res.status).toBe(200);
    expect(upsertCalls[0]).toMatchObject({
      ipAddress: '203.0.113.9',
      decision: 'trusted',
      reason: 'Office NAT',
      fraudCheckId: checkRow.id,
    });
    expect(feedbackCalls).toContainEqual({ id: 'FLP-1', action: 'APPROVE', note: 'Office NAT' });
  });
});

describe('POST /api/admin/fraud-checks/ip-decisions', () => {
  it('creates a manual blocked decision', async () => {
    const res = await request(buildApp())
      .post('/api/admin/fraud-checks/ip-decisions')
      .send({ ipAddress: '198.51.100.10', decision: 'blocked', reason: 'abuse' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(upsertCalls[0]).toMatchObject({
      ipAddress: '198.51.100.10',
      decision: 'blocked',
      reason: 'abuse',
    });
  });
});
