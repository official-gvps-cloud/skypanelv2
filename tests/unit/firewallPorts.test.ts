import { describe, expect, it } from 'vitest';
import {
  collectInboundAcceptPorts,
  firewallHasAnyInboundPort,
  parsePortSpec,
} from '../../src/lib/firewallPorts.js';
import type { OrgFirewall } from '../../src/hooks/useFirewalls.js';

describe('parsePortSpec', () => {
  it('parses a single port', () => {
    expect(parsePortSpec('22')).toEqual([22]);
  });

  it('parses a comma list', () => {
    expect(parsePortSpec('22,80,443')).toEqual([22, 80, 443]);
  });

  it('parses an inclusive range', () => {
    expect(parsePortSpec('8080-8082')).toEqual([8080, 8081, 8082]);
  });

  it('ignores blank and invalid tokens', () => {
    expect(parsePortSpec(' 22 , nope, 0, 65536, 80 ')).toEqual([22, 80]);
  });
});

describe('collectInboundAcceptPorts', () => {
  it('returns sorted unique ports from ACCEPT inbound rules only', () => {
    expect(
      collectInboundAcceptPorts({
        inbound: [
          { protocol: 'TCP', ports: '443,22', action: 'ACCEPT' },
          { protocol: 'TCP', ports: '22-24', action: 'ACCEPT' },
          { protocol: 'TCP', ports: '8080', action: 'DROP' },
        ],
      }),
    ).toEqual([22, 23, 24, 443]);
  });

  it('returns empty when no inbound rules', () => {
    expect(collectInboundAcceptPorts({ inbound: [] })).toEqual([]);
    expect(collectInboundAcceptPorts(undefined)).toEqual([]);
  });
});

describe('firewallHasAnyInboundPort', () => {
  const fw = (inbound: OrgFirewall['rules']['inbound']): OrgFirewall => ({
    id: 1,
    label: 'fw',
    status: 'enabled',
    unattached: true,
    devices: [],
    rules: { inbound_policy: 'DROP', outbound_policy: 'ACCEPT', inbound },
  });

  it('matches a single port', () => {
    expect(
      firewallHasAnyInboundPort(fw([{ ports: '443', action: 'ACCEPT' }]), [443]),
    ).toBe(true);
  });

  it('matches a port inside a range', () => {
    expect(
      firewallHasAnyInboundPort(fw([{ ports: '8000-8005', action: 'ACCEPT' }]), [8003]),
    ).toBe(true);
  });

  it('ignores DROP rules', () => {
    expect(
      firewallHasAnyInboundPort(fw([{ ports: '22', action: 'DROP' }]), [22]),
    ).toBe(false);
  });

  it('returns false when ports do not overlap', () => {
    expect(
      firewallHasAnyInboundPort(fw([{ ports: '80', action: 'ACCEPT' }]), [443]),
    ).toBe(false);
  });
});
