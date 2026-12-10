import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * Integration tests: the customer-facing checkout-options/quote endpoints.
 *
 * CheckoutAdjustments.tsx hides the coupon/tax inputs based on these flags;
 * when the endpoints 404 the component fails open and shows them even if the
 * admin toggles (platform_integrations checkout_coupons / checkout_tax) are
 * off. These tests pin the contract so the routes cannot silently disappear
 * again (they were dropped once during the PayPal → PayRam migration).
 */

let couponsEnabled = true;
let taxEnabled = true;

vi.mock('../../api/services/checkoutAdjustmentsToggle.js', () => ({
  isCheckoutCouponsEnabled: async () => couponsEnabled,
  isCheckoutTaxEnabled: async () => taxEnabled,
}));

const quoteCalls: any[] = [];

// vi.mock factories are hoisted above the class declaration, so the class the
// route's `instanceof` check and the tests throw must come from vi.hoisted.
const { MockOrderPricingError } = vi.hoisted(() => {
  class MockOrderPricingError extends Error {
    statusCode = 400;
    code: string;

    constructor(message: string, code = 'ORDER_PRICING') {
      super(message);
      this.name = 'OrderPricingError';
      this.code = code;
    }
  }
  return { MockOrderPricingError };
});

let quoteResult: () => Record<string, unknown> = () => ({ total: 25 });

vi.mock('../../api/services/orderPricingService.js', () => ({
  OrderPricingError: MockOrderPricingError,
  listEnabledTaxCountries: async () => (taxEnabled ? ['DE', 'NL'] : []),
  parseCheckoutAdjustments: (body: Record<string, unknown> | null | undefined) => ({
    couponCode:
      typeof body?.couponCode === 'string' && body.couponCode.trim()
        ? body.couponCode.trim()
        : null,
    taxCountry:
      typeof body?.taxCountry === 'string' && body.taxCountry.trim()
        ? body.taxCountry.trim()
        : null,
    taxRegion:
      typeof body?.taxRegion === 'string' && body.taxRegion.trim()
        ? body.taxRegion.trim()
        : null,
  }),
  quoteOrderPrice: async (input: any) => {
    quoteCalls.push(input);
    return quoteResult();
  },
}));

vi.mock('../../api/services/payramService.js', () => ({
  isPayramConfigured: () => true,
  createTopupIntent: async () => ({}),
  getLatestIntentForOrg: async () => null,
  getIntentStatusForOrg: async () => null,
  handleWebhookEvent: async () => ({}),
  verifyWebhookSignature: () => false,
}));

vi.mock('../../api/services/fraudLabsProService.js', () => ({
  FraudLabsProService: { screenPayment: async () => ({ action: 'allowed' }) },
  PAYMENT_MODE: { CREDIT_CARD: 'credit_card', PAYPAL: 'paypal', OTHER: 'other' },
}));

vi.mock('../../api/services/userCredentialRevocation.js', () => ({
  revokeUserCredentials: async () => ({ sessionsRevoked: 0, apiKeysDeactivated: 0 }),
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

vi.mock('../../api/lib/database.js', () => ({
  query: async () => ({ rows: [] }),
  transaction: async (fn: (client: unknown) => Promise<unknown>) => fn({ query: async () => ({ rows: [] }) }),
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
  couponsEnabled = true;
  taxEnabled = true;
  quoteCalls.length = 0;
  quoteResult = () => ({ total: 25 });
});

describe('GET /api/payments/checkout-options', () => {
  it('returns the admin toggle state so the checkout UI can hide disabled systems', async () => {
    couponsEnabled = false;
    taxEnabled = false;
    const res = await request(buildApp()).get('/api/payments/checkout-options');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      couponsEnabled: false,
      taxEnabled: false,
      taxCountries: [],
    });
  });

  it('returns enabled flags and the enabled tax countries when both systems are on', async () => {
    const res = await request(buildApp()).get('/api/payments/checkout-options');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      couponsEnabled: true,
      taxEnabled: true,
      taxCountries: ['DE', 'NL'],
    });
  });
});

describe('POST /api/payments/quote', () => {
  it('returns the pricing breakdown for a valid request', async () => {
    const breakdown = { subtotal: 25, couponDiscountAmount: 2.5, taxAmount: 0, total: 22.5 };
    quoteResult = () => breakdown;
    const res = await request(buildApp())
      .post('/api/payments/quote')
      .send({ subtotal: 25, kind: 'hosting', couponCode: 'SAVE10', taxCountry: 'DE' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, breakdown });
    expect(quoteCalls).toHaveLength(1);
    expect(quoteCalls[0]).toEqual({
      organizationId: 'org-1',
      subtotal: 25,
      kind: 'hosting',
      couponCode: 'SAVE10',
      taxCountry: 'DE',
      taxRegion: null,
    });
  });

  it('rejects an invalid body without quoting', async () => {
    const res = await request(buildApp())
      .post('/api/payments/quote')
      .send({ subtotal: -5, kind: 'bogus' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(quoteCalls).toHaveLength(0);
  });

  it('maps OrderPricingError to its status and code', async () => {
    quoteResult = () => {
      throw new MockOrderPricingError('Coupon is expired', 'coupon_invalid');
    };
    const res = await request(buildApp())
      .post('/api/payments/quote')
      .send({ subtotal: 25, kind: 'hosting', couponCode: 'EXPIRED' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      success: false,
      error: 'Coupon is expired',
      code: 'coupon_invalid',
    });
  });
});
