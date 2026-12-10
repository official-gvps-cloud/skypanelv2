import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dbCalls: { text: string; params?: unknown[] }[] = [];
const persistCalls: any[] = [];
let activeDecision: { decision: 'trusted' | 'blocked'; reason?: string | null } | null = null;

vi.mock('../../api/lib/database.js', () => ({
  query: async (text: string, params?: unknown[]) => {
    dbCalls.push({ text, params });
    if (text.includes('INSERT INTO fraud_checks')) {
      return { rows: [{ id: 'check-1' }] };
    }
    return { rows: [] };
  },
  transaction: async <T>(_fn: (client: unknown) => Promise<T>) => undefined as unknown as T,
}));

vi.mock('../../api/services/fraudIpDecisionService.js', () => ({
  getActiveFraudIpDecision: async () => activeDecision,
  persistFlpBlock: async (opts: unknown) => {
    persistCalls.push(opts);
    return { id: 'dec-1' };
  },
  evaluateAndEscalate: async () => undefined,
  riskCategoryFromResult: (result: { isVpn?: boolean; isProxy?: boolean; isTor?: boolean }, type: string) => {
    if (type === 'payment') return 'fraud';
    if (result.isVpn) return 'vpn';
    if (result.isProxy) return 'proxy';
    if (result.isTor) return 'tor';
    return 'high_score';
  },
  TrustedIpConflictError: class TrustedIpConflictError extends Error {
    code = 'trusted_ip_conflict';
    constructor(ip: string) {
      super(ip);
      this.name = 'TrustedIpConflictError';
    }
  },
}));

import { FraudLabsProService, invalidateFraudLabsProSettingsCache, parseFlpResponse } from '../../api/services/fraudLabsProService.js';
import { config } from '../../api/config/index.js';
import {
  flpApproveRaw,
  flpHighScoreRaw,
  flpProxyRaw,
  flpTorRaw,
  flpVpnRaw,
  makeFetchMock,
} from '../fixtures/fraudResponses.js';

const ORIGINAL = {
  ENABLED: config.FRAUDLABSPRO_ENABLED,
  KEY: config.FRAUDLABSPRO_API_KEY,
  SCORE: config.FRAUDLABSPRO_REJECT_SCORE,
  VPN: config.FRAUDLABSPRO_REJECT_VPN,
  PROXY: config.FRAUDLABSPRO_REJECT_PROXY,
  TOR: config.FRAUDLABSPRO_REJECT_TOR,
  DISPOSABLE: config.FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL,
};

beforeEach(() => {
  dbCalls.length = 0;
  persistCalls.length = 0;
  activeDecision = null;
  process.env.FRAUDLABSPRO_ENABLED = 'true';
  process.env.FRAUDLABSPRO_API_KEY = 'test-key';
  process.env.FRAUDLABSPRO_REJECT_SCORE = '80';
  process.env.FRAUDLABSPRO_REJECT_VPN = 'true';
  process.env.FRAUDLABSPRO_REJECT_PROXY = 'true';
  process.env.FRAUDLABSPRO_REJECT_TOR = 'true';
  process.env.FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL = 'true';
  invalidateFraudLabsProSettingsCache();
});

afterEach(() => {
  process.env.FRAUDLABSPRO_ENABLED = String(ORIGINAL.ENABLED);
  process.env.FRAUDLABSPRO_API_KEY = ORIGINAL.KEY;
  process.env.FRAUDLABSPRO_REJECT_SCORE = String(ORIGINAL.SCORE);
  process.env.FRAUDLABSPRO_REJECT_VPN = String(ORIGINAL.VPN);
  process.env.FRAUDLABSPRO_REJECT_PROXY = String(ORIGINAL.PROXY);
  process.env.FRAUDLABSPRO_REJECT_TOR = String(ORIGINAL.TOR);
  process.env.FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL = String(ORIGINAL.DISPOSABLE);
  vi.unstubAllGlobals();
});

