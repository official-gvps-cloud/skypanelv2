import { describe, expect, it } from 'vitest';
import {
  assertProtectedInboundKept,
  assertRuleCountLimit,
  CustomerFirewallError,
  DEFAULT_INBOUND_RULES,
  isValidFirewallAddress,
  missingDefaultInboundRules,
  parseAddressList,
  parseCreateFirewallBody,
  parseFirewallAddresses,
  parseFirewallLabel,
  parseFirewallRule,
  parseFirewallRuleLabel,
  parsePortSpec,
  PLATFORM_PROTECTED_INBOUND_PORTS,
  uniqueRuleLabel,
  type FirewallRule,
} from '../../api/services/customerFirewallService.js';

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

describe('assertProtectedInboundKept', () => {
  const accept = (ports: string): FirewallRule => ({
    protocol: 'TCP',
    ports,
    action: 'ACCEPT',
    addresses: { ipv4: ['0.0.0.0/0'] },
  });

  it('passes when 22/80/443 each have an inbound TCP ACCEPT', () => {
    expect(() =>
      assertProtectedInboundKept(
        [accept('22'), accept('80'), accept('443')],
        PLATFORM_PROTECTED_INBOUND_PORTS,
      ),
    ).not.toThrow();
  });

  it('passes when a range covers a protected port', () => {
    expect(() =>
      assertProtectedInboundKept(
        [accept('22'), accept('80-443')],
        PLATFORM_PROTECTED_INBOUND_PORTS,
      ),
    ).not.toThrow();
  });

  it('rejects dropping inbound TCP 22', () => {
    expect(() =>
      assertProtectedInboundKept(
        [accept('80'), accept('443')],
        PLATFORM_PROTECTED_INBOUND_PORTS,
      ),
    ).toThrow(CustomerFirewallError);
    expect(() =>
      assertProtectedInboundKept(
        [accept('80'), accept('443')],
        PLATFORM_PROTECTED_INBOUND_PORTS,
      ),
    ).toThrow(/Inbound TCP 22 ACCEPT is required/);
  });

  it('ignores DROP rules and non-TCP', () => {
    expect(() =>
      assertProtectedInboundKept(
        [
          { protocol: 'TCP', ports: '22', action: 'DROP' },
          { protocol: 'UDP', ports: '80', action: 'ACCEPT' },
          accept('443'),
        ],
        PLATFORM_PROTECTED_INBOUND_PORTS,
      ),
    ).toThrow(/Inbound TCP 22 ACCEPT is required/);
  });

  it('does not require ports when the protected list is empty', () => {
    expect(() => assertProtectedInboundKept([], [])).not.toThrow();
    expect(() => assertProtectedInboundKept([accept('8080')], [])).not.toThrow();
  });
});

describe('missingDefaultInboundRules', () => {
  it('returns all defaults when inbound is empty', () => {
    expect(missingDefaultInboundRules([])).toEqual(DEFAULT_INBOUND_RULES);
  });

  it('omits ports that already have a TCP ACCEPT', () => {
    const missing = missingDefaultInboundRules([
      { protocol: 'TCP', ports: '22', action: 'ACCEPT' },
    ]);
    expect(missing.map((rule) => rule.ports)).toEqual(['80', '443']);
  });
});

describe('firewall address parsing', () => {
  it('splits comma and whitespace lists', () => {
    expect(parseAddressList('1.2.3.4/32, 10.0.0.0/8')).toEqual(['1.2.3.4/32', '10.0.0.0/8']);
  });

  it('accepts IPv4 and IPv6 addresses and CIDRs', () => {
    expect(isValidFirewallAddress('1.2.3.4', 'ipv4')).toBe(true);
    expect(isValidFirewallAddress('1.2.3.4/32', 'ipv4')).toBe(true);
    expect(isValidFirewallAddress('0.0.0.0/0', 'ipv4')).toBe(true);
    expect(isValidFirewallAddress('::/0', 'ipv6')).toBe(true);
    expect(isValidFirewallAddress('2001:db8::1', 'ipv6')).toBe(true);
    expect(isValidFirewallAddress('not-an-ip', 'ipv4')).toBe(false);
    expect(isValidFirewallAddress('1.2.3.4/99', 'ipv4')).toBe(false);
  });

  it('defaults to any when both families are empty', () => {
    expect(parseFirewallAddresses({})).toEqual({ ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] });
    expect(parseFirewallAddresses({ ipv4: '', ipv6: '' })).toEqual({
      ipv4: ['0.0.0.0/0'],
      ipv6: ['::/0'],
    });
  });

  it('omits an empty family when the other is set', () => {
    expect(parseFirewallAddresses({ ipv4: '1.2.3.4/32', ipv6: [] })).toEqual({
      ipv4: ['1.2.3.4/32'],
    });
  });

  it('rejects junk before Linode', () => {
    expect(() => parseFirewallAddresses({ ipv4: 'nope' })).toThrow(CustomerFirewallError);
    expect(() => parseFirewallAddresses({ ipv4: 'nope' })).toThrow(/Invalid IPv4/);
  });
});

