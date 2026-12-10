import { describe, expect, it } from 'vitest';

import { requireAdminCredentials } from '../../scripts/lib/admin-credentials.js';

describe('requireAdminCredentials', () => {
  it('returns explicitly configured credentials', () => {
    expect(
      requireAdminCredentials({
        DEFAULT_ADMIN_EMAIL: '  admin@example.com  ',
        DEFAULT_ADMIN_PASSWORD: 'correct horse battery staple',
      }),
    ).toEqual({
      email: 'admin@example.com',
      password: 'correct horse battery staple',
    });
  });

  it('rejects missing credentials instead of using defaults', () => {
    expect(() => requireAdminCredentials({})).toThrow(
      'must be set explicitly',
    );
    expect(() =>
      requireAdminCredentials({ DEFAULT_ADMIN_EMAIL: 'admin@example.com' }),
    ).toThrow('must be set explicitly');
  });

  it('rejects whitespace-only credentials', () => {
    expect(() =>
      requireAdminCredentials({
        DEFAULT_ADMIN_EMAIL: '   ',
        DEFAULT_ADMIN_PASSWORD: '   ',
      }),
    ).toThrow('must be set explicitly');
  });
});
