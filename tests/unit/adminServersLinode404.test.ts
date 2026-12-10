import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

const getLinodeInstance = vi.fn();
const getLinodeRegions = vi.fn(async () => [{ id: 'us-east', label: 'Newark' }]);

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

vi.mock('../../api/lib/providerTokens.js', () => ({
  normalizeProviderToken: vi.fn(async () => 'token'),
}));

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {
    getLinodeInstance: (...args: unknown[]) => getLinodeInstance(...args),
    getLinodeRegions: (...args: unknown[]) => getLinodeRegions(...args),
  },
}));

import adminServersRouter from '../../api/routes/admin/servers.js';

const baseRow = {
  id: 'vps-1',
  organization_id: 'org-1',
  plan_id: 'plan-1',
  provider_instance_id: '102873758',
  label: 'orphan-vps',
  status: 'running',
  ip_address: '203.0.113.10',
  configuration: {},
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  organization_name: 'Test Org',
  organization_slug: 'test-org',
  owner_id: 'user-1',
  owner_name: 'Owner',
  owner_email: 'owner@example.com',
  plan_record_id: 'plan-1',
  plan_name: 'Nanode',
  plan_provider_plan_id: 'g6-nanode-1',
  plan_specifications: {},
  provider_id: 'prov-1',
  provider_name: 'Linode',
  provider_type: 'linode',
};

function make404Error() {
  const err: any = new Error('404 Not Found');
  err.status = 404;
  err.response = { status: 404, data: '404 Not Found' };
  return err;
}

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminServersRouter);
  return app;
}

describe('GET /api/admin/servers Linode 404 reconciliation', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    getLinodeInstance.mockReset();
    getLinodeRegions.mockClear();
  });

  it('marks a VPS deleted when Linode returns 404', async () => {
    getLinodeInstance.mockRejectedValueOnce(make404Error());

    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM vps_instances v')) {
        return { rows: [baseRow] };
      }
      if (sql.includes('FROM service_providers')) {
        return { rows: [{ id: 'prov-1', type: 'linode', api_key_encrypted: 'enc' }] };
      }
      if (sql.includes("SET status = 'deleted'")) {
        return { rows: [{ id: 'vps-1' }] };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get('/api/admin/servers');

    expect(res.status).toBe(200);
    expect(res.body.servers[0].status).toBe('deleted');
    expect(getLinodeInstance).toHaveBeenCalledWith(102873758);
    expect(
      mockedQuery.mock.calls.some(
        ([sql, params]) =>
          typeof sql === 'string' &&
          sql.includes("SET status = 'deleted'") &&
          params?.[0] === 'vps-1',
      ),
    ).toBe(true);
  });

  it('does not call Linode for rows already in audit-only deleted status', async () => {
    mockedQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM vps_instances v')) {
        return { rows: [{ ...baseRow, status: 'deleted' }] };
      }
      if (sql.includes('FROM service_providers')) {
        return { rows: [{ id: 'prov-1', type: 'linode', api_key_encrypted: 'enc' }] };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get('/api/admin/servers');

    expect(res.status).toBe(200);
    expect(getLinodeInstance).not.toHaveBeenCalled();
    expect(res.body.servers[0].status).toBe('deleted');
  });

  it('uses negative cache so duplicate provider IDs only hit Linode once', async () => {
    getLinodeInstance.mockRejectedValueOnce(make404Error());

    const rowTwo = { ...baseRow, id: 'vps-2', label: 'orphan-vps-2' };

    mockedQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM vps_instances v')) {
        return { rows: [baseRow, rowTwo] };
      }
      if (sql.includes('FROM service_providers')) {
        return { rows: [{ id: 'prov-1', type: 'linode', api_key_encrypted: 'enc' }] };
      }
      if (sql.includes("SET status = 'deleted'")) {
        return { rows: [{ id: params?.[0] }] };
      }
      return { rows: [] };
    });

    const res = await request(makeApp()).get('/api/admin/servers');

    expect(res.status).toBe(200);
    expect(getLinodeInstance).toHaveBeenCalledTimes(1);
    expect(res.body.servers.every((s: { status: string }) => s.status === 'deleted')).toBe(true);
  });
});
