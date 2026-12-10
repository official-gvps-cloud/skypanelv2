import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/platformBillingService.js', () => ({
  PlatformBillingService: {},
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(),
}));

import { retargetArchivedBuiltinTemplate } from '../../api/services/platformAppService.js';

const queryMock = mockedQuery as Mock;

describe('retargetArchivedBuiltinTemplate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('remaps an archived builtin to the active same-slug version', async () => {
    queryMock
      .mockResolvedValueOnce({ rows: [{ slug: 'homepage', active_id: 'tmpl-v2' }] })
      .mockResolvedValueOnce({ rows: [] });

    const nextId = await retargetArchivedBuiltinTemplate({
      id: 'app-1',
      kind: 'template',
      template_id: 'tmpl-v1',
    });

    expect(nextId).toBe('tmpl-v2');
    const joinSql = String(queryMock.mock.calls[0][0]);
    expect(joinSql).toMatch(/FROM platform_templates cur/);
    expect(joinSql).toMatch(/cur\.is_builtin = true AND cur\.is_active = false/);
    expect(joinSql).toMatch(/act\.is_active = true AND act\.is_builtin = true/);
    expect(queryMock.mock.calls[0][1]).toEqual(['tmpl-v1']);

    const remapSql = String(queryMock.mock.calls[1][0]);
    expect(remapSql).toMatch(/UPDATE platform_apps SET template_id = \$2/);
    expect(queryMock.mock.calls[1][1]).toEqual(['app-1', 'tmpl-v2']);
  });

  it('no-ops when the bound template is still the active builtin', async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });

    const nextId = await retargetArchivedBuiltinTemplate({
      id: 'app-1',
      kind: 'template',
      template_id: 'tmpl-v1',
    });

    expect(nextId).toBeNull();
    expect(queryMock).toHaveBeenCalledTimes(1);
    const sqls = queryMock.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('UPDATE platform_apps SET template_id'))).toBe(false);
  });

  it('no-ops for non-template apps and missing ids', async () => {
    expect(await retargetArchivedBuiltinTemplate({ id: 'app-1', kind: 'git', template_id: 'tmpl-v1' })).toBeNull();
    expect(await retargetArchivedBuiltinTemplate({ id: 'app-1', kind: 'template' })).toBeNull();
    expect(await retargetArchivedBuiltinTemplate({ kind: 'template', template_id: 'tmpl-v1' })).toBeNull();
    expect(queryMock).not.toHaveBeenCalled();
  });
});