describe('firewall rule labels', () => {
  it('omits blank labels', () => {
    expect(parseFirewallRuleLabel('')).toBeUndefined();
    expect(parseFirewallRuleLabel('  ')).toBeUndefined();
  });

  it('accepts Linode-shaped labels', () => {
    expect(parseFirewallRuleLabel('ssh')).toBe('ssh');
    expect(parseFirewallRuleLabel('https')).toBe('https');
    expect(parseFirewallRuleLabel('game-server')).toBe('game-server');
  });

  it('rejects short, spaced, or consecutive-separator labels', () => {
    expect(() => parseFirewallRuleLabel('ab')).toThrow(/3–32/);
    expect(() => parseFirewallRuleLabel('my rule')).toThrow(/start with a letter/);
    expect(() => parseFirewallRuleLabel('ssh--2')).toThrow(/start with a letter/);
    expect(() => parseFirewallRuleLabel('22ssh')).toThrow(/start with a letter/);
  });

  it('suffixes colliding labels', () => {
    expect(uniqueRuleLabel('ssh', ['ssh', 'http'])).toBe('ssh-2');
    expect(uniqueRuleLabel('ssh', [])).toBe('ssh');
    expect(uniqueRuleLabel(undefined, ['ssh'])).toBeUndefined();
  });
});

describe('parseFirewallRule', () => {
  it('accepts comma-separated address strings', () => {
    const rule = parseFirewallRule({
      protocol: 'TCP',
      ports: '8080',
      action: 'ACCEPT',
      label: 'app-http',
      ipv4: '10.0.0.0/8, 192.168.1.1',
    });
    expect(rule.addresses).toEqual({ ipv4: ['10.0.0.0/8', '192.168.1.1'] });
    expect(rule.label).toBe('app-http');
  });

  it('accepts IPENCAP without ports', () => {
    const rule = parseFirewallRule({
      protocol: 'IPENCAP',
      action: 'ACCEPT',
      addresses: { ipv4: ['0.0.0.0/0'] },
    });
    expect(rule.protocol).toBe('IPENCAP');
    expect(rule.ports).toBeUndefined();
  });
});

describe('parseFirewallLabel', () => {
  it('requires a Linode-shaped label', () => {
    expect(parseFirewallLabel('my-firewall')).toBe('my-firewall');
    expect(() => parseFirewallLabel('ab')).toThrow(/3–32/);
  });
});

describe('parseCreateFirewallBody', () => {
  it('parses label, rules, and devices', () => {
    const parsed = parseCreateFirewallBody({
      label: 'web-fw',
      rules: {
        inbound_policy: 'DROP',
        outbound_policy: 'ACCEPT',
        inbound: [{ protocol: 'TCP', ports: '443', action: 'ACCEPT', ipv4: '0.0.0.0/0' }],
      },
      devices: [{ type: 'vps', id: 'abc-123' }],
    });
    expect(parsed.label).toBe('web-fw');
    expect(parsed.rules.inbound_policy).toBe('DROP');
    expect(parsed.devices).toEqual([{ type: 'vps', id: 'abc-123' }]);
  });
});

describe('assertRuleCountLimit', () => {
  it('rejects more than 25 rules', () => {
    const inbound = Array.from({ length: 26 }, (_, i) => ({
      protocol: 'TCP',
      ports: String(8000 + i),
      action: 'ACCEPT' as const,
      addresses: { ipv4: ['0.0.0.0/0'] },
    }));
    expect(() => assertRuleCountLimit(inbound, [])).toThrow(/at most 25/);
  });
});
