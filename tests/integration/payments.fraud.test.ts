import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * Integration tests: one FraudLabsPro screen per crypto funding attempt.
 *
 * The create-time screen is the only gate (there is no capture-time re-screen
 * with the retired PayPal rail — PayRam credits arrive via the signed webhook
 * after the checkout session was already screened at create).
 */

const revokeCalls: string[] = [];
let createTopupCalls = 0;
let screenPaymentCalls = 0;
let screenResult: any = { action: 'allowed', score: 5, status: 'approve', fraudlabsproId: 'FLP-OK', checkId: 'check-ok' };
let flaggedPaymentAction: 'deny' | 'suspend' = 'deny';

vi.mock('../../api/services/payramService.js', () => ({
  isPayramConfigured: () => true,
  createTopupIntent: async () => {
    createTopupCalls++;
    return {
      success: true,
      referenceId: 'payram-ref-1',
      checkoutUrl: 'https://payram.example.com/payments?reference_id=payram-ref-1',
      expiresAt: '2026-10-11T00:00:00Z',
    };
  },
  handleWebhookEvent: async () => ({}),
  verifyWebhookSignature: () => false,
  getActiveIntentForOrg: async () => null,
  getIntentStatusForOrg: async () => null,
}));

vi.mock('../../api/services/fraudLabsProService.js', () => ({
  FraudLabsProService: {
    screenPayment: async () => {
      screenPaymentCalls++;
      return screenResult;
    },
    getEffectiveSettings: async () => ({ flaggedPaymentAction }),
    isEnabled: () => true,
  },
  PAYMENT_MODE: { CREDIT_CARD: 'credit_card', PAYPAL: 'paypal', OTHER: 'other' },
}));

vi.mock('../../api/services/userCredentialRevocation.js', () => ({
  revokeUserCredentials: async (userId: string) => {
    revokeCalls.push(userId);
    return { sessionsRevoked: 0, apiKeysDeactivated: 0 };
  },
}));

vi.mock('../../api/services/roles.js', () => ({
  RoleService: { checkPermission: async () => true },
}));

vi.mock('../../api/services/billingService.js', () => ({
  BillingService: { getBillingSummary: async () => ({}) },
}));

vi.mock('../../api/services/walletService.js', () => ({
  getWalletBalance: async () => 0,
  getWalletTransactions: async () => [],
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: async () => undefined,
}));

vi.mock('../../api/middleware/auth.js', () => ({
  authenticateToken: (_req: any, _res: any, next: any) => {
    _req.user = { id: 'user-1', organizationId: 'org-1', email: 'pay@example.com', role: 'member' };
    next();
  },
  requireOrganization: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../../api/middleware/rateLimiting.js', () => ({
  billingMutationRateLimiter: (_req: any, _res: any, next: any) => next(),
  payramWebhookRateLimiter: (_req: any, _res: any, next: any) => next(),
}));

vi.mock('../../api/lib/ipDetection.js', () => ({
  getClientIP: () => ({ ip: '198.51.100.42' }),
}));

const dbCalls: { text: string; params?: unknown[] }[] = [];
vi.mock('../../api/lib/database.js', () => ({
  query: async (text: string, params?: unknown[]) => {
    dbCalls.push({ text, params });
    if (text.includes('SELECT id, email, role, status FROM users')) {
      return { rows: [{ id: 'user-1', email: 'pay@example.com', role: 'member', status: 'active' }] };
    }
    return { rows: [] };
  },
  transaction: async (fn: (client: { query: typeof Function }) => Promise<unknown>) =>
    fn({
      query: async (text: string, params?: unknown[]) => {
        dbCalls.push({ text, params });
        return { rows: [] };
      },
    }),
}));

