import { describe, expect, it, vi } from 'vitest';

vi.mock('../../api/lib/database.js', () => ({
  query: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: vi.fn(async () => undefined),
}));
vi.mock('../../api/services/platformGithubService.js', () => ({
  mintInstallationToken: vi.fn(),
}));
vi.mock('../../api/services/platformJobs.js', () => ({
  enqueuePlatformJob: vi.fn(),
}));
vi.mock('../../api/lib/crypto.js', () => ({
  encryptSecret: (v: string) => `enc:${v}`,
  decryptSecret: (v: string) => String(v).replace(/^enc:/, ''),
}));

import { isValidCronSchedule } from '../../api/services/platformAppService.js';

describe('isValidCronSchedule', () => {
  it('accepts common valid expressions', () => {
    expect(isValidCronSchedule('*/15 * * * *')).toBe(true);
    expect(isValidCronSchedule('0 0 * * *')).toBe(true);
    expect(isValidCronSchedule('0 9-17 * * 1-5')).toBe(true);
    expect(isValidCronSchedule('0,30 * * * *')).toBe(true);
    expect(isValidCronSchedule('0 0 1 1 *')).toBe(true);
    expect(isValidCronSchedule('0 0 * * 7')).toBe(true); // Sunday as 7
    expect(isValidCronSchedule('*/5 */2 * * *')).toBe(true);
  });

  it('rejects out-of-range field values that the old shape-only regex accepted', () => {
    expect(isValidCronSchedule('99 * * * *')).toBe(false); // minute > 59
    expect(isValidCronSchedule('* 24 * * *')).toBe(false); // hour > 23
    expect(isValidCronSchedule('* * 32 * *')).toBe(false); // day of month > 31
    expect(isValidCronSchedule('* * 0 * *')).toBe(false); // day of month < 1
    expect(isValidCronSchedule('* * * 13 *')).toBe(false); // month > 12
    expect(isValidCronSchedule('* * * * 8')).toBe(false); // day of week > 7
  });

  it('rejects malformed field syntax', () => {
    expect(isValidCronSchedule('*-*/- * * * *')).toBe(false);
    expect(isValidCronSchedule('*/0 * * * *')).toBe(false); // zero step
    expect(isValidCronSchedule('5-2 * * * *')).toBe(false); // inverted range
    expect(isValidCronSchedule('abc * * * *')).toBe(false);
    expect(isValidCronSchedule('')).toBe(false);
  });

  it('rejects the wrong number of fields', () => {
    expect(isValidCronSchedule('* * * *')).toBe(false); // 4 fields
    expect(isValidCronSchedule('* * * * * *')).toBe(false); // 6 fields
  });

  it('accepts comma-separated lists and step ranges', () => {
    expect(isValidCronSchedule('1,15,30,45 * * * *')).toBe(true);
    expect(isValidCronSchedule('0 9-17/2 * * *')).toBe(true);
  });
});
