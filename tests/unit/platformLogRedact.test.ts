import { describe, expect, it } from 'vitest';
import { capPlatformLog, redactPlatformLog } from '../../api/lib/platformLogRedact.js';

describe('redactPlatformLog', () => {
  it('scrubs GitHub PATs and access-token clone URLs', () => {
    const raw = [
      'Cloning https://x-access-token:ghs_secretvalue@github.com/org/repo.git',
      'Authorization: ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'github_pat_11AAAA_secretsecretsecret',
      'https://user:hunter2@registry.example/v2/',
    ].join('\n');

    const redacted = redactPlatformLog(raw);
    expect(redacted).not.toMatch(/ghs_secretvalue/);
    expect(redacted).not.toMatch(/ghp_[A-Za-z0-9_]+/);
    expect(redacted).not.toMatch(/github_pat_/);
    expect(redacted).not.toMatch(/hunter2/);
    expect(redacted).toContain('://[redacted]@');
    expect(redacted).toMatch(/x-access-token:\[redacted\]|\[redacted\]@github/);
  });

  it('caps oversized logs from the tail', () => {
    const text = 'a'.repeat(100);
    expect(capPlatformLog(text, 10)).toBe('a'.repeat(10));
    expect(capPlatformLog('short', 10)).toBe('short');
  });
});
