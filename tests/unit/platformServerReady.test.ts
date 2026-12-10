import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery, mockedLogActivity } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedLogActivity: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: mockedLogActivity,
}));

vi.mock('../../api/services/platformBillingService.js', () => ({
  PlatformBillingService: {},
}));

import {
  maybeLogPlatformServerReady,
  reconcileStuckInstallingServers,
} from '../../api/services/platformJobs.js';

const queryMock = mockedQuery as Mock;

describe('maybeLogPlatformServerReady', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedLogActivity.mockResolvedValue(undefined);
  });

  it('logs platform.server.ready when installing flips to ready', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        status: 'ready',
        created_by: 'user-1',
        organization_id: 'org-1',
        label: 'web-1',
      }],
    });

    await maybeLogPlatformServerReady('srv-1', 'installing', 'org-1');

    expect(String(queryMock.mock.calls[0][0])).toMatch(/id = \$1 AND organization_id = \$2/);
    expect(queryMock.mock.calls[0][1]).toEqual(['srv-1', 'org-1']);
    expect(mockedLogActivity).toHaveBeenCalledWith({
      userId: 'user-1',
      organizationId: 'org-1',
      eventType: 'platform.server.ready',
      entityType: 'platform_server',
      entityId: 'srv-1',
      message: 'Agent is ready on web-1',
      status: 'success',
    });
  });

  it('does not log when the previous status was already ready', async () => {
    await maybeLogPlatformServerReady('srv-1', 'ready', 'org-1');
    expect(queryMock).not.toHaveBeenCalled();
    expect(mockedLogActivity).not.toHaveBeenCalled();
  });

  it('does not query by server id alone when organization id is missing', async () => {
    await maybeLogPlatformServerReady('srv-1', 'installing', '');
    expect(queryMock).not.toHaveBeenCalled();
    expect(mockedLogActivity).not.toHaveBeenCalled();
  });

  it('does not log when the row is still installing', async () => {
    queryMock.mockResolvedValueOnce({
      rows: [{
        status: 'installing',
        created_by: 'user-1',
        organization_id: 'org-1',
        label: 'web-1',
      }],
    });

    await maybeLogPlatformServerReady('srv-1', 'installing', 'org-1');
    expect(mockedLogActivity).not.toHaveBeenCalled();
  });
});

describe('reconcileStuckInstallingServers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedLogActivity.mockResolvedValue(undefined);
  });

  it('emits ready for each healed installing row', async () => {
    queryMock
      .mockResolvedValueOnce({
        rows: [{ id: 'srv-1', status: 'ready', last_heartbeat_at: '2026-01-01', organization_id: 'org-1' }],
      })
      .mockResolvedValueOnce({
        rows: [{
          status: 'ready',
          created_by: 'user-1',
          organization_id: 'org-1',
          label: 'web-1',
        }],
      });

    const rows = await reconcileStuckInstallingServers('srv-1');
    expect(rows).toHaveLength(1);
    expect(mockedLogActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'platform.server.ready',
        entityId: 'srv-1',
        userId: 'user-1',
      }),
    );
  });
});
