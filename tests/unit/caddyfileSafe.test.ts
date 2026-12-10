import { describe, expect, it } from 'vitest';
import {
  isSafeCaddyBasicAuthUser,
  isSafeCaddyfileToken,
  isSafeCaddyHostname,
} from '../../api/lib/caddyfileSafe.js';

describe('isSafeCaddyBasicAuthUser', () => {
  it('accepts letters, numbers, and . _ @ + -', () => {
    expect(isSafeCaddyBasicAuthUser('admin')).toBe(true);
    expect(isSafeCaddyBasicAuthUser('user@example.com')).toBe(true);
    expect(isSafeCaddyBasicAuthUser('svc-bot+1')).toBe(true);
  });

  it('rejects Caddyfile-breaking and HTTP Basic-unsafe usernames', () => {
    expect(isSafeCaddyBasicAuthUser('user\nreverse_proxy 127.0.0.1:9')).toBe(false);
    expect(isSafeCaddyBasicAuthUser('user{')).toBe(false);
    expect(isSafeCaddyBasicAuthUser('user}')).toBe(false);
    expect(isSafeCaddyBasicAuthUser('user name')).toBe(false);
    expect(isSafeCaddyBasicAuthUser('user:pass')).toBe(false);
    expect(isSafeCaddyBasicAuthUser('"quoted"')).toBe(false);
  });
});

describe('isSafeCaddyfileToken', () => {
  it('accepts a bcrypt hash', () => {
    expect(isSafeCaddyfileToken('$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy')).toBe(true);
  });

  it('rejects whitespace and stanza metacharacters', () => {
    expect(isSafeCaddyfileToken('hash\nreverse_proxy')).toBe(false);
    expect(isSafeCaddyfileToken('hash{')).toBe(false);
  });
});

describe('isSafeCaddyHostname', () => {
  it('accepts the same charset as addCustomDomain', () => {
    expect(isSafeCaddyHostname('app.example.com')).toBe(true);
  });

  it('rejects interpolation breakers', () => {
    expect(isSafeCaddyHostname('evil.com {\nreverse_proxy')).toBe(false);
  });
});
