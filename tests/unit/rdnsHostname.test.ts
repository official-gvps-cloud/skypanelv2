import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const { mockedQuery } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

import {
  appPlatformHostname,
  hyphenatedIpv4,
  inspectRdnsBaseDomain,
  invalidateRdnsBaseCache,
  rdnsFqdn,
  requireRdnsBaseDomain,
  resolveRdnsBaseDomain,
} from '../../api/lib/rdnsHostname.js';

const queryMock = mockedQuery as Mock;

describe('rdnsFqdn', () => {
  beforeEach(() => {
    invalidateRdnsBaseCache();
    queryMock.mockReset();
  });

  afterEach(() => {
    invalidateRdnsBaseCache();
  });

  it('hyphenates IPv4 the same way VPS PTR records do', () => {
    expect(hyphenatedIpv4('139.162.12.34')).toBe('139-162-12-34');
    expect(rdnsFqdn('139.162.12.34', 'ip.example.com')).toBe('139-162-12-34.ip.example.com');
    expect(rdnsFqdn('139.162.12.34', 'IP.Example.com')).toBe('139-162-12-34.ip.example.com');
  });

  it('builds app hostnames as slug.rdns_hostname', () => {
    expect(appPlatformHostname('web', '139-162-12-34.ip.example.com')).toBe(
      'web.139-162-12-34.ip.example.com',
    );
  });

  it('fails closed on placeholder or blank env when networking_config is empty', async () => {
    const prev = process.env.RDNS_BASE_DOMAIN;
    queryMock.mockResolvedValue({ rows: [] });
    process.env.RDNS_BASE_DOMAIN = 'ip.rev.example.com';
    expect(await resolveRdnsBaseDomain()).toBeNull();
    await expect(requireRdnsBaseDomain()).rejects.toThrow(/rDNS base domain/);
    invalidateRdnsBaseCache();
    process.env.RDNS_BASE_DOMAIN = '';
    expect(await resolveRdnsBaseDomain()).toBeNull();
    if (prev === undefined) delete process.env.RDNS_BASE_DOMAIN;
    else process.env.RDNS_BASE_DOMAIN = prev;
  });

  it('uses networking_config over a placeholder env value', async () => {
    const prev = process.env.RDNS_BASE_DOMAIN;
    process.env.RDNS_BASE_DOMAIN = 'ip.rev.example.com';
    queryMock.mockResolvedValue({ rows: [{ rdns_base_domain: 'ip.example.com' }] });
    expect(await resolveRdnsBaseDomain()).toBe('ip.example.com');
    if (prev === undefined) delete process.env.RDNS_BASE_DOMAIN;
    else process.env.RDNS_BASE_DOMAIN = prev;
  });

  it('rejects a placeholder in both env and networking_config', async () => {
    const prev = process.env.RDNS_BASE_DOMAIN;
    process.env.RDNS_BASE_DOMAIN = 'ip.rev.example.com';
    queryMock.mockResolvedValue({ rows: [{ rdns_base_domain: 'ip.rev.yourdomain.com' }] });
    expect(await resolveRdnsBaseDomain()).toBeNull();
    if (prev === undefined) delete process.env.RDNS_BASE_DOMAIN;
    else process.env.RDNS_BASE_DOMAIN = prev;
  });

  it('inspects source=database when networking_config has a real zone', async () => {
    const prev = process.env.RDNS_BASE_DOMAIN;
    process.env.RDNS_BASE_DOMAIN = 'ip.rev.example.com';
    queryMock.mockResolvedValue({ rows: [{ rdns_base_domain: 'ip.example.com' }] });
    expect(await inspectRdnsBaseDomain()).toEqual({ domain: 'ip.example.com', source: 'database' });
    if (prev === undefined) delete process.env.RDNS_BASE_DOMAIN;
    else process.env.RDNS_BASE_DOMAIN = prev;
  });

  it('inspects source=environment when the DB is empty and env is usable', async () => {
    const prev = process.env.RDNS_BASE_DOMAIN;
    process.env.RDNS_BASE_DOMAIN = 'ip.gvps.cloud';
    queryMock.mockResolvedValue({ rows: [] });
    expect(await inspectRdnsBaseDomain()).toEqual({ domain: 'ip.gvps.cloud', source: 'environment' });
    if (prev === undefined) delete process.env.RDNS_BASE_DOMAIN;
    else process.env.RDNS_BASE_DOMAIN = prev;
  });

  it('inspects source=none when both DB and env are placeholders', async () => {
    const prev = process.env.RDNS_BASE_DOMAIN;
    process.env.RDNS_BASE_DOMAIN = 'ip.rev.example.com';
    queryMock.mockResolvedValue({ rows: [] });
    expect(await inspectRdnsBaseDomain()).toEqual({ domain: null, source: 'none' });
    if (prev === undefined) delete process.env.RDNS_BASE_DOMAIN;
    else process.env.RDNS_BASE_DOMAIN = prev;
  });

  it('tells operators to set the zone in Admin → Networking', async () => {
    const prev = process.env.RDNS_BASE_DOMAIN;
    queryMock.mockResolvedValue({ rows: [] });
    process.env.RDNS_BASE_DOMAIN = '';
    await expect(requireRdnsBaseDomain()).rejects.toThrow(/Admin → Networking/);
    if (prev === undefined) delete process.env.RDNS_BASE_DOMAIN;
    else process.env.RDNS_BASE_DOMAIN = prev;
  });
});
