/**
 * PUT /api/auth/preferences — displayCurrency is an account preference
 * (users.preferences JSONB). Ledger/wallets stay USD.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const mockQuery = vi.fn();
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
  revokeAllOtherSessions: vi.fn(),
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
    },
  };
});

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
        twoFactorEnabled: false,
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
import { mergeNotificationPreferences } from '../../api/services/userNotificationPreferences.js';

const USER_ID = '11111111-1111-1111-1111-111111111111';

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
});

describe('mergeNotificationPreferences preserves displayCurrency', () => {
  it('keeps displayCurrency when only notification toggles change', () => {
    const merged = mergeNotificationPreferences(
      {
        displayCurrency: 'CAD',
        notifications: { emailNotifications: true, billingAlerts: false },
      },
      { emailNotifications: false },
    );
    expect(merged.displayCurrency).toBe('CAD');
    expect((merged.notifications as { emailNotifications: boolean }).emailNotifications).toBe(
      false,
    );
  });
});

describe('PUT /api/auth/preferences displayCurrency', () => {
  it('writes CAD into users.preferences without dropping notifications', async () => {
    mockQuery.mockImplementation(async (sql: string, params: unknown[]) => {
      if (String(sql).includes('SELECT preferences FROM users')) {
        return {
          rows: [
            {
              preferences: {
                notifications: { emailNotifications: true, billingAlerts: false },
              },
            },
          ],
        };
      }
      if (String(sql).includes('UPDATE users SET preferences')) {
        expect(params[0]).toMatchObject({
          displayCurrency: 'CAD',
          notifications: expect.objectContaining({ emailNotifications: true }),
        });
        expect(params[2]).toBe(USER_ID);
        return { rowCount: 1, rows: [{ id: USER_ID }] };
      }
      return { rows: [], rowCount: 0 };
    });

    const res = await request(buildAuthApp())
      .put('/api/auth/preferences')
      .send({ displayCurrency: 'CAD' });

    expect(res.status).toBe(200);
    expect(res.body.preferences.displayCurrency).toBe('CAD');
    expect(res.body.preferences.notifications.emailNotifications).toBe(true);
    expect(mockQuery).toHaveBeenCalled();
  });

  it('rejects an unsupported currency code', async () => {
    const res = await request(buildAuthApp())
      .put('/api/auth/preferences')
      .send({ displayCurrency: 'XYZ' });

    expect(res.status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('normalizes lowercase CAD before persisting', async () => {
    mockQuery.mockImplementation(async (sql: string) => {
      if (String(sql).includes('SELECT preferences FROM users')) {
        return { rows: [{ preferences: {} }] };
      }
      if (String(sql).includes('UPDATE users SET preferences')) {
        return { rowCount: 1, rows: [{ id: USER_ID }] };
      }
      return { rows: [], rowCount: 0 };
    });

    const res = await request(buildAuthApp())
      .put('/api/auth/preferences')
      .send({ displayCurrency: 'cad' });

    expect(res.status).toBe(200);
    expect(res.body.preferences.displayCurrency).toBe('CAD');
  });
});
