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

vi.mock('../../api/services/linodeService.js', () => ({
  linodeService: {},
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(async () => undefined),
}));

import { BillingService } from '../../api/services/billingService.js';

const queryMock = mockedQuery as Mock;

describe('hourly VPS billing skips App Platform included instances', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters configuration.billingMode = platform_included from the due list', async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (String(sql).includes('attname')) {
        return { rows: [{ exists: true }] };
      }
      if (String(sql).includes('FROM vps_instances')) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    await BillingService.runHourlyBilling();

    const dueSql = queryMock.mock.calls
      .map((c) => String(c[0]))
      .find((sql) => sql.includes('FROM vps_instances') && sql.includes('hourly_rate'));
    expect(dueSql).toBeTruthy();
    expect(dueSql).toMatch(/billingMode/);
    expect(dueSql).toMatch(/platform_included/);
  });

  it('keeps the skip in the locked bill path as well', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/billingService.ts'),
      'utf8',
    );
    expect(src).toMatch(/cfg\.billingMode === 'platform_included'/);
  });

  it('excludes platform_included VMs from the billing summary active count', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/billingService.ts'),
      'utf8',
    );
    const summaryIdx = src.indexOf('static async getBillingSummary');
    expect(summaryIdx).toBeGreaterThan(-1);
    const summary = src.slice(summaryIdx, summaryIdx + 3500);
    expect(summary).toMatch(/billingMode/);
    expect(summary).toMatch(/platform_included/);
  });
});