vi.mock('../../api/config/index.js', () => ({
  config: {
    PAYRAM_BASE_URL: 'https://payram.example.com',
    PAYRAM_API_KEY: 'test-api-key-0123456789',
    PAYRAM_MIN_TOPUP_USD: 5,
    PAYRAM_MAX_TOPUP_USD: 10000,
    PAYRAM_FIRST_TOPUP_MAX_USD: 250,
    CLIENT_URL: 'http://localhost:5173',
    COMPANY_BRAND_NAME: 'TestBrand',
    NODE_ENV: 'test',
  },
  validateConfig: () => {},
}));

vi.mock('../../api/services/volumePricingService.js', () => ({
  getVolumePricingSafe: async () => null,
  customerRates: () => ({ per_gb_month: 0, per_gb_hour: 0 }),
}));

import paymentRouter from '../../api/routes/payments.js';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/payments', paymentRouter);
  return app;
}

beforeEach(() => {
  dbCalls.length = 0;
  revokeCalls.length = 0;
  createTopupCalls = 0;
  screenPaymentCalls = 0;
  screenResult = { action: 'allowed', score: 5, status: 'approve', fraudlabsproId: 'FLP-OK', checkId: 'check-ok' };
  flaggedPaymentAction = 'deny';
});

describe('POST /api/payments/create-payment — one screen per funding attempt', () => {
  it('rejects an already-blocked IP before creating a PayRam checkout', async () => {
    screenResult = { action: 'blocked', reason: 'Access blocked by security policy', skipped: true };
    const res = await request(buildApp())
      .post('/api/payments/create-payment')
      .send({ amount: 25, currency: 'USD', description: 'top-up' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
    expect(createTopupCalls).toBe(0);
  });

  it('blocks when the payment screen rejects, and creates no checkout', async () => {
    screenResult = { action: 'blocked', reason: 'Fraud score 95 exceeds threshold 80', fraudlabsproId: 'FLP-BAD', score: 95, checkId: 'check-bad' };
    const res = await request(buildApp())
      .post('/api/payments/create-payment')
      .send({ amount: 25, currency: 'USD', description: 'top-up' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
    expect(createTopupCalls).toBe(0);
  });

  it('screens exactly once and returns the hosted checkout session', async () => {
    const res = await request(buildApp())
      .post('/api/payments/create-payment')
      .send({ amount: 25, currency: 'USD', description: 'top-up' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.referenceId).toBe('payram-ref-1');
    expect(res.body.checkoutUrl).toMatch(/^https:\/\/payram\.example\.com\//);
    expect(screenPaymentCalls).toBe(1);
    expect(createTopupCalls).toBe(1);
  });

  it('rejects non-USD create-payment currency before creating a checkout', async () => {
    const res = await request(buildApp())
      .post('/api/payments/create-payment')
      .send({ amount: 25, currency: 'EUR', description: 'top-up' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(createTopupCalls).toBe(0);
  });
});

describe('flaggedPaymentAction — deny vs suspend', () => {
  it('create-payment: denies only, does not suspend, when flaggedPaymentAction is "deny" (default)', async () => {
    screenResult = { action: 'flagged', reason: 'Flagged for manual review', fraudlabsproId: 'FLP-REVIEW', score: 60 };
    const res = await request(buildApp())
      .post('/api/payments/create-payment')
      .send({ amount: 25, currency: 'USD', description: 'top-up' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_review');
    expect(revokeCalls).toHaveLength(0);
    expect(dbCalls.some((c) => c.text.includes("SET status = 'suspended'"))).toBe(false);
  });

  it('create-payment: denies AND suspends the account when flaggedPaymentAction is "suspend"', async () => {
    flaggedPaymentAction = 'suspend';
    screenResult = { action: 'flagged', reason: 'Flagged for manual review', fraudlabsproId: 'FLP-REVIEW', score: 60 };
    const res = await request(buildApp())
      .post('/api/payments/create-payment')
      .send({ amount: 25, currency: 'USD', description: 'top-up' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_review');
    expect(revokeCalls).toEqual(['user-1']);
    expect(dbCalls.some((c) => c.text.includes("SET status = 'suspended'"))).toBe(true);
  });
});
