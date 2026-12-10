import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const { mockedGetPlatformSetting } = vi.hoisted(() => ({
  mockedGetPlatformSetting: vi.fn(),
}));

vi.mock('../../api/services/platformSettingsService.js', () => ({
  getPlatformSetting: (...args: unknown[]) => mockedGetPlatformSetting(...args),
  setPlatformSetting: vi.fn(async () => undefined),
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(async () => undefined),
}));

import { encryptSecret } from '../../api/lib/crypto.js';
import {
  assertGithubAppId,
  assertGithubAppSlug,
  assertGithubPrivateKeyPem,
  invalidateGithubAppCache,
  buildGithubInstallState,
  verifyGithubInstallState,
  safeAppServerReturnTo,
  verifyGithubWebhookSignature,
} from '../../api/services/platformGithubService.js';

const getSetting = mockedGetPlatformSetting as Mock;

describe('GitHub App webhook HMAC', () => {
  beforeEach(() => {
    invalidateGithubAppCache();
    getSetting.mockResolvedValue(null);
  });

  afterEach(() => {
    invalidateGithubAppCache();
  });

  it('rejects missing or wrong signatures', async () => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = 'test-webhook-secret';
    const body = Buffer.from('{"zen":"anything"}');
    expect(await verifyGithubWebhookSignature(body, undefined)).toBe(false);
    expect(await verifyGithubWebhookSignature(body, 'sha256=deadbeef')).toBe(false);
  });

  it('accepts a matching sha256 HMAC from env fallback', async () => {
    const secret = 'test-webhook-secret';
    process.env.GITHUB_APP_WEBHOOK_SECRET = secret;
    const body = Buffer.from('{"zen":"anything"}');
    const digest = crypto.createHmac('sha256', secret).update(body).digest('hex');
    expect(await verifyGithubWebhookSignature(body, `sha256=${digest}`)).toBe(true);
  });

  it('prefers a stored webhook secret over env', async () => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = 'env-secret';
    getSetting.mockResolvedValue({
      webhookSecretEncrypted: encryptSecret('db-secret', 'provider'),
    });
    const body = Buffer.from('{"zen":"anything"}');
    const dbDigest = crypto.createHmac('sha256', 'db-secret').update(body).digest('hex');
    const envDigest = crypto.createHmac('sha256', 'env-secret').update(body).digest('hex');
    expect(await verifyGithubWebhookSignature(body, `sha256=${dbDigest}`)).toBe(true);
    invalidateGithubAppCache();
    expect(await verifyGithubWebhookSignature(body, `sha256=${envDigest}`)).toBe(false);
  });
});

describe('GitHub App credential allowlists', () => {
  it('accepts a numeric app id and hyphenated slug', () => {
    expect(() => assertGithubAppId('123456')).not.toThrow();
    expect(() => assertGithubAppSlug('sky-panel')).not.toThrow();
  });

  it('rejects unsafe app id and slug', () => {
    expect(() => assertGithubAppId('12a')).toThrow(/digits/);
    expect(() => assertGithubAppSlug('has space')).toThrow(/hyphens/);
  });

  it('rejects a non-PEM private key', () => {
    expect(() => assertGithubPrivateKeyPem('not-a-key')).toThrow(/PEM/);
  });
});

describe('GitHub App install state', () => {
  const orgId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

  it('accepts a signed state for the expected org and rejects everything else', () => {
    const nonce = 'n'.repeat(64);
    const expiresAtMs = Date.now() + 60_000;
    const state = buildGithubInstallState({ nonce, organizationId: orgId, expiresAtMs });
    expect(verifyGithubInstallState(state, orgId)).toEqual({ nonce, organizationId: orgId });
    expect(verifyGithubInstallState(state, 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff')).toBeNull();
    expect(verifyGithubInstallState(orgId, orgId)).toBeNull();
    expect(verifyGithubInstallState(`${orgId}::/app-servers/abc`, orgId)).toBeNull();
    expect(verifyGithubInstallState(state.slice(0, -2) + 'ff', orgId)).toBeNull();
    expect(verifyGithubInstallState(
      buildGithubInstallState({ nonce, organizationId: orgId, expiresAtMs: Date.now() - 1 }),
      orgId,
    )).toBeNull();
  });

  it('only allows in-app /app-platform return paths', () => {
    expect(safeAppServerReturnTo('/app-platform/abc/overview')).toBe('/app-platform/abc/overview');
    // Legacy /app-servers return_to values (persisted before the rename) stay accepted.
    expect(safeAppServerReturnTo('/app-servers/abc/overview')).toBe('/app-servers/abc/overview');
    expect(safeAppServerReturnTo('https://evil.example/app-platform')).toBeNull();
    expect(safeAppServerReturnTo('//evil.example')).toBeNull();
    expect(safeAppServerReturnTo('/vps/1')).toBeNull();
  });
});

describe('GitHub webhook repo matching', () => {
  it('matches git_repo exactly (no LIKE wildcard)', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/github.ts'),
      'utf8',
    );
    expect(src).toMatch(/a\.git_repo = \$1 OR a\.git_repo = \$2 OR a\.git_repo = \$3/);
    expect(src).toMatch(/gi\.installation_id = \$4/);
    expect(src).not.toMatch(/LIKE\s+['"]%/i);
    expect(src).toMatch(/router\.delete\('\/github'/);
    expect(src).toMatch(/body\.action === 'created'/);
    expect(src).toMatch(/body\.action === 'deleted'/);
    expect(src).toMatch(/bindGithubInstallationFromCallback/);
    expect(src).toMatch(/recordPendingGithubInstallation/);
  });
});

describe('GitHub callback UI recovery', () => {
  it('single-flights the one-shot callback and treats already-used as success when bound', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/AppServerGithubCallback.tsx'),
      'utf8',
    );
    expect(src).toMatch(/const inFlight = new Set/);
    expect(src).toMatch(/sessionStorage/);
    expect(src).toMatch(/already used/i);
    expect(src).toMatch(/\/platform\/github\/status/);
  });
});
