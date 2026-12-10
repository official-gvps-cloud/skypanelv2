import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

/**
 * Integration test: POST /api/auth/register fraud wiring.
 *
 * A blocked FraudLabsPro screen must return 403 with code 'fraud_blocked'
 * and never create the account. Persistence of the IP decision lives inside
 * FraudLabsProService, not the route.
 */

let registerFraudResult: any = null;
vi.mock('../../api/services/fraudLabsProService.js', () => ({
  FraudLabsProService: {
    screenRegistration: async () => registerFraudResult,
    screenPayment: async () => registerFraudResult,
  },
}));

vi.mock('../../api/services/authService.js', () => ({
  AuthService: { register: async () => { throw new Error('should not be reached when blocked'); } },
  EmailNotVerifiedError: class EmailNotVerifiedError extends Error {},
}));

vi.mock('../../api/services/platformSettingsService.js', () => ({
  getPlatformSetting: async () => null,
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: async () => undefined,
}));

vi.mock('../../api/lib/ipDetection.js', () => ({
  getClientIP: () => ({ ip: '198.51.100.7' }),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: async () => ({ rows: [] }),
  transaction: async <T>(_fn: (c: unknown) => Promise<T>) => undefined as unknown as T,
}));

import authRouter from '../../api/routes/auth.js';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRouter);
  return app;
}

const validBody = {
  email: 'newuser@example.com',
  password: 'ValidPass1!',
  firstName: 'New',
  lastName: 'User',
};

beforeEach(() => {
  registerFraudResult = null;
});

describe('POST /api/auth/register — fraud source-block wiring', () => {
  it('returns 403 on a VPN reject', async () => {
    registerFraudResult = {
      action: 'blocked',
      reason: 'VPN usage detected',
      isVpn: true,
      checkId: 'check-1',
      score: 30,
      status: 'reject',
    };

    const res = await request(buildApp()).post('/api/auth/register').send(validBody);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
    expect(res.body.reason).toBe('VPN usage detected');
  });

  it('returns 403 on a score-based reject', async () => {
    registerFraudResult = {
      action: 'blocked',
      reason: 'Fraud score 95 exceeds threshold 80',
      isVpn: false,
      isProxy: false,
      isTor: false,
      score: 95,
      checkId: 'check-2',
    };

    const res = await request(buildApp()).post('/api/auth/register').send(validBody);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('fraud_blocked');
  });
});