describe('parseFlpResponse', () => {
  it('reads snake_case and camelCase fields', () => {
    const parsed = parseFlpResponse(flpVpnRaw());
    expect(parsed.fraudlabsproId).toBe('20260621-VPN');
    expect(parsed.isVpn).toBe(true);
    expect(parsed.score).toBe(30);
  });

  it('rejects malformed bodies', () => {
    expect(() => parseFlpResponse(null)).toThrow(/malformed/i);
    expect(() => parseFlpResponse({})).toThrow(/malformed/i);
  });
});

describe('FraudLabsProService.screen — disabled / fail-closed', () => {
  it('returns an allowed pass result when screening is disabled', async () => {
    process.env.FRAUDLABSPRO_ENABLED = 'false';
    process.env.FRAUDLABSPRO_API_KEY = '';
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('allowed');
    expect(result.score).toBe(0);
  });

  it('fails closed on registration when the upstream API throws', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('blocked');
    expect(result.failClosed).toBe(true);
    expect(result.reason).toMatch(/fail-closed/i);
    expect(persistCalls).toHaveLength(0);
  });

  it('fails closed on payment when the upstream API throws', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);
    const result = await FraudLabsProService.screenPayment({
      ip: '1.2.3.4',
      email: 'a@b.com',
      amount: 10,
      currency: 'USD',
      orderId: 'ord-1',
    });
    expect(result.action).toBe('blocked');
    expect(result.failClosed).toBe(true);
    expect(result.reason).toMatch(/fail-closed/i);
  });

  it('fails closed on a non-2xx FraudLabsPro response', async () => {
    vi.stubGlobal('fetch', makeFetchMock({ error: 'quota exceeded' }, { ok: false, status: 500 }));
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('blocked');
    expect(result.failClosed).toBe(true);
  });
});

describe('FraudLabsProService trusted bypass', () => {
  it('does not call FraudLabsPro or insert a check for a trusted IP', async () => {
    activeDecision = { decision: 'trusted' };
    const fetchMock = makeFetchMock(flpVpnRaw());
    vi.stubGlobal('fetch', fetchMock);
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('allowed');
    expect(result.trusted).toBe(true);
    expect(result.skipped).toBe(true);
    expect(fetchMock.lastUrl).toBe('');
    expect(dbCalls.some((call) => call.text.includes('INSERT INTO fraud_checks'))).toBe(false);
  });

  it('rejects an already-blocked IP without calling FraudLabsPro', async () => {
    activeDecision = { decision: 'blocked', reason: 'VPN usage detected' };
    const fetchMock = makeFetchMock(flpApproveRaw());
    vi.stubGlobal('fetch', fetchMock);
    const result = await FraudLabsProService.screenPayment({
      ip: '1.2.3.4',
      amount: 10,
    });
    expect(result.action).toBe('blocked');
    expect(result.skipped).toBe(true);
    expect(fetchMock.lastUrl).toBe('');
  });
});

describe('FraudLabsProService.screenRegistration — policy cascade', () => {
  it('blocks on VPN detection with the expected reason', async () => {
    vi.stubGlobal('fetch', makeFetchMock(flpVpnRaw()));
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('blocked');
    expect(result.reason).toBe('VPN usage detected');
    expect(result.isVpn).toBe(true);
    expect(result.fraudlabsproId).toBe('20260621-VPN');
    expect(result.checkId).toBe('check-1');
    expect(persistCalls).toHaveLength(1);
    expect(persistCalls[0]).toMatchObject({
      ipAddress: '1.2.3.4',
      fraudCheckId: 'check-1',
      riskCategory: 'vpn',
    });
  });

  it('blocks on proxy detection', async () => {
    vi.stubGlobal('fetch', makeFetchMock(flpProxyRaw()));
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('blocked');
    expect(result.reason).toBe('Proxy usage detected');
  });

  it('blocks on TOR detection', async () => {
    vi.stubGlobal('fetch', makeFetchMock(flpTorRaw()));
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('blocked');
    expect(result.reason).toBe('TOR usage detected');
  });

  it('blocks on a high fraud score', async () => {
    vi.stubGlobal('fetch', makeFetchMock(flpHighScoreRaw(95)));
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('blocked');
    expect(result.reason).toMatch(/score 95 exceeds threshold 80/);
  });

  it('flags (does not block) on a mid-band review score', async () => {
    vi.stubGlobal('fetch', makeFetchMock(flpHighScoreRaw(60)));
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('flagged');
    expect(result.status).toBe('review');
    expect(persistCalls).toHaveLength(0);
  });

  it('allows a clean registration', async () => {
    vi.stubGlobal('fetch', makeFetchMock(flpApproveRaw()));
    const result = await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    expect(result.action).toBe('allowed');
    expect(result.status).toBe('approve');
    expect(result.checkId).toBe('check-1');
  });

  it('persists the screen result via recordCheck (DB insert)', async () => {
    vi.stubGlobal('fetch', makeFetchMock(flpVpnRaw()));
    await FraudLabsProService.screenRegistration('1.2.3.4', 'a@b.com');
    const insert = dbCalls.find((c) => c.text.includes('INSERT INTO fraud_checks'));
    expect(insert).toBeTruthy();
    expect(insert!.params).toContain('registration');
    expect(insert!.params).toContain('blocked');
    expect(insert!.params).toContain(true);
  });
});

