/**
 * Unit tests for public-mail abuse gates, impersonation validation, and
 * API-key permission path mapping.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('dns', () => ({
  promises: {
    resolveMx: vi.fn(async (domain: string) => {
      if (domain === 'customers.acme-hosting.io') {
        return [{ exchange: 'mx.customers.acme-hosting.io', priority: 10 }];
      }
      throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    }),
    resolve4: vi.fn(async () => {
      throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    }),
    resolve6: vi.fn(async () => {
      throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
    }),
  },
}));

import {
  assertEmailQuality,
  EmailQualityError,
  isDeniedEmailDomain,
  shouldSendAuthEmail,
} from '../../api/lib/emailQuality.js';
import { validateImpersonationRequest } from '../../api/lib/security.js';
import { resolveApiKeyPermissionRequirement } from '../../api/routes/apiKeys/middleware.js';

describe('emailQuality', () => {
  it('denies development.com and common disposable hosts', () => {
    expect(isDeniedEmailDomain('development.com')).toBe(true);
    expect(isDeniedEmailDomain('mail.development.com')).toBe(true);
    expect(isDeniedEmailDomain('mailinator.com')).toBe(true);
    expect(isDeniedEmailDomain('gmail.com')).toBe(false);
  });

  it('rejects denied domains via assertEmailQuality', async () => {
    await expect(
      assertEmailQuality('clade@development.com', { requireMx: false }),
    ).rejects.toMatchObject({ code: 'email_domain_denied' } satisfies Partial<EmailQualityError>);
  });

  it('requires MX when requireMx is true', async () => {
    await expect(
      assertEmailQuality('user@nosuch-xyz-nonexistent.zzz', { requireMx: true }),
    ).rejects.toMatchObject({ code: 'email_domain_unresolvable' });

    await expect(
      assertEmailQuality('user@customers.acme-hosting.io', { requireMx: true }),
    ).resolves.toEqual({ domain: 'customers.acme-hosting.io' });
  });

  it('shouldSendAuthEmail returns false for denied domains', async () => {
    expect(await shouldSendAuthEmail('a@development.com')).toBe(false);
  });
});

describe('validateImpersonationRequest', () => {
  const admin = { id: 'a1', role: 'admin', email: 'admin@x.com' };

  it('rejects admin-to-admin impersonation', () => {
    const result = validateImpersonationRequest(
      admin,
      { id: 'a2', role: 'admin', email: 'other@x.com', status: 'active' },
      true,
    );
    expect(result.isValid).toBe(false);
    expect(result.error).toMatch(/administrator/i);
  });

  it('rejects suspended targets', () => {
    const result = validateImpersonationRequest(admin, {
      id: 'u1',
      role: 'user',
      email: 'u@x.com',
      status: 'suspended',
    });
    expect(result.isValid).toBe(false);
    expect(result.error).toMatch(/suspended/i);
  });

  it('allows impersonating an active customer', () => {
    const result = validateImpersonationRequest(admin, {
      id: 'u1',
      role: 'user',
      email: 'u@x.com',
      status: 'active',
    });
    expect(result.isValid).toBe(true);
  });
});

describe('resolveApiKeyPermissionRequirement', () => {
  it('maps VPS/billing/hosting paths to resources and HTTP verbs to actions', () => {
    expect(resolveApiKeyPermissionRequirement('GET', '/api/vps/123')).toEqual({
      resource: 'vps',
      actions: ['read'],
    });
    expect(resolveApiKeyPermissionRequirement('POST', '/api/payments/create')).toEqual({
      resource: 'billing',
      actions: ['create'],
    });
    expect(resolveApiKeyPermissionRequirement('DELETE', '/api/ssh-keys/1')).toEqual({
      resource: 'ssh_keys',
      actions: ['delete'],
    });
  });

  it('skips public status endpoints', () => {
    expect(resolveApiKeyPermissionRequirement('GET', '/api/vps/status')).toBeNull();
    expect(resolveApiKeyPermissionRequirement('GET', '/api/hosting/status')).toBeNull();
  });
});
