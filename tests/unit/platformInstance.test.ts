import { describe, expect, it } from 'vitest';
import {
  isPlatformIncludedConfig,
  requirePublicPanelUrl,
  vpsSshAuthFromConfiguration,
} from '../../api/lib/platformInstance.js';

describe('vpsSshAuthFromConfiguration', () => {
  it('prefers the nested VPS auth.password_enc shape', () => {
    const auth = vpsSshAuthFromConfiguration({
      billingMode: 'platform_included',
      auth: { method: 'password', user: 'root', password_enc: 'nested-enc' },
      password_enc: 'legacy-enc',
    });
    expect(auth).toEqual({ user: 'root', passwordEnc: 'nested-enc', privateKeyEnc: null });
  });

  it('falls back to top-level password_enc for pre-146 rows', () => {
    const auth = vpsSshAuthFromConfiguration({
      billingMode: 'platform_included',
      password_enc: 'legacy-enc',
    });
    expect(auth.passwordEnc).toBe('legacy-enc');
    expect(auth.user).toBe('root');
    expect(auth.privateKeyEnc).toBeNull();
  });

  it('surfaces the per-server SSH key alongside the fallback password', () => {
    const auth = vpsSshAuthFromConfiguration({
      billingMode: 'platform_included',
      auth: { method: 'password', user: 'root', password_enc: 'pw-enc', private_key_enc: 'key-enc' },
    });
    expect(auth).toEqual({ user: 'root', passwordEnc: 'pw-enc', privateKeyEnc: 'key-enc' });
  });
});

describe('isPlatformIncludedConfig', () => {
  it('detects hidden App Platform VMs', () => {
    expect(isPlatformIncludedConfig({ billingMode: 'platform_included' })).toBe(true);
    expect(isPlatformIncludedConfig({ billingMode: 'hourly' })).toBe(false);
  });
});

describe('requirePublicPanelUrl', () => {
  it('accepts a public https origin', () => {
    expect(requirePublicPanelUrl('https://gvps.cloud/')).toBe('https://gvps.cloud');
  });

  it('rejects localhost and loopback CLIENT_URL values', () => {
    expect(() => requirePublicPanelUrl('http://localhost:5173')).toThrow(/public origin/);
    expect(() => requirePublicPanelUrl('http://127.0.0.1:5173')).toThrow(/public origin/);
    expect(() => requirePublicPanelUrl('not-a-url')).toThrow(/CLIENT_URL/);
  });
});