describe('FraudLabsProService.screenPayment — v2 POST body shape', () => {
  it('posts to the v2 screen endpoint with ip/email/amount and payment_mode=other', async () => {
    const fetchMock = makeFetchMock(flpApproveRaw());
    vi.stubGlobal('fetch', fetchMock);
    await FraudLabsProService.screenPayment({
      ip: '203.0.113.9',
      email: 'pay@example.com',
      amount: 25.5,
      currency: 'USD',
      orderId: 'ORDER-1',
      paymentMode: 'other',
    });
    expect(fetchMock.lastUrl).toBe('https://api.fraudlabspro.com/v2/order/screen');
    expect(fetchMock.lastBody.key).toBe('test-key');
    expect(fetchMock.lastBody.ip).toBe('203.0.113.9');
    expect(fetchMock.lastBody.email).toBe('pay@example.com');
    expect(fetchMock.lastBody.amount).toBe('25.5');
    expect(fetchMock.lastBody.payment_mode).toBe('other');
    expect(fetchMock.lastBody.user_order_id).toBe('ORDER-1');
  });

  it('defaults payment_mode to other when the caller omits it (PayPal rail is retired)', async () => {
    const fetchMock = makeFetchMock(flpApproveRaw());
    vi.stubGlobal('fetch', fetchMock);
    await FraudLabsProService.screenPayment({
      ip: '203.0.113.9',
      email: 'pay@example.com',
      amount: 20,
      currency: 'USD',
    });
    expect(fetchMock.lastBody.payment_mode).toBe('other');
  });

  it('includes card BIN + billing fields when supplied', async () => {
    const fetchMock = makeFetchMock(flpApproveRaw());
    vi.stubGlobal('fetch', fetchMock);
    await FraudLabsProService.screenPayment({
      ip: '203.0.113.9',
      amount: 50,
      card: { bin: '421402' },
      billing: { firstName: 'Test', lastName: 'User', country: 'CA', city: 'Toronto', postcode: 'M5H', address: '1 Main', state: 'ON' },
    });
    expect(fetchMock.lastBody.bin).toBe('421402');
    expect(fetchMock.lastBody.bill_first_name).toBe('Test');
    expect(fetchMock.lastBody.bill_country).toBe('CA');
    expect(fetchMock.lastBody.bill_city).toBe('Toronto');
  });
});

describe('FraudLabsProService.submitFeedback', () => {
  it('posts to the feedback endpoint with id + action', async () => {
    const fetchMock = makeFetchMock({ fraudlabspro_id: 'ack' });
    vi.stubGlobal('fetch', fetchMock);
    const ok = await FraudLabsProService.submitFeedback('20260621-VPN', 'REJECT', 'payment voided');
    expect(ok).toBe(true);
    expect(fetchMock.lastUrl).toBe('https://api.fraudlabspro.com/v2/order/feedback');
    expect(fetchMock.lastBody.id).toBe('20260621-VPN');
  });
});
