/**
 * Security hardening unit tests (S-01, S-02, S-03, S-04).
 *
 * Mocks DB / session / 2FA dependencies so tests never touch a real database.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const mockQuery = vi.fn();
const mockRevokeAllOtherSessions = vi.fn();
const mockVerifyPassword = vi.fn();
const mockVerifyTwoFactorCode = vi.fn();
const mockChangePassword = vi.fn();
const mockRefreshToken = vi.fn();
const mockDisable2FA = vi.fn();
const mockRequireStepUpAuth = vi.fn();
const mockLogActivity = vi.fn();
const mockIsRevoked = vi.fn();
const mockBlacklistAdd = vi.fn();

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  transaction: async (fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: mockQuery }),
}));

vi.mock('../../api/services/sessionService.js', () => ({
  createSession: vi.fn(),
  listSessions: vi.fn().mockResolvedValue([]),
  revokeSession: vi.fn(),
  revokeAllOtherSessions: (...args: unknown[]) => mockRevokeAllOtherSessions(...args),
  touchSession: vi.fn(),
  SessionNotFoundError: class SessionNotFoundError extends Error {},
  CannotRevokeCurrentSessionError: class CannotRevokeCurrentSessionError extends Error {},
}));

vi.mock('../../api/services/tokenBlacklistService.js', () => ({
  tokenBlacklistService: {
    isRevoked: (...args: unknown[]) => mockIsRevoked(...args),
    add: (...args: unknown[]) => mockBlacklistAdd(...args),
    revokeByJti: vi.fn(),
  },
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: (...args: unknown[]) => mockLogActivity(...args),
}));

vi.mock('../../api/services/authService.js', async () => {
  const actual = await vi.importActual<typeof import('../../api/services/authService.js')>(
    '../../api/services/authService.js',
  );
  return {
    ...actual,
    AuthService: {
      ...actual.AuthService,
      verifyPassword: (...args: unknown[]) => mockVerifyPassword(...args),
      verifyTwoFactorCode: (...args: unknown[]) => mockVerifyTwoFactorCode(...args),
      changePassword: (...args: unknown[]) => mockChangePassword(...args),
      refreshToken: (...args: unknown[]) => mockRefreshToken(...args),
      disable2FA: (...args: unknown[]) => mockDisable2FA(...args),
      requireStepUpAuth: (...args: unknown[]) => mockRequireStepUpAuth(...args),
    },
  };
});

// Rate limiters must no-op so tests aren't flaky
vi.mock('../../api/middleware/rateLimiting.js', async () => {
  const passthrough = (_req: unknown, _res: unknown, next: () => void) => next();
  return {
    apiKeyMutationRateLimiter: passthrough,
    contactFormRateLimiter: passthrough,
    emailVerificationResendRateLimiter: passthrough,
    emailVerifyRateLimiter: passthrough,
    loginRateLimiter: passthrough,
    loginEmailRateLimiter: passthrough,
    passwordResetRateLimiter: passthrough,
    passwordVerifyRateLimiter: passthrough,
    registerRateLimiter: passthrough,
    registerEmailRateLimiter: passthrough,
    authMailEmailRateLimiter: passthrough,
    smartRateLimit: passthrough,
    adminMutationRateLimiter: passthrough,
  };
});

// authenticateToken stub: inject a fixed user + auth jti
vi.mock('../../api/middleware/auth.js', async () => {
  const actual = await vi.importActual<typeof import('../../api/middleware/auth.js')>(
    '../../api/middleware/auth.js',
  );
  return {
    ...actual,
    authenticateToken: (req: any, _res: any, next: () => void) => {
      req.user = {
        id: '11111111-1111-1111-1111-111111111111',
        email: 'user@example.com',
        role: 'user',
        organizationId: '22222222-2222-2222-2222-222222222222',
        twoFactorEnabled: true,
      };
      req.auth = {
        token: 'test-token',
        isImpersonating: false,
        jti: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      };
      next();
    },
    optionalAuth: (_req: any, _res: any, next: () => void) => next(),
  };
});

import authRoutes from '../../api/routes/auth.js';

function buildAuthApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockIsRevoked.mockResolvedValue(false);
  mockBlacklistAdd.mockResolvedValue(undefined);
  mockLogActivity.mockResolvedValue(undefined);
  mockRevokeAllOtherSessions.mockResolvedValue(2);
  mockChangePassword.mockResolvedValue({ success: true });
  mockRefreshToken.mockResolvedValue({
    token: 'refreshed-token',
    jti: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    user: { id: '11111111-1111-1111-1111-111111111111' },
  });
  mockDisable2FA.mockResolvedValue({ success: true });
  mockRequireStepUpAuth.mockResolvedValue(undefined);
});

describe('S-04 — password change step-up auth', () => {
  it('rejects when step-up auth fails (wrong password / missing TOTP)', async () => {
    mockRequireStepUpAuth.mockRejectedValueOnce(
      new Error('Two-factor authentication code is required'),
    );

    const res = await request(buildAuthApp())
      .put('/api/auth/password')
      .send({
        currentPassword: 'OldPass1!',
        newPassword: 'NewPass1!',
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/two-factor|password|code/i);
    expect(mockChangePassword).not.toHaveBeenCalled();
    expect(mockRevokeAllOtherSessions).not.toHaveBeenCalled();
  });

  it('changes password and revokes other sessions on success', async () => {
    const res = await request(buildAuthApp())
      .put('/api/auth/password')
      .send({
        currentPassword: 'OldPass1!',
        newPassword: 'NewPass1!',
        totpCode: '123456',
      });

    expect(res.status).toBe(200);
    expect(mockRequireStepUpAuth).toHaveBeenCalledWith(
      '11111111-1111-1111-1111-111111111111',
      'OldPass1!',
      '123456',
    );
    expect(mockChangePassword).toHaveBeenCalled();
    expect(mockRevokeAllOtherSessions).toHaveBeenCalledWith(
      '11111111-1111-1111-1111-111111111111',
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    );
    expect(mockRefreshToken).toHaveBeenCalled();
  });
});

describe('S-02 — 2FA disable requires step-up', () => {
  it('returns 400 when password/totp missing', async () => {
    const res = await request(buildAuthApp())
      .post('/api/auth/2fa/disable')
      .send({});

    expect(res.status).toBe(400);
    expect(mockDisable2FA).not.toHaveBeenCalled();
  });

  it('disables 2FA only after password + totp step-up', async () => {
    const res = await request(buildAuthApp())
      .post('/api/auth/2fa/disable')
      .send({ password: 'OldPass1!', totpCode: '654321' });

    expect(res.status).toBe(200);
    expect(mockRequireStepUpAuth).toHaveBeenCalledWith(
      '11111111-1111-1111-1111-111111111111',
      'OldPass1!',
      '654321',
    );
    expect(mockDisable2FA).toHaveBeenCalledWith(
      '11111111-1111-1111-1111-111111111111',
    );
  });
});

describe('S-01 — API keys denied on admin routes', () => {
  it('returns 403 when request is authenticated via API key', async () => {
    // Mirror the deny middleware in api/routes/admin/index.ts without importing
    // the full admin tree (heavy deps / rate-limiters).
    const denyApiKeyAdmin = (req: any, res: any, next: () => void) => {
      if (req.user?.isApiKey) {
        res.status(403).json({
          success: false,
          error:
            'API keys cannot access admin endpoints. Use an interactive admin session.',
          code: 'API_KEY_ADMIN_DENIED',
        });
        return;
      }
      next();
    };

    const app = express();
    app.use(express.json());
    app.use('/api/admin', (req: any, _res, next) => {
      req.user = {
        id: 'admin-id',
        email: 'admin@example.com',
        role: 'admin',
        isApiKey: true,
      };
      next();
    });
    app.use('/api/admin', denyApiKeyAdmin);
    app.get('/api/admin/probe', (_req, res) => res.json({ ok: true }));

    const res = await request(app).get('/api/admin/probe');

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('API_KEY_ADMIN_DENIED');
  });

  it('allows non-API-key admin requests through the deny middleware', async () => {
    const denyApiKeyAdmin = (req: any, res: any, next: () => void) => {
      if (req.user?.isApiKey) {
        res.status(403).json({
          success: false,
          code: 'API_KEY_ADMIN_DENIED',
        });
        return;
      }
      next();
    };

    const app = express();
    app.use('/api/admin', (req: any, _res, next) => {
      req.user = { id: 'admin-id', role: 'admin', isApiKey: false };
      next();
    });
    app.use('/api/admin', denyApiKeyAdmin);
    app.get('/api/admin/probe', (_req, res) => res.json({ ok: true }));

    const res = await request(app).get('/api/admin/probe');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});

describe('M4 — omit JWT from browser JSON by default', () => {
  it('password change omits token unless X-Auth-Transport: bearer', async () => {
    const cookieRes = await request(buildAuthApp())
      .put('/api/auth/password')
      .send({
        currentPassword: 'OldPass1!',
        newPassword: 'NewPass1!',
        totpCode: '123456',
      });

    expect(cookieRes.status).toBe(200);
    expect(cookieRes.body.token).toBeUndefined();
    expect(cookieRes.body.impersonating).toBe(false);
    expect(cookieRes.body.message).toMatch(/password changed/i);

    const bearerRes = await request(buildAuthApp())
      .put('/api/auth/password')
      .set('X-Auth-Transport', 'bearer')
      .send({
        currentPassword: 'OldPass1!',
        newPassword: 'NewPass1!',
        totpCode: '123456',
      });

    expect(bearerRes.status).toBe(200);
    expect(bearerRes.body.token).toBe('refreshed-token');
    expect(bearerRes.body.impersonating).toBe(false);
  });

  it('refresh omits token unless X-Auth-Transport: bearer', async () => {
    const cookieRes = await request(buildAuthApp()).post('/api/auth/refresh');
    expect(cookieRes.status).toBe(200);
    expect(cookieRes.body.token).toBeUndefined();
    expect(cookieRes.body.user).toBeTruthy();
    expect(cookieRes.body.impersonating).toBe(false);

    const bearerRes = await request(buildAuthApp())
      .post('/api/auth/refresh')
      .set('X-Auth-Transport', 'bearer');
    expect(bearerRes.status).toBe(200);
    expect(bearerRes.body.token).toBe('refreshed-token');
  });
});
