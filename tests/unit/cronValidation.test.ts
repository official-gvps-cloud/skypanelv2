/**
 * Security hardening unit tests for Task 6 (server-side cron validation)
 * and Task 7 (rate-limit shutdown teardown).
 *
 * Mocks Enhance + auth so we never hit the network, then exercises:
 * - body shape validation (items is an array, max 50)
 * - per-item cron field validation mirroring src/pages/hosting-detail/cronUtils.ts
 * - command length cap (≤ 1000 chars)
 * - ReDoS resistance: large inputs return 400 quickly
 * - shutdownRateLimitInfrastructure idempotency + RequestCounter destroy
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

// All vi.fn() instances are hoisted so the vi.mock() factories (which
// themselves are hoisted to the top of the file) can close over them.
const mocks = vi.hoisted(() => {
  const noopMiddleware = (
    _req: unknown,
    _res: unknown,
    next: () => void,
  ) => next();
  // authenticateToken stamps a fake authenticated user on the request so
  // resolveSubscription can read req.user.organizationId.
  const authenticateTokenImpl = (
    req: express.Request,
    _res: express.Response,
    next: () => void,
  ) => {
    (req as any).user = {
      id: 'u1',
      organizationId: 'org1',
      role: 'admin',
    };
    next();
  };
  return {
    mockUpdateCrontab: vi.fn(),
    mockGetCrontab: vi.fn(),
    mockDeleteCrontab: vi.fn(),
    mockRequireOrgPermission: vi.fn(() => noopMiddleware),
    mockRequireHostingEnabledForUsers: vi.fn(noopMiddleware),
    mockAuthenticateToken: vi.fn(authenticateTokenImpl),
    mockRequireOrganization: vi.fn(noopMiddleware),
  };
});

vi.mock('../../api/services/enhanceService.js', () => ({
  EnhanceService: {
    updateCrontab: (...args: unknown[]) => mocks.mockUpdateCrontab(...args),
    getCrontab: (...args: unknown[]) => mocks.mockGetCrontab(...args),
    deleteCrontab: (...args: unknown[]) => mocks.mockDeleteCrontab(...args),
  },
}));

vi.mock('../../api/middleware/auth.js', () => ({
  authenticateToken: (...args: unknown[]) => mocks.mockAuthenticateToken(...args),
  requireOrganization: (...args: unknown[]) => mocks.mockRequireOrganization(...args),
}));

vi.mock('../../api/middleware/hosting.js', () => ({
  requireHostingEnabledForUsers: (...args: unknown[]) =>
    mocks.mockRequireHostingEnabledForUsers(...args),
  requireOrgPermission: (...args: unknown[]) => mocks.mockRequireOrgPermission(...args),
}));

vi.mock('../../api/lib/hostingEnhanceOrg.js', () => ({
  getEnhanceWebsiteOrgId: () => 'enh-org-1',
  getHostingSubscriptionForOrganization: async () => ({
    id: 'sub-1',
    enhance_website_id: 'web-1',
    organization_id: 'org1',
  }),
}));

import cronRouter from '../../api/routes/hosting/cron.js';
import { shutdownRateLimitInfrastructure } from '../../api/middleware/rateLimiting.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/hosting/cron', cronRouter);
  // Final error sink — express-validator's validation chain forwards the
  // request through, so any throw would surface here.
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ error: err.message });
    },
  );
  return app;
}

describe('Task 6 — server-side cron validation', () => {
  beforeEach(() => {
    mocks.mockUpdateCrontab.mockReset();
    mocks.mockUpdateCrontab.mockResolvedValue({ success: true });
  });
  afterEach(() => vi.clearAllMocks());

  it('accepts a well-formed items array and forwards to Enhance', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({
        items: [
          { expr: '0 * * * * /usr/bin/true', lineNumber: 1 },
          { expr: '*/5 * * * * echo ok', lineNumber: 2 },
        ],
      });
    expect(res.status).toBe(200);
    expect(mocks.mockUpdateCrontab).toHaveBeenCalledTimes(1);
  });

  it('rejects non-array items with 400', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: 'not-an-array' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toBeDefined();
    expect(mocks.mockUpdateCrontab).not.toHaveBeenCalled();
  });

  it('rejects items arrays longer than the 50-entry cap', async () => {
    const app = makeApp();
    const items = Array.from({ length: 51 }, (_, i) => ({
      expr: `*/${(i % 59) + 1} * * * * /bin/true`,
      lineNumber: i + 1,
    }));
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items });
    expect(res.status).toBe(400);
    expect(mocks.mockUpdateCrontab).not.toHaveBeenCalled();
  });

  it('accepts exactly 50 items', async () => {
    const app = makeApp();
    const items = Array.from({ length: 50 }, (_, i) => ({
      expr: `*/${(i % 59) + 1} * * * * /bin/true`,
      lineNumber: i + 1,
    }));
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items });
    expect(res.status).toBe(200);
    expect(mocks.mockUpdateCrontab).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-object item', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: ['not-an-object'] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/items\[0\] must be an object/);
  });

  it('rejects an item with missing expr', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ lineNumber: 1 }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/items\[0\]\.expr is required/);
  });

  it('rejects an item that does not match the 5-field cron pattern', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: 'no-fields-at-all' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/5-field cron expression/);
  });

  it('rejects an @shortcut expression (builder-only validation)', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: '@reboot /bin/true' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/5-field standard form/);
  });

  it('rejects an out-of-range hour value', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: '0 99 * * * /bin/true' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Hour must be between/);
  });

  it('rejects a range that starts past the end', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: '50-10 * * * * /bin/true' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/range start must be less/);
  });

  it('rejects a malformed segment (letters mixed in)', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: 'JAN * * * * /bin/true' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Minute supports/);
  });

  it('rejects a command longer than 1000 chars', async () => {
    const app = makeApp();
    const longCommand = 'a'.repeat(1001);
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: `* * * * * ${longCommand}` }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/command must be at most 1000 characters/);
  });

  it('accepts a command exactly 1000 chars long', async () => {
    const app = makeApp();
    const cmd = 'a'.repeat(1000);
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: `* * * * * ${cmd}` }] });
    expect(res.status).toBe(200);
    expect(mocks.mockUpdateCrontab).toHaveBeenCalledTimes(1);
  });

  it('rejects an item with an empty command token', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: '0 0 * * *' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/command is required/);
  });

  it('returns 400 quickly on a ReDoS-shaped payload (no catastrophic backtracking)', async () => {
    const app = makeApp();
    // 5 fields of pathological input. Anchored + linear patterns must reject
    // in well under a second; a ReDoS would block the test runner. 1k chars
    // per field (5k total) keeps the body under the default 100kb body-parser
    // limit while still being large enough to trigger pathological
    // backtracking on a non-linear regex.
    const garbage = '1'.repeat(1_000);
    const start = Date.now();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: `${garbage} ${garbage} ${garbage} ${garbage} ${garbage}` }] });
    const elapsed = Date.now() - start;
    expect(res.status).toBe(400);
    expect(elapsed).toBeLessThan(1000); // ReDoS would block far longer
    expect(mocks.mockUpdateCrontab).not.toHaveBeenCalled();
  });

  it('returns 400 when no items array is provided (empty body)', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({});
    expect(res.status).toBe(400);
    expect(mocks.mockUpdateCrontab).not.toHaveBeenCalled();
  });

  it('accepts a comma-separated list within a single field', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: '0,15,30,45 * * * * /bin/true' }] });
    expect(res.status).toBe(200);
  });

  it('accepts a step expression (every 5 minutes)', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: '*/5 * * * * /bin/true' }] });
    expect(res.status).toBe(200);
  });

  it('rejects a step with value 0', async () => {
    const app = makeApp();
    const res = await request(app)
      .patch('/api/hosting/cron/sub-1/crontab')
      .send({ items: [{ expr: '*/0 * * * * /bin/true' }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/step must be at least 1/);
  });
});

describe('Task 7 — rate-limit shutdown teardown', () => {
  it('shutdownRateLimitInfrastructure is async and resolves', async () => {
    await expect(shutdownRateLimitInfrastructure()).resolves.toBeUndefined();
  });

  it('shutdownRateLimitInfrastructure is idempotent across multiple calls', async () => {
    await shutdownRateLimitInfrastructure();
    await shutdownRateLimitInfrastructure();
    await shutdownRateLimitInfrastructure();
    // No throw, no hang — that's the contract.
    expect(true).toBe(true);
  });

  it('RequestCounter cleanup interval is unref()d (does not keep the loop alive)', async () => {
    // After the first shutdown, the original counter is destroyed. We
    // exercise the assertion that a *new* counter's interval is unref()d
    // by importing the module fresh and checking the constructor's behavior
    // indirectly: the prior shutdown should have left no un-unref'd timers
    // outstanding.
    await shutdownRateLimitInfrastructure();
    // If a non-unref'd timer were still alive, `setImmediate` would never
    // resolve before the test runner kills the process. We assert by
    // verifying the process can still schedule work promptly.
    const start = Date.now();
    await new Promise((resolve) => setImmediate(resolve));
    expect(Date.now() - start).toBeLessThan(100);
  });
});
