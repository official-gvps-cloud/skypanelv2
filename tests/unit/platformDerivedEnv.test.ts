import { describe, expect, it } from 'vitest';
import { applyDerivedTemplateEnv } from '../../api/services/platformAppService.js';

describe('applyDerivedTemplateEnv', () => {
  it('fills app_url and app_host from the primary hostname', () => {
    const env: Record<string, string> = {};
    applyDerivedTemplateEnv(env, {
      primaryHostname: 'ghost.1-2-3-4.rev.example.com',
      envSchema: [
        { name: 'GHOST_URL', derive: 'app_url' },
        { name: 'GHOST_HOST', derive: 'app_host' },
      ],
    });
    expect(env.GHOST_URL).toBe('https://ghost.1-2-3-4.rev.example.com');
    expect(env.GHOST_HOST).toBe('ghost.1-2-3-4.rev.example.com');
  });

  it('uses a promoted custom domain when that is the primary hostname', () => {
    const env: Record<string, string> = {};
    applyDerivedTemplateEnv(env, {
      primaryHostname: 'blog.customer.com',
      envSchema: [{ name: 'GHOST_URL', derive: 'app_url' }],
    });
    expect(env.GHOST_URL).toBe('https://blog.customer.com');
  });

  it('leaves a pre-existing typed URL alone', () => {
    const env = { GHOST_URL: 'https://already-set.example.com' };
    applyDerivedTemplateEnv(env, {
      primaryHostname: 'ghost.1-2-3-4.rev.example.com',
      envSchema: [{ name: 'GHOST_URL', derive: 'app_url' }],
    });
    expect(env.GHOST_URL).toBe('https://already-set.example.com');
  });

  it('no-ops without a hostname or schema', () => {
    const env: Record<string, string> = {};
    applyDerivedTemplateEnv(env, { envSchema: [{ name: 'GHOST_URL', derive: 'app_url' }] });
    applyDerivedTemplateEnv(env, { primaryHostname: 'ghost.example.com' });
    expect(env).toEqual({});
  });
});
