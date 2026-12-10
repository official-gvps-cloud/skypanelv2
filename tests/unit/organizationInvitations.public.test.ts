/**
 * Regression: org invitation validate + decline must work without a session.
 *
 * These routes sit above router.use(authenticateToken). If they fall behind
 * global auth again, invitees see "Unable to Process Invitation" on the
 * email link. Accept remains authenticated.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const mockValidateInvitation = vi.fn();
const mockDeclineInvitation = vi.fn();
const mockAcceptInvitation = vi.fn();
const mockQuery = vi.fn();

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  transaction: async (fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: mockQuery }),
}));

vi.mock('../../api/services/invitations.js', () => ({
  InvitationService: {
    validateInvitation: (...args: unknown[]) => mockValidateInvitation(...args),
    declineInvitation: (...args: unknown[]) => mockDeclineInvitation(...args),
    acceptInvitation: (...args: unknown[]) => mockAcceptInvitation(...args),
    createInvitation: vi.fn(),
    getPendingInvitations: vi.fn(),
    cancelInvitation: vi.fn(),
    getInvitationById: vi.fn(),
  },
}));

vi.mock('../../api/services/activityFeed.js', () => ({
  ActivityFeedService: {
    createActivity: vi.fn(),
    createActivities: vi.fn(),
  },
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(),
}));

vi.mock('../../api/services/egressBillingService.js', () => ({
  EgressBillingService: {},
}));

vi.mock('../../api/services/egressCreditService.js', () => ({
  getEgressCreditBalanceDetails: vi.fn(),
  getEgressCreditPurchaseHistory: vi.fn(),
  getAvailableCreditPacks: vi.fn(),
  purchaseEgressCredits: vi.fn(),
}));

vi.mock('../../api/services/roles.js', () => ({
  ALL_PERMISSIONS: [],
  PREDEFINED_ROLES: {},
  RoleService: {
    parsePermissions: (p: unknown) => p,
    isValidPermission: () => true,
  },
}));

vi.mock('../../api/lib/clientBaseUrl.js', () => ({
  resolveClientBaseUrl: () => 'https://example.com',
}));

vi.mock('../../api/middleware/rateLimiting.js', () => {
  const passthrough = (_req: unknown, _res: unknown, next: () => void) => next();
  return {
    createCustomRateLimiter: () => passthrough,
    apiKeyMutationRateLimiter: passthrough,
    contactFormRateLimiter: passthrough,
    registerRateLimiter: passthrough,
    smartRateLimit: passthrough,
    adminMutationRateLimiter: passthrough,
  };
});

vi.mock('../../api/middleware/permissions.js', () => ({
  requirePermission: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

// Real-ish auth: only attach user when Authorization is present.
// Public invitation routes never hit this middleware.
vi.mock('../../api/middleware/auth.js', async () => {
  const actual = await vi.importActual<typeof import('../../api/middleware/auth.js')>(
    '../../api/middleware/auth.js',
  );
  return {
    ...actual,
    authenticateToken: (req: any, res: any, next: () => void) => {
      const header = req.headers?.authorization;
      if (!header || !String(header).startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Access token required' });
      }
      req.user = {
        id: '11111111-1111-1111-1111-111111111111',
        email: 'invitee@example.com',
        role: 'user',
        organizationId: '22222222-2222-2222-2222-222222222222',
      };
      req.auth = { token: 'test-token', isImpersonating: false, jti: 'jti-test' };
      next();
    },
  };
});

import organizationRoutes from '../../api/routes/organizations.js';

const SAMPLE_TOKEN = 'a5239d25424b9b4f1ba754aa12fa9d95635b8252ebd497a0694ed922ee7665a9';

const sampleInvitation = {
  id: 'inv-1',
  organization_id: 'org-1',
  organization_name: 'GVPS.Cloud',
  invited_email: 'invitee@example.com',
  role_id: 'role-1',
  role_name: 'member',
  inviter_id: 'user-1',
  inviter_name: 'Owner',
  inviter_email: 'owner@example.com',
  token: SAMPLE_TOKEN,
  status: 'pending',
  expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/organizations', organizationRoutes);
  return app;
}

describe('organization invitations — public validate/decline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockValidateInvitation.mockResolvedValue(sampleInvitation);
    mockDeclineInvitation.mockResolvedValue(undefined);
    mockAcceptInvitation.mockResolvedValue({ organization_id: 'org-1' });
  });

  it('GET /invitations/:token succeeds without auth', async () => {
    const res = await request(buildApp())
      .get(`/api/organizations/invitations/${SAMPLE_TOKEN}`)
      .expect(200);

    expect(mockValidateInvitation).toHaveBeenCalledWith(SAMPLE_TOKEN);
    expect(res.body.organization_name).toBe('GVPS.Cloud');
    expect(res.body.invited_email).toBe('invitee@example.com');
    expect(res.body.token).toBe(SAMPLE_TOKEN);
  });

  it('POST /invitations/:token/decline succeeds without auth', async () => {
    const res = await request(buildApp())
      .post(`/api/organizations/invitations/${SAMPLE_TOKEN}/decline`)
      .expect(200);

    expect(mockDeclineInvitation).toHaveBeenCalledWith(SAMPLE_TOKEN);
    expect(res.body.message).toMatch(/declined/i);
  });

  it('POST /invitations/:token/accept still requires auth', async () => {
    await request(buildApp())
      .post(`/api/organizations/invitations/${SAMPLE_TOKEN}/accept`)
      .expect(401);

    expect(mockAcceptInvitation).not.toHaveBeenCalled();
  });

  it('POST /invitations/:token/accept works with Bearer token', async () => {
    const res = await request(buildApp())
      .post(`/api/organizations/invitations/${SAMPLE_TOKEN}/accept`)
      .set('Authorization', 'Bearer test-jwt')
      .expect(200);

    expect(mockAcceptInvitation).toHaveBeenCalledWith(
      SAMPLE_TOKEN,
      '11111111-1111-1111-1111-111111111111',
    );
    expect(res.body.organization_id).toBe('org-1');
  });

  it('GET /invitations/:token maps service errors to 400', async () => {
    mockValidateInvitation.mockRejectedValue(new Error('Invitation has expired'));

    const res = await request(buildApp())
      .get(`/api/organizations/invitations/${SAMPLE_TOKEN}`)
      .expect(400);

    expect(res.body.error).toMatch(/expired/i);
  });
});
