import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
  transaction: async (fn: any) => fn({ query: mockedQuery }),
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(async () => undefined),
}));

vi.mock('../../api/services/platformGithubService.js', () => ({
  mintInstallationToken: vi.fn(async () => 'ghs_test'),
}));

vi.mock('../../api/services/platformJobs.js', () => ({
  enqueuePlatformJob: vi.fn(async () => ({ id: 'job-1' })),
}));

vi.mock('../../api/lib/crypto.js', () => ({
  encryptSecret: (v: string) => `enc:${v}`,
  decryptSecret: (v: string) => String(v).replace(/^enc:/, ''),
}));

import { enqueueDeploy, omitEnvEnc, PlatformAppError } from '../../api/services/platformAppService.js';

const queryMock = mockedQuery as Mock;

const deployOpts = {
  appId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  organizationId: 'ffffffff-cccc-4ddd-8eee-aaaaaaaaaaaa',
  userId: '11111111-2222-4333-8444-555555555555',
  source: 'webhook' as const,
};

describe('deploy gitSha validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockResolvedValue({ rows: [] });
  });

  it('rejects option-injection attempts before any database access', async () => {
    await expect(enqueueDeploy({ ...deployOpts, gitSha: '--upload-pack=touch /tmp/pwned' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(enqueueDeploy({ ...deployOpts, gitSha: 'refs/heads/main' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(enqueueDeploy({ ...deployOpts, gitSha: 'HEAD' }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('rejects too-short and non-string gitSha values', async () => {
    await expect(enqueueDeploy({ ...deployOpts, gitSha: 'abc123' }))
      .rejects.toMatchObject({ statusCode: 400 });
    await expect(enqueueDeploy({ ...deployOpts, gitSha: 42 as unknown as string }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('accepts hex commit SHAs past validation (full, short, and 64-char)', async () => {
    // With the DB mock returning no rows, a sha that survives validation fails
    // later with the app lookup 404 — proving validation let it through.
    for (const sha of ['a'.repeat(40), 'abc123a', 'f'.repeat(64)]) {
      await expect(enqueueDeploy({ ...deployOpts, gitSha: sha }))
        .rejects.toMatchObject({ statusCode: 404, message: 'App not found' });
    }
  });

  it('treats an absent gitSha as unvalidated (existing default-deploy behavior)', async () => {
    await expect(enqueueDeploy({ ...deployOpts }))
      .rejects.toMatchObject({ statusCode: 404, message: 'App not found' });
  });
});

describe('agent-side gitSha defense in depth', () => {
  it('guards the git fetch/checkout steps with the same hex pattern', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'agent/src/index.ts'), 'utf8');
    expect(src).toMatch(/Refusing to deploy: gitSha is not a hexadecimal commit SHA/);
    expect(src).toMatch(/\/\^\[0-9a-f\]\{7,64\}\$\/i\.test\(payload\.gitSha\)/);
    // The guard must appear before the fetch step that consumes payload.gitSha.
    const guardIdx = src.indexOf('Refusing to deploy: gitSha');
    const fetchIdx = src.indexOf("'fetch', 'git'");
    expect(guardIdx).toBeGreaterThan(-1);
    expect(fetchIdx).toBeGreaterThan(guardIdx);
  });
});

describe('PlatformAppError shape', () => {
  it('carries a numeric statusCode for route mapping', () => {
    const err = new PlatformAppError('boom', 418);
    expect(err).toBeInstanceOf(PlatformAppError);
    expect((err as PlatformAppError).statusCode).toBe(418);
  });
});

describe('app response secret scrubbing', () => {
  it('strips env_enc and the deploy-webhook token hash from app rows', () => {
    const scrubbed = omitEnvEnc({
      id: 'app-1',
      name: 'my-app',
      env_enc: 'enc:secret',
      deploy_webhook_token_hash: 'deadbeef'.repeat(8),
    });
    expect(scrubbed).toEqual({ id: 'app-1', name: 'my-app' });
  });
});
