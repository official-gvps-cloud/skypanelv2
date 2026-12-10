import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

// Mock the dependencies the gate touches on every request.
let blockedIp = false;
let blockedReason: string | null = null;
let trustedIp = false;
let detectedIp = '203.0.113.9';

vi.mock('../../api/lib/ipDetection.js', () => ({
  getClientIP: () => ({ ip: detectedIp }),
  sanitizeIP: (ip: string) => ip,
  isValidIP: () => true,
}));

vi.mock('../../api/services/fraudIpDecisionService.js', () => ({
  getActiveFraudIpDecision: async () => {
    if (trustedIp) {
      return {
        id: 't1',
        ipAddress: detectedIp,
        decision: 'trusted',
        origin: 'manual',
        reason: 'office',
        riskCategory: 'manual',
        fraudCheckId: null,
        createdBy: null,
        expiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    }
    if (blockedIp) {
      return {
        id: 'b1',
        ipAddress: detectedIp,
        decision: 'blocked',
        origin: 'fraudlabspro',
        reason: blockedReason,
        riskCategory: 'vpn',
        fraudCheckId: 'check-1',
        createdBy: null,
        expiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    }
    return null;
  },
}));

import { fraudGate } from '../../api/middleware/fraudGate.js';

function buildApp() {
  const app = express();
  app.use(fraudGate);
  // A reachable handler the gate forwards unblocked/allowlisted requests to.
  app.get('/api/dashboard', (_req, res) => res.status(200).json({ ok: true }));
  app.get('/api/health', (_req, res) => res.status(200).json({ ok: true }));
  app.get('/api/theme', (_req, res) => res.status(200).json({ theme: { presetId: 'default' } }));
  app.get('/api/auth/login', (_req, res) => res.status(200).json({ ok: true }));
  app.get('/api/contact/config', (_req, res) => res.status(200).json({ ok: true }));
  app.get('/api/pricing/fx', (_req, res) => res.status(200).json({ ok: true }));
  app.post('/api/contact', (_req, res) => res.status(200).json({ ok: true }));
  app.get('/api/platform/agent/bootstrap.sh', (_req, res) => res.status(200).send('#!/bin/sh'));
  app.get('/api/platform/agent/bundle.js', (_req, res) => res.status(200).send('export {}'));
  app.get('/api/platform/agent/unit', (_req, res) => res.status(200).send('[Unit]'));
  app.post('/api/platform/agent/enroll', (_req, res) => res.status(200).json({ ok: true }));
  app.get('/api/platform/servers', (_req, res) => res.status(200).json({ servers: [] }));
  app.get('/dashboard', (_req, res) => res.status(200).send('<html>dashboard</html>'));
  app.get('/login', (_req, res) => res.status(200).send('<html>login</html>'));
  app.get('/blocked', (_req, res) => res.status(200).send('<html>blocked</html>'));
  app.get('/theme-init.js', (_req, res) => res.status(200).type('js').send('/* theme */'));
  app.get('/assets/index-abc123.js', (_req, res) => res.status(200).type('js').send('/* chunk */'));
  app.get('/src/main.tsx', (_req, res) => res.status(200).type('js').send('/* vite */'));
  app.get('/api/support/guest/aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899', (_req, res) =>
    res.status(200).json({ ticket: { id: 't1' } }),
  );
  app.post('/api/support/guest/aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899/replies', (_req, res) =>
    res.status(201).json({ reply: { id: 'r1' } }),
  );
  app.get('/support/guest/aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899', (_req, res) =>
    res.status(200).send('<html>guest ticket</html>'),
  );
  return app;
}

beforeEach(() => {
  blockedIp = false;
  blockedReason = null;
  trustedIp = false;
  detectedIp = '203.0.113.9';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fraudGate — blocked IP behavior', () => {
  it('returns 403 JSON {code:fraud_blocked} for an API client (Accept: json)', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get('/api/dashboard')
      .set('Accept', 'application/json');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
    expect(res.body.reason).toBe('VPN usage detected');
  });

  it('returns 403 JSON when X-Requested-With: fetch is set (SPA apiClient)', async () => {
    blockedIp = true;
    blockedReason = 'TOR usage detected';
    const res = await request(buildApp())
      .get('/api/dashboard')
      .set('X-Requested-With', 'fetch')
      .set('Accept', 'text/html'); // even with html accept, XRW wins
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
  });

  it('redirects a browser (text/html, no XRW) to /blocked?reason=', async () => {
    blockedIp = true;
    blockedReason = 'Proxy usage detected';
    const res = await request(buildApp())
      .get('/dashboard')
      .set('Accept', 'text/html,application/xhtml+xml');
    expect(res.status).toBe(302);
    expect(res.headers.location).toContain('/blocked?reason=');
    expect(res.headers.location).toContain(encodeURIComponent('Proxy usage detected'));
  });

  it('treats an API-key header as a JSON client', async () => {
    blockedIp = true;
    const res = await request(buildApp())
      .get('/api/dashboard')
      .set('X-API-Key', 'sk_live_x')
      .set('Accept', 'text/html');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
  });

  it('blocks login when IP is permanently blocked (login not exempt)', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get('/api/auth/login')
      .set('Accept', 'application/json');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
  });
});

