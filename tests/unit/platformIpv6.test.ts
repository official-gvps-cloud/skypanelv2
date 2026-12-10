import { describe, expect, it } from 'vitest';
import {
  ipv6AddressesEqual,
  normalizeIpv6Address,
  publicIpv6FromInstanceIps,
  publicIpv6FromLinodeInstance,
} from '../../api/lib/platformIpv6.js';

describe('platform IPv6 helpers', () => {
  it('strips the Linode /64 suffix from instance.ipv6', () => {
    expect(publicIpv6FromLinodeInstance({ ipv6: '2600:3c00::f03c:91ff:fe24:3a2f/64' })).toBe(
      '2600:3c00::f03c:91ff:fe24:3a2f',
    );
  });

  it('reads SLAAC from getLinodeInstanceIPs', () => {
    expect(
      publicIpv6FromInstanceIps({
        ipv6: { slaac: { address: '2600:3c00::f03c:91ff:fe24:3a2f', prefix: 64 } },
      }),
    ).toBe('2600:3c00::f03c:91ff:fe24:3a2f');
  });

  it('rejects IPv4 and empty values', () => {
    expect(normalizeIpv6Address('198.51.100.10')).toBeNull();
    expect(normalizeIpv6Address('')).toBeNull();
    expect(publicIpv6FromLinodeInstance({ ipv6: '' })).toBeNull();
    expect(publicIpv6FromInstanceIps({ ipv6: {} })).toBeNull();
  });

  it('compares compressed and expanded IPv6 as equal', () => {
    expect(
      ipv6AddressesEqual('2600:3c00::f03c:91ff:fe24:3a2f', '2600:3c00:0:0:f03c:91ff:fe24:3a2f'),
    ).toBe(true);
    expect(ipv6AddressesEqual('2600:3c00::1', '2001:db8::1')).toBe(false);
  });
});
