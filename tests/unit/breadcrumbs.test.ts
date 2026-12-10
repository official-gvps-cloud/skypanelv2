import { describe, expect, it } from 'vitest';

import { generateBreadcrumbs } from '@/lib/breadcrumbs';

const SERVER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const APP_ID = '11111111-2222-3333-4444-555555555555';

function labels(pathname: string, overrides?: { path: string; label: string }[]) {
  return generateBreadcrumbs(pathname, overrides).map((crumb) => crumb.label);
}

describe('generateBreadcrumbs', () => {
  it('keeps dashboard as a single crumb', () => {
    expect(labels('/dashboard')).toEqual(['Dashboard']);
  });

  it('labels the App Platform list once', () => {
    expect(labels('/app-platform')).toEqual(['Dashboard', 'App Platform']);
  });

  it('uses the server label, not a second App Platform crumb', () => {
    expect(
      labels(`/app-platform/${SERVER_ID}/apps`, [
        { path: `/app-platform/${SERVER_ID}`, label: 'prod-n8n' },
      ]),
    ).toEqual(['Dashboard', 'App Platform', 'prod-n8n', 'Apps']);
  });

  it('does not fall back to the list label when the server name is unknown', () => {
    expect(labels(`/app-platform/${SERVER_ID}/apps`)).toEqual([
      'Dashboard',
      'App Platform',
      'App Server',
      'Apps',
    ]);
  });

  it('builds the app detail trail without repeating App Platform or the app name', () => {
    const pathname = `/app-platform/${SERVER_ID}/apps/${APP_ID}/overview`;
    expect(
      labels(pathname, [
        { path: `/app-platform/${SERVER_ID}`, label: 'prod-n8n' },
        { path: `/app-platform/${SERVER_ID}/apps/${APP_ID}`, label: 'n8n' },
      ]),
    ).toEqual(['Dashboard', 'App Platform', 'prod-n8n', 'Apps', 'n8n']);
  });

  it('still shows the app name once when name equals slug', () => {
    const pathname = `/app-platform/${SERVER_ID}/apps/${APP_ID}/environment`;
    expect(
      labels(pathname, [
        { path: `/app-platform/${SERVER_ID}`, label: 'n8n' },
        { path: `/app-platform/${SERVER_ID}/apps/${APP_ID}`, label: 'n8n' },
      ]),
    ).toEqual(['Dashboard', 'App Platform', 'n8n', 'Apps', 'n8n']);
  });

  it('marks the app name as the active leaf on a tab URL', () => {
    const crumbs = generateBreadcrumbs(`/app-platform/${SERVER_ID}/apps/${APP_ID}/settings`, [
      { path: `/app-platform/${SERVER_ID}`, label: 'prod-n8n' },
      { path: `/app-platform/${SERVER_ID}/apps/${APP_ID}`, label: 'n8n' },
    ]);
    expect(crumbs.at(-1)).toMatchObject({
      label: 'n8n',
      href: `/app-platform/${SERVER_ID}/apps/${APP_ID}`,
      isActive: true,
    });
    expect(crumbs.filter((crumb) => crumb.isActive)).toHaveLength(1);
  });

  it('keeps the VPS instance override without repeating the list label', () => {
    expect(
      labels(`/vps/${SERVER_ID}/ssh`, [{ path: `/vps/${SERVER_ID}`, label: 'VPS: web-1' }]),
    ).toEqual(['Dashboard', 'VPS', 'VPS: web-1', 'Ssh']);
  });

  it('still skips invoice as a prefix before an id', () => {
    expect(
      labels(`/billing/invoice/${APP_ID}`, [
        { path: `/billing/invoice/${APP_ID}`, label: 'Invoice INV-9' },
      ]),
    ).toEqual(['Dashboard', 'Billing', 'Invoice INV-9']);
  });
});
