import { describe, expect, it } from 'vitest';
import {
  applyGeneratedEnvDefaults,
  validateEnvSchema,
  visibleEnvDefaults,
} from '../../api/lib/platformEnvSchema.js';
import { appTerminalServices, previewAppPlatformHostname } from '@/lib/platformEnvDefaults';

describe('template env_schema', () => {
  it('requires named required fields', () => {
    expect(() =>
      validateEnvSchema([{ name: 'DB_PASSWORD', required: true }], {}),
    ).toThrow(/DB_PASSWORD/);
  });

  it('accepts provided required values', () => {
    expect(() =>
      validateEnvSchema(
        [{ name: 'DB_PASSWORD', required: true }],
        { DB_PASSWORD: 'secret' },
      ),
    ).not.toThrow();
  });

  it('treats a schema default as satisfying required', () => {
    expect(() =>
      validateEnvSchema([{ name: 'USER', required: true, default: 'admin' }], {}),
    ).not.toThrow();
  });

  it('rejects a non-array schema', () => {
    expect(() => validateEnvSchema({ foo: 'bar' }, {})).toThrow(/array/);
  });

  it('fills default then generate for empty fields', () => {
    const env = applyGeneratedEnvDefaults(
      [
        { name: 'USER', default: 'admin' },
        { name: 'PASSWORD', generate: 'password' },
        { name: 'KEEP', default: 'nope' },
      ],
      { KEEP: 'yes' },
      (kind) => `gen-${kind}`,
    );
    expect(env.USER).toBe('admin');
    expect(env.PASSWORD).toBe('gen-password');
    expect(env.KEEP).toBe('yes');
  });

  it('exposes visible defaults for install forms', () => {
    expect(visibleEnvDefaults([
      { name: 'USER', default: 'admin' },
      { name: 'SECRET', generate: 'hex', default: 'ignored' },
      { name: 'EMPTY', default: '' },
    ])).toEqual({ USER: 'admin' });
  });

  it('treats derive like generate for required validation', () => {
    expect(() =>
      validateEnvSchema([{ name: 'GHOST_URL', required: true, derive: 'app_url' }], {}),
    ).not.toThrow();
  });

  it('skips derive fields in generated defaults and visible defaults', () => {
    const env = applyGeneratedEnvDefaults(
      [
        { name: 'GHOST_URL', derive: 'app_url', default: 'https://ignored.example.com' },
        { name: 'USER', default: 'admin' },
      ],
      {},
      (kind) => `gen-${kind}`,
    );
    expect(env.GHOST_URL).toBeUndefined();
    expect(env.USER).toBe('admin');
    expect(visibleEnvDefaults([
      { name: 'GHOST_URL', derive: 'app_url', default: 'https://ignored.example.com' },
      { name: 'USER', default: 'admin' },
    ])).toEqual({ USER: 'admin' });
  });
});

describe('previewAppPlatformHostname', () => {
  it('builds slug.rdns and falls back to your-app', () => {
    expect(previewAppPlatformHostname('Ghost Blog!', '1-2-3-4.rev.gvps.cloud')).toBe(
      'ghost-blog.1-2-3-4.rev.gvps.cloud',
    );
    expect(previewAppPlatformHostname('', '1-2-3-4.rev.gvps.cloud')).toBe(
      'your-app.1-2-3-4.rev.gvps.cloud',
    );
  });
});

describe('app terminal services', () => {
  it('defaults to the web service and lists extra ports only when present', () => {
    expect(appTerminalServices({ web_service: 'n8n' })).toEqual(['n8n']);
    expect(appTerminalServices({
      web_service: 'n8n',
      extra_ports: [{ service: 'n8n' }, { service: 'postgres' }],
    })).toEqual(['n8n', 'postgres']);
  });
});
