import { beforeEach, describe, expect, it, vi } from 'vitest';

const resolve4 = vi.fn();
const resolve6 = vi.fn();
const resolveCname = vi.fn();

vi.mock('dns', () => ({
  promises: {
    resolve4: (...args: unknown[]) => resolve4(...args),
    resolve6: (...args: unknown[]) => resolve6(...args),
    resolveCname: (...args: unknown[]) => resolveCname(...args),
  },
}));

import { hostnamePointsAtServer } from '../../api/lib/platformDns.js';

describe('custom domain verify', () => {
  beforeEach(() => {
    resolve4.mockReset();
    resolve6.mockReset();
    resolveCname.mockReset();
    resolve6.mockRejectedValue(new Error('ENODATA'));
  });

  it('rejects hostnames that resolve to a different IP', async () => {
    resolve4.mockResolvedValue(['203.0.113.9']);
    resolveCname.mockRejectedValue(new Error('ENODATA'));
    const result = await hostnamePointsAtServer(
      'app.example.com',
      '198.51.100.10',
      '198-51-100-10.ip.example.com',
    );
    expect(result.ok).toBe(false);
    expect(result.resolved).toEqual(['203.0.113.9']);
  });

  it('accepts an A record that matches the server IPv4', async () => {
    resolve4.mockResolvedValue(['198.51.100.10']);
    resolveCname.mockRejectedValue(new Error('ENODATA'));
    const result = await hostnamePointsAtServer('app.example.com', '198.51.100.10', null);
    expect(result.ok).toBe(true);
  });

  it('accepts an AAAA record that matches the server IPv6', async () => {
    resolve4.mockRejectedValue(new Error('ENODATA'));
    resolve6.mockResolvedValue(['2600:3c00::f03c:91ff:fe24:3a2f']);
    resolveCname.mockRejectedValue(new Error('ENODATA'));
    const result = await hostnamePointsAtServer(
      'app.example.com',
      '198.51.100.10',
      null,
      '2600:3c00:0:0:f03c:91ff:fe24:3a2f',
    );
    expect(result.ok).toBe(true);
    expect(result.resolved).toEqual(['2600:3c00::f03c:91ff:fe24:3a2f']);
  });

  it('rejects when neither A nor AAAA matches', async () => {
    resolve4.mockResolvedValue(['203.0.113.9']);
    resolve6.mockResolvedValue(['2001:db8::1']);
    resolveCname.mockRejectedValue(new Error('ENODATA'));
    const result = await hostnamePointsAtServer(
      'app.example.com',
      '198.51.100.10',
      null,
      '2600:3c00::f03c:91ff:fe24:3a2f',
    );
    expect(result.ok).toBe(false);
    expect(result.resolved).toEqual(['203.0.113.9', '2001:db8::1']);
  });

  it('accepts a CNAME to the platform hostname even without A/AAAA', async () => {
    resolve4.mockRejectedValue(new Error('ENODATA'));
    resolve6.mockRejectedValue(new Error('ENODATA'));
    resolveCname.mockResolvedValue(['198-51-100-10.ip.example.com']);
    const result = await hostnamePointsAtServer(
      'app.example.com',
      '198.51.100.10',
      '198-51-100-10.ip.example.com',
      '2600:3c00::1',
    );
    expect(result.ok).toBe(true);
  });
});
