import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * H3: X-Forwarded-* must only be trusted from trusted peers; redirect host
 * must not follow untrusted X-Forwarded-Host.
 *
 * requireHttps skips enforcement unless NODE_ENV === 'production'.
 */

const ORIGINAL_ENV = process.env.NODE_ENV;
const ORIGINAL_CLIENT_URL = process.env.CLIENT_URL;

beforeEach(() => {
  process.env.NODE_ENV = 'production';
  process.env.CLIENT_URL = 'https://app.example.com';
  vi.resetModules();
});

afterEach(() => {
  process.env.NODE_ENV = ORIGINAL_ENV;
  if (ORIGINAL_CLIENT_URL === undefined) {
    delete process.env.CLIENT_URL;
  } else {
    process.env.CLIENT_URL = ORIGINAL_CLIENT_URL;
  }
  vi.resetModules();
});

async function loadMiddleware() {
  const mod = await import('../../api/middleware/requireHttps.js');
  return mod.requireHttps();
}

function buildApp(middleware: express.RequestHandler) {
  const app = express();
  app.use(middleware);
  app.get('/api/health', (_req, res) => res.status(200).json({ ok: true }));
  app.post('/api/health', (_req, res) => res.status(200).json({ ok: true }));
  return app;
}

describe('requireHttps (H3 trusted-proxy headers)', () => {
  it('skips enforcement in non-production', async () => {
    process.env.NODE_ENV = 'test';
    vi.resetModules();
    const middleware = await loadMiddleware();
    const app = buildApp(middleware);

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.location).toBeUndefined();
  });

  it('allows loopback Host without redirect (smoke-test exemption)', async () => {
    const middleware = await loadMiddleware();
    const app = buildApp(middleware);

    const res = await request(app)
      .get('/api/health')
      .set('Host', '127.0.0.1');

    expect(res.status).toBe(200);
  });

  it('redirects plain HTTP with Location host from CLIENT_URL, not X-Forwarded-Host', async () => {
    const middleware = await loadMiddleware();
    const app = buildApp(middleware);

    // supertest connects via loopback; force a non-loopback Host so the
    // loopback exemption does not apply, and spoof X-Forwarded-Host.
    const res = await request(app)
      .get('/api/health?q=1')
      .set('Host', 'evil.internal:3001')
      .set('X-Forwarded-Host', 'attacker.example')
      .set('X-Forwarded-Proto', 'http');

    // Peer is loopback (trusted), so X-Forwarded-Proto:http means not secure → redirect.
    // Host for Location must still prefer CLIENT_URL over spoofed X-Forwarded-Host.
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('https://app.example.com/api/health?q=1');
  });

  it('honors X-Forwarded-Proto: https only when peer is a trusted proxy', async () => {
    const middleware = await loadMiddleware();
    const app = buildApp(middleware);

    // supertest peer is 127.0.0.1 → trusted; X-Forwarded-Proto:https should pass.
    const res = await request(app)
      .get('/api/health')
      .set('Host', 'app.example.com')
      .set('X-Forwarded-Proto', 'https');

    expect(res.status).toBe(200);
    expect(res.headers['strict-transport-security']).toMatch(/max-age=/);
  });

  it('uses 307 for non-GET redirects', async () => {
    const middleware = await loadMiddleware();
    const app = buildApp(middleware);

    const res = await request(app)
      .post('/api/health')
      .set('Host', 'evil.internal:3001')
      .set('X-Forwarded-Proto', 'http');

    expect(res.status).toBe(307);
    expect(res.headers.location).toBe('https://app.example.com/api/health');
  });

  it('ignores forged X-Forwarded-Proto when peer is untrusted', async () => {
    // Simulate an untrusted peer by stubbing isTrustedProxy → false.
    vi.resetModules();
    vi.doMock('../../api/lib/ipDetection.js', async () => {
      const actual = await vi.importActual<typeof import('../../api/lib/ipDetection.js')>(
        '../../api/lib/ipDetection.js'
      );
      return {
        ...actual,
        isTrustedProxy: () => false,
      };
    });

    const mod = await import('../../api/middleware/requireHttps.js');
    const middleware = mod.requireHttps();
    const app = buildApp(middleware);

    const res = await request(app)
      .get('/api/health')
      .set('Host', 'app.example.com')
      .set('X-Forwarded-Proto', 'https')
      .set('X-Forwarded-Host', 'attacker.example');

    // Untrusted peer + no TLS → redirect; host from CLIENT_URL, not attacker.
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('https://app.example.com/api/health');

    vi.doUnmock('../../api/lib/ipDetection.js');
  });
});
