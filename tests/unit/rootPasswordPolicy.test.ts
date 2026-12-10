import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ROOT_PASSWORD_MIN_LENGTH,
  validateRootPassword,
} from '../../api/lib/rootPasswordPolicy.js';

describe('root password policy', () => {
  it('enforces a 12-character floor', () => {
    expect(ROOT_PASSWORD_MIN_LENGTH).toBe(12);
    expect(validateRootPassword('Abcdef1')).toMatch(/at least 12 characters/);
    expect(validateRootPassword('Abcdefghijk1')).toBeNull();
  });

  it('requires upper, lower, and digit classes plus a string value', () => {
    expect(validateRootPassword('')).toMatch(/required/i);
    expect(validateRootPassword(undefined as unknown as string)).toMatch(/required/i);
    expect(validateRootPassword('abcdefghijk1')).toMatch(/uppercase/);
    expect(validateRootPassword('ABCDEFGHIJK1')).toMatch(/lowercase/);
    expect(validateRootPassword('AbcdefghijkA')).toMatch(/number/);
  });
});

describe('root password policy wiring', () => {
  it('is enforced by every surface that sets a root password', () => {
    const vpsInstances = fs.readFileSync(path.join(process.cwd(), 'api/routes/vps/instances.ts'), 'utf8');
    expect(vpsInstances).toMatch(/import \{ validateRootPassword \} from "\.\.\/\.\.\/lib\/rootPasswordPolicy\.js"/);
    // Create and rebuild paths both route through the shared policy.
    const createIdx = vpsInstances.indexOf('const createPasswordError = validateRootPassword');
    const rebuildIdx = vpsInstances.indexOf('const rebuildPasswordError');
    expect(createIdx).toBeGreaterThan(-1);
    expect(rebuildIdx).toBeGreaterThan(createIdx);

    const platformServers = fs.readFileSync(path.join(process.cwd(), 'api/routes/platform/servers.ts'), 'utf8');
    expect(platformServers).toMatch(/validateRootPassword\(rootPassword\)/);
  });

  it('frontend mirror stays in sync with the server floor', () => {
    const frontend = fs.readFileSync(path.join(process.cwd(), 'src/lib/passwordStrength.ts'), 'utf8');
    expect(frontend).toMatch(/length < 12/);
    expect(frontend).toMatch(/Password must be at least 12 characters/);
  });
});
