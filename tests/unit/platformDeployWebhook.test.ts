import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedEnqueueDeploy } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedEnqueueDeploy: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/platformAppService.js', () => ({
  enqueueDeploy: mockedEnqueueDeploy,
  PlatformAppError: class PlatformAppError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

vi.mock('../../api/middleware/rateLimiting.js', () => ({
  platformDeployWebhookRateLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import webhookRouter from '../../api/routes/platform/webhooks.js';
import { hashPlatformToken } from '../../api/lib/platformTokens.js';

const queryMock = mockedQuery as Mock;
const enqueueMock = mockedEnqueueDeploy as Mock;

const VALID_TOKEN = 'dt_live_' + 'a'.repeat(40);
const APP_ROW = {
  id: 'app-1',
  organization_id: 'org-1',
  created_by: 'user-1',
  status: 'running',
  deploy_webhook_token_hash: hashPlatformToken(VALID_TOKEN),
};

/** Drive the express router directly with minimal req/res doubles. */
function call(opts: { bearer?: string; headerToken?: string; appId?: string; body?: unknown }) {
  return new Promise<{ status: number; body: unknown }>((resolve) => {
    const headers: Record<string, string> = {};
    if (opts.bearer !== undefined) headers.authorization = `Bearer ${opts.bearer}`;
    if (opts.headerToken !== undefined) headers['x-deploy-token'] = opts.headerToken;
    const req = {
      method: 'POST',
      url: `/deploy/${opts.appId ?? 'app-1'}`,
      headers,
      body: opts.body ?? {},
      header(name: string) {
        return headers[name.toLowerCase()] ?? '';
      },
    };
    const res = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: unknown) {
        resolve({ status: this.statusCode, body: payload });
        return this;
      },
    };
    webhookRouter(req as never, res as never, (err?: unknown) => {
      resolve({ status: 500, body: { error: String(err) } });
    });
  });
}

describe('deploy-token webhook auth contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    enqueueMock.mockResolvedValue({ id: 'dep-1', status: 'queued' });
  });

  it('returns 404 without a token and never touches the database', async () => {
    const out = await call({});
    expect(out.status).toBe(404);
    expect(queryMock).not.toHaveBeenCalled();
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('returns 404 for a wrong token (no app-id enumeration, no deploy)', async () => {
    queryMock.mockResolvedValueOnce({ rows: [APP_ROW] });
    const out = await call({ bearer: 'not-the-token' });
    expect(out.status).toBe(404);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('returns 404 when the app does not exist or has no token hash (NULL-safe)', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });
    expect((await call({ bearer: VALID_TOKEN })).status).toBe(404);

    queryMock.mockResolvedValueOnce({ rows: [{ ...APP_ROW, deploy_webhook_token_hash: null }] });
    expect((await call({ bearer: VALID_TOKEN })).status).toBe(404);
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('accepts a valid Bearer token and queues a deploy with the app identity', async () => {
    queryMock.mockResolvedValueOnce({ rows: [APP_ROW] }).mockResolvedValueOnce({ rows: [] });
    const out = await call({ bearer: VALID_TOKEN });
    expect(out.status).toBe(202);
    expect(out.body).toMatchObject({ ok: true, deployment: { id: 'dep-1', status: 'queued' } });
    expect(enqueueMock).toHaveBeenCalledTimes(1);
    expect(enqueueMock).toHaveBeenCalledWith({
      appId: 'app-1',
      organizationId: 'org-1',
      userId: 'user-1',
      source: 'webhook',
      gitSha: undefined,
    });
    // last-used stamp ran
    expect(queryMock).toHaveBeenCalledTimes(2);
  });

  it('accepts the X-Deploy-Token header as the alternative transport', async () => {
    queryMock.mockResolvedValueOnce({ rows: [APP_ROW] }).mockResolvedValueOnce({ rows: [] });
    const out = await call({ headerToken: VALID_TOKEN });
    expect(out.status).toBe(202);
  });

  it('passes a provided gitSha through to enqueueDeploy (hex-validated there)', async () => {
    queryMock.mockResolvedValueOnce({ rows: [APP_ROW] }).mockResolvedValueOnce({ rows: [] });
    const out = await call({ bearer: VALID_TOKEN, body: { gitSha: 'abc123a' } });
    expect(out.status).toBe(202);
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ gitSha: 'abc123a' }));
  });

  it('falls back to the organization id as userId when created_by is NULL', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ ...APP_ROW, created_by: null }] })
      .mockResolvedValueOnce({ rows: [] });
    const out = await call({ bearer: VALID_TOKEN });
    expect(out.status).toBe(202);
    expect(enqueueMock).toHaveBeenCalledWith(expect.objectContaining({ userId: 'org-1' }));
  });
});
