import { describe, expect, it } from 'vitest';

import { getWorkspaceTitle } from '@/lib/workspaceTitle';

const SERVER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const APP_ID = '11111111-2222-3333-4444-555555555555';

describe('getWorkspaceTitle', () => {
  it('uses the list title on /app-platform', () => {
    expect(getWorkspaceTitle('/app-platform')).toBe('App Platform');
  });

  it('does not let a trailing-slash detail prefix steal list titles', () => {
    expect(getWorkspaceTitle('/vps')).toBe('VPS Instances');
    expect(getWorkspaceTitle('/hosting')).toBe('Web Hosting');
    expect(getWorkspaceTitle('/organizations')).toBe('Organizations');
  });

  it('prefers the longest path override on an app tab URL', () => {
    expect(
      getWorkspaceTitle(`/app-platform/${SERVER_ID}/apps/${APP_ID}/overview`, [
        { path: `/app-platform/${SERVER_ID}`, label: 'prod-n8n' },
        { path: `/app-platform/${SERVER_ID}/apps/${APP_ID}`, label: 'n8n' },
      ]),
    ).toBe('n8n');
  });

  it('uses the server label on a server tab URL', () => {
    expect(
      getWorkspaceTitle(`/app-platform/${SERVER_ID}/apps`, [
        { path: `/app-platform/${SERVER_ID}`, label: 'prod-n8n' },
      ]),
    ).toBe('prod-n8n');
  });
});