describe('fraudGate — trusted IP', () => {
  it('lets trusted IP through even when a permanent block would otherwise apply', async () => {
    // Trusted is checked first in the rule lookup path.
    trustedIp = true;
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get('/api/dashboard')
      .set('Accept', 'application/json');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

describe('fraudGate — pass-through behavior', () => {
  it('forwards when the IP is not blocked', async () => {
    const res = await request(buildApp()).get('/api/dashboard').set('Accept', 'application/json');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it('lets a blocked IP through on allowlisted /api/health', async () => {
    blockedIp = true;
    const res = await request(buildApp()).get('/api/health').set('Accept', 'application/json');
    expect(res.status).toBe(200);
  });

  it('lets a blocked IP through on the /blocked SPA page itself', async () => {
    blockedIp = true;
    const res = await request(buildApp()).get('/blocked').set('Accept', 'text/html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('blocked');
  });

  it('lets blocked IP load theme-init.js (dark class FOUC fix)', async () => {
    blockedIp = true;
    const res = await request(buildApp()).get('/theme-init.js');
    expect(res.status).toBe(200);
    expect(res.text).toContain('theme');
  });

  it('lets blocked IP load hashed /assets/* chunks', async () => {
    blockedIp = true;
    const res = await request(buildApp()).get('/assets/index-abc123.js');
    expect(res.status).toBe(200);
  });

  it('lets blocked IP load /api/theme (brand CSS vars)', async () => {
    blockedIp = true;
    const res = await request(buildApp()).get('/api/theme').set('Accept', 'application/json');
    expect(res.status).toBe(200);
    expect(res.body.theme?.presetId).toBe('default');
  });

  it('lets blocked IP load Vite dev /src modules', async () => {
    blockedIp = true;
    const res = await request(buildApp()).get('/src/main.tsx');
    expect(res.status).toBe(200);
  });
});

describe('fraudGate — contact allowlist (method-aware)', () => {
  it('GET /api/contact/config is allowlisted even when IP is permanently blocked', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get('/api/contact/config')
      .set('Accept', 'application/json');
    expect(res.status).toBe(200);
  });

  it('POST /api/contact is NOT allowlisted and is blocked when IP is permanently blocked', async () => {
    blockedIp = true;
    blockedReason = 'Tor exit';
    const res = await request(buildApp())
      .post('/api/contact')
      .set('Accept', 'application/json')
      .send({ name: 'x', email: 'x@x.com', subject: 's', message: 'hello world' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'fraud_blocked' });
  });

  it('GET /api/contact/config with query string is still allowlisted', async () => {
    blockedIp = true;
    blockedReason = 'Tor exit';
    const res = await request(buildApp())
      .get('/api/contact/config?locale=en')
      .set('Accept', 'application/json');
    expect(res.status).toBe(200);
  });

  it('GET /api/health is still allowlisted (regression)', async () => {
    blockedIp = true;
    blockedReason = 'Tor exit';
    const res = await request(buildApp()).get('/api/health').set('Accept', 'application/json');
    expect(res.status).toBe(200);
  });
});

describe('fraudGate — App Platform agent allowlist', () => {
  it('lets a blocked Linode IP enroll and fetch agent bootstrap assets', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const app = buildApp();
    const bootstrap = await request(app).get('/api/platform/agent/bootstrap.sh').set('Accept', 'text/plain');
    const bundle = await request(app).get('/api/platform/agent/bundle.js').set('Accept', '*/*');
    const unit = await request(app).get('/api/platform/agent/unit').set('Accept', '*/*');
    const enroll = await request(app)
      .post('/api/platform/agent/enroll')
      .set('Accept', 'application/json')
      .send({ serverId: 'srv-1', enrollToken: 'tok' });
    expect(bootstrap.status).toBe(200);
    expect(bundle.status).toBe(200);
    expect(unit.status).toBe(200);
    expect(enroll.status).toBe(200);
  });

  it('does not allowlist customer platform APIs for a blocked IP', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get('/api/platform/servers')
      .set('Accept', 'application/json');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'fraud_blocked' });
  });
});

describe('fraudGate — guest ticket email-link allowlist', () => {
  const TOKEN = 'aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899';

  it('lets a blocked IP load a guest ticket API (token is the secret)', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get(`/api/support/guest/${TOKEN}`)
      .set('Accept', 'application/json');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ticket: { id: 't1' } });
  });

  it('lets a blocked IP post a guest reply', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .post(`/api/support/guest/${TOKEN}/replies`)
      .set('Accept', 'application/json')
      .send({ message: 'Thanks' });
    expect(res.status).toBe(201);
  });

  it('lets a blocked IP load the guest ticket SPA', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp()).get(`/support/guest/${TOKEN}`);
    expect(res.status).toBe(200);
  });

  it('does not allowlist authenticated ticket APIs for a blocked IP', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get('/api/support/tickets')
      .set('Accept', 'application/json');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'fraud_blocked' });
  });
});

