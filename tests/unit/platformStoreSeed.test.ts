import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/platformAppService.js', () => ({
  PlatformAppError: class PlatformAppError extends Error {},
  createPlatformApp: vi.fn(),
  enqueueDeploy: vi.fn(),
  getOrgServer: vi.fn(),
}));

vi.mock('../../api/services/platformJobs.js', () => ({
  enqueuePlatformJob: vi.fn(),
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(),
}));

// Keep the real compose validation by default; the skip test (last in the
// file) overrides it to throw, so no restore is needed.
vi.mock('../../api/lib/platformCompose.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/lib/platformCompose.js')>();
  return { ...actual, inspectComposeTemplate: vi.fn(actual.inspectComposeTemplate) };
});

import { seedBuiltinTemplates, resetBuiltinTemplates, listStoreTemplates } from '../../api/services/platformStoreService.js';
import { inspectComposeTemplate } from '../../api/lib/platformCompose.js';
import { PLATFORM_STORE_CATALOG } from '../../api/lib/platformStoreCatalog.js';

const queryMock = mockedQuery as Mock;
const inspectMock = inspectComposeTemplate as unknown as Mock;
const CATALOG_SIZE = PLATFORM_STORE_CATALOG.length;
const COMPOSE_COUNT = PLATFORM_STORE_CATALOG.filter((e) => e.installType === 'compose').length;

const insertCalls = () => queryMock.mock.calls.filter((c) => String(c[0]).includes('INSERT INTO platform_templates'));
const deactivateCalls = () =>
  queryMock.mock.calls.filter((c) => String(c[0]).includes('SET is_active = false') && String(c[0]).includes('version <>'));
const selectCalls = () =>
  queryMock.mock.calls.filter((c) => /^SELECT/i.test(String(c[0]).trim()) && String(c[0]).includes('FROM platform_templates'));

describe('built-in catalog seeding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  it('seed is insert-only and never overwrites existing rows', async () => {
    // rowCount 0 = every INSERT hit a conflict and was skipped (DO NOTHING).
    const result = await seedBuiltinTemplates();

    expect(result.synced).toBe(CATALOG_SIZE);
    expect(result.skipped).toHaveLength(0);
    const inserts = insertCalls();
    expect(inserts).toHaveLength(CATALOG_SIZE);
    for (const call of inserts) {
      const sql = String(call[0]);
      expect(sql).toContain('ON CONFLICT (slug, version) DO NOTHING');
      expect(sql).not.toContain('DO UPDATE');
    }
    // No fresh insert → the version-supersede deactivation must not fire.
    expect(deactivateCalls()).toHaveLength(0);
  });

  it('seed archives other versions of a slug only when the catalog row was freshly inserted', async () => {
    // rowCount 1 = every INSERT actually wrote the row.
    queryMock.mockResolvedValue({ rows: [], rowCount: 1 });

    await seedBuiltinTemplates();

    const deactivations = deactivateCalls();
    expect(deactivations).toHaveLength(CATALOG_SIZE);
    for (const call of deactivations) {
      const sql = String(call[0]);
      expect(sql).toContain('is_builtin = true');
      expect(sql).toContain('version <> $2');
    }
  });

  it('reset restores built-ins to file defaults and makes the catalog version active', async () => {
    queryMock.mockResolvedValue({ rows: [], rowCount: 1 });

    await resetBuiltinTemplates();

    const inserts = insertCalls();
    expect(inserts).toHaveLength(CATALOG_SIZE);
    for (const call of inserts) {
      const sql = String(call[0]);
      expect(sql).toContain('DO UPDATE SET');
      expect(sql).toContain('WHERE platform_templates.is_builtin = true');
      expect(sql).toContain('is_active = true');
    }
    expect(deactivateCalls()).toHaveLength(CATALOG_SIZE);
  });

  it('lazily seeds when the store query finds zero active rows', async () => {
    await listStoreTemplates();

    expect(selectCalls()).toHaveLength(2);
    expect(insertCalls()).toHaveLength(CATALOG_SIZE);
  });

  it('skips entries whose compose fails validation without touching their rows', async () => {
    inspectMock.mockImplementation(() => {
      throw new Error('bad compose');
    });

    const result = await seedBuiltinTemplates();

    expect(result.skipped).toHaveLength(COMPOSE_COUNT);
    expect(insertCalls()).toHaveLength(0);
    expect(deactivateCalls()).toHaveLength(0);
  });
});
