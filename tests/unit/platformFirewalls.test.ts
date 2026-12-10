import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_INBOUND_RULES, PLATFORM_PROTECTED_INBOUND_PORTS } from '../../api/services/customerFirewallService.js';

describe('App Platform firewalls', () => {
  it('keeps VPS GET /firewalls hidden from platform_included hosts', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/vps/firewalls.ts'),
      'utf8',
    );
    expect(src).toMatch(/isPlatformIncludedConfig/);
    expect(src).toMatch(/continue/);
  });

  it('lists App Platform firewalls with live attachments and platform_view', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/firewalls.ts'),
      'utf8',
    );
    expect(src).toMatch(/router\.get\('\/firewalls'/);
    expect(src).toMatch(/listAttachedFirewalls/);
    expect(src).toMatch(/platform_view/);
    expect(src).toMatch(/platform_server_id/);
    expect(src).toMatch(/target_kind/);
    expect(src).not.toMatch(/listFirewalls\(/);
    expect(src).not.toMatch(/vps_manage/);
    expect(src).not.toMatch(/vps_view/);
  });

  it('guards VPS attach/detach with loadVpsLinode', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/vps/firewalls.ts'),
      'utf8',
    );
    const attach = src.slice(src.indexOf('router.post("/:id/firewalls/attach"'));
    const detach = src.slice(src.indexOf('router.post("/:id/firewalls/detach"'));
    expect(attach).toMatch(/loadVpsLinode/);
    expect(detach).toMatch(/loadVpsLinode/);

    const instances = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/vps/instances.ts'),
      'utf8',
    );
    expect(instances).not.toMatch(/firewalls\/attach/);
    expect(instances).not.toMatch(/firewalls\/detach/);
  });

  it('seeds App Platform inbound 22/80/443 as defaults, pinning only 22', () => {
    expect(PLATFORM_PROTECTED_INBOUND_PORTS).toEqual([22, 80, 443]);
    expect(DEFAULT_INBOUND_RULES.map((rule) => rule.ports)).toEqual(['22', '80', '443']);
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/firewalls.ts'),
      'utf8',
    );
    // The broad 22/80/443 constant stays unwired — only the rescue port is enforced.
    expect(src).not.toMatch(/protectedInboundPorts:\s*PLATFORM_PROTECTED_INBOUND_PORTS/);
  });

  it('pins inbound 22 on every App Platform firewall mutation (agent rescue SSH)', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/firewalls.ts'),
      'utf8',
    );
    expect(src).toMatch(/const PLATFORM_PROTECTED_INBOUND = \[22\]/);
    // Replace, add-rule, and remove-rule handlers all pass the protected list…
    expect(src.match(/protectedInboundPorts: PLATFORM_PROTECTED_INBOUND/g)).toHaveLength(3);
    // …and custom create bodies are validated before the firewall is built.
    expect(src).toMatch(/assertProtectedInboundKept\(parsed\.rules\.inbound, PLATFORM_PROTECTED_INBOUND\)/);

    // VPS firewalls stay fully customer-controlled.
    const vpsSrc = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/vps/firewalls.ts'),
      'utf8',
    );
    expect(vpsSrc).not.toMatch(/protectedInboundPorts/);
    expect(vpsSrc).not.toMatch(/assertProtectedInboundKept/);
  });
});