describe('fraudGate — pricing FX allowlist', () => {
  it('GET /api/pricing/fx is allowlisted even when IP is permanently blocked', async () => {
    blockedIp = true;
    blockedReason = 'VPN usage detected';
    const res = await request(buildApp())
      .get('/api/pricing/fx')
      .set('Accept', 'application/json');
    expect(res.status).toBe(200);
  });
});

describe('fraudGate — fail-closed / Vite allowlist', () => {
  const prevFailClosed = process.env.FRAUD_GATE_FAIL_CLOSED;
  const prevNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (prevFailClosed === undefined) delete process.env.FRAUD_GATE_FAIL_CLOSED;
    else process.env.FRAUD_GATE_FAIL_CLOSED = prevFailClosed;
    process.env.NODE_ENV = prevNodeEnv || 'test';
  });

  it('denies missing client IP when FRAUD_GATE_FAIL_CLOSED=true', async () => {
    process.env.FRAUD_GATE_FAIL_CLOSED = 'true';
    detectedIp = '';
    const res = await request(buildApp())
      .get('/api/dashboard')
      .set('Accept', 'application/json');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
  });

  it('allows missing client IP when FRAUD_GATE_FAIL_CLOSED=false', async () => {
    process.env.FRAUD_GATE_FAIL_CLOSED = 'false';
    detectedIp = '';
    const res = await request(buildApp())
      .get('/api/dashboard')
      .set('Accept', 'application/json');
    expect(res.status).toBe(200);
  });

  it('does not allowlist Vite /src/ prefixes in production', async () => {
    process.env.NODE_ENV = 'production';
    process.env.FRAUD_GATE_FAIL_CLOSED = 'false';
    blockedIp = true;
    const res = await request(buildApp())
      .get('/src/main.tsx')
      .set('Accept', 'application/json');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
  });

  it('still allowlists /api/health under fail-closed missing IP', async () => {
    process.env.FRAUD_GATE_FAIL_CLOSED = 'true';
    detectedIp = '';
    const res = await request(buildApp()).get('/api/health').set('Accept', 'application/json');
    expect(res.status).toBe(200);
  });
});
