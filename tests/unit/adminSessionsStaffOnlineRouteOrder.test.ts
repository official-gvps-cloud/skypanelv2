import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/middleware/auth.js', () => ({
  authenticateToken: (req: any, _res: any, next: () => void) => {
    req.user = { id: 'admin-1', role: 'admin' };
    next();
  },
  requireAdmin: (_req: any, _res: any, next: () => void) => next(),
}));

vi.mock('../../api/lib/clientBaseUrl.js', () => ({
  resolveClientBaseUrl: () => 'https://panel.example.com',
}));

import sessionsRouter from '../../api/routes/admin/sessions.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  // Mirrors the real mount in api/routes/admin/index.ts:
  //   router.use("/sessions", sessionsRouter)
  app.use('/api/admin/sessions', sessionsRouter);
  return app;
}

const rollupRow = {
  id: 'admin-1',
  name: 'Admin One',
  email: 'admin@example.com',
  status: 'active',
  session_count: 2,
  earliest_session_at: '2026-10-05T06:12:44.123Z',
  latest_activity_at: '2026-10-05T07:58:12.000Z',
  active_now: true,
};

const sessionDetailRow = {
  staff_id: 'admin-1',
  session_id: '11111111-1111-4111-8111-111111111111',
  browser: 'Chrome',
  os: 'macOS',
  ip_address: '203.0.113.10',
  user_agent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
  last_active_at: '2026-10-05T07:58:12.000Z',
  created_at: '2026-10-05T06:12:44.123Z',
};

describe('GET /api/admin/sessions/staff-online route ordering', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
  });

  it('resolves the staff-online aggregate route instead of the "/:userId" detail route', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      // (A) per-staff rollup
      if (sql.includes('FROM users u') && sql.includes("role = 'admin'") && sql.includes('GROUP BY')) {
        return { rows: [rollupRow] };
      }
      // (B) per-session detail rows
      if (sql.includes('staff_id')) {
        return { rows: [sessionDetailRow] };
      }
      // (C) total admin headcount
      if (sql.includes('COUNT(*)')) {
        return { rows: [{ total: 4 }] };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get('/api/admin/sessions/staff-online');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.staff)).toBe(true);
    expect(res.body.staff).toHaveLength(1);
    expect(res.body.staff[0]).toMatchObject({
      id: 'admin-1',
      name: 'Admin One',
      email: 'admin@example.com',
      role: 'admin',
      status: 'active',
      isSelf: true,
      sessionCount: 2,
      earliestSessionAt: '2026-10-05T06:12:44.123Z',
      latestActivityAt: '2026-10-05T07:58:12.000Z',
      activeNow: true,
    });
    expect(res.body.staff[0].sessions).toHaveLength(1);
    expect(res.body.staff[0].sessions[0]).toMatchObject({
      id: '11111111-1111-4111-8111-111111111111',
      browser: 'Chrome',
      os: 'macOS',
      ipAddress: '203.0.113.10',
      lastActiveAt: '2026-10-05T07:58:12.000Z',
      createdAt: '2026-10-05T06:12:44.123Z',
    });
    expect(res.body.summary).toEqual({
      activeInLast15Minutes: 1,
      staffWithActiveSessions: 1,
      totalActiveSessions: 2,
      totalStaff: 4,
    });
    expect(res.body.viewer).toEqual({ userId: 'admin-1', currentSessionId: null });

    // The aggregate SQL actually ran (a 400 from the "/:userId" UUID
    // validator would never have issued it).
    expect(mockedQuery).toHaveBeenCalledWith(expect.stringContaining('staff_id'));
  });

  it('still resolves a UUID user id via the "/:userId" detail route', async () => {
    mockedQuery.mockImplementation(async () => ({ rows: [] }));

    const res = await request(makeApp()).get('/api/admin/sessions/22222222-2222-4222-8222-222222222222');

    expect(res.status).toBe(200);
    expect(res.body.sessions).toEqual([]);
  });
});
