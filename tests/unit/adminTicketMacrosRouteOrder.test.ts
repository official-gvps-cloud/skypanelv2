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

import adminTicketsRouter from '../../api/routes/admin/tickets.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminTicketsRouter);
  return app;
}

const macroRow = {
  id: 'macro-1',
  title: 'Welcome',
  body: 'Thanks for reaching out.',
  category: 'general',
  created_by: 'admin-1',
  created_by_name: 'Admin',
};

const ticketRow = {
  id: '11111111-1111-4111-8111-111111111111',
  subject: 'Test ticket',
  status: 'open',
  priority: 'medium',
  created_by: 'user-1',
  organization_id: 'org-1',
};

describe('GET /api/admin/tickets/macros route ordering', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
  });

  it('resolves the macros list route instead of the "/tickets/:id" detail route', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM support_ticket_macros')) {
        return { rows: [macroRow] };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get('/api/admin/tickets/macros');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ macros: [macroRow] });
  });

  it('still resolves a UUID ticket id via the "/tickets/:id" detail route', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM support_tickets st')) {
        return { rows: [ticketRow] };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get(`/api/admin/tickets/${ticketRow.id}`);

    expect(res.status).toBe(200);
    expect(res.body.ticket.id).toBe(ticketRow.id);
  });

  it('resolves the departments list route instead of the "/tickets/:id" detail route', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM support_ticket_departments')) {
        return {
          rows: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              slug: 'billing',
              name: 'Billing',
              description: null,
              is_active: true,
              display_order: 10,
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
              ticket_count: 2,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get('/api/admin/tickets/departments');

    expect(res.status).toBe(200);
    expect(res.body.departments).toHaveLength(1);
    expect(res.body.departments[0].slug).toBe('billing');
  });
});
