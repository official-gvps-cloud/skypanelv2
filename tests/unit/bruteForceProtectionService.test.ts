/**
 * Regression test for AF-SEC-001: admin-email login attempts must still be
 * tracked/locked by IP, even though the email-keyed lockout is intentionally
 * skipped for admin accounts. Exercises the in-memory fallback path only
 * (no REDIS_URL is set in tests/setup.ts).
 */
import { describe, expect, it, vi } from 'vitest';

const ADMIN_EMAIL = 'admin@example.com';
const NORMAL_EMAIL = 'user@example.com';

const mockQuery = vi.fn(async (sql: string) => {
  if (typeof sql === 'string' && sql.includes("role = 'admin'")) {
    return { rows: [{ email: ADMIN_EMAIL }] };
  }
  return { rows: [] };
});

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

const { trackFailedAttempt, isLockedOut } = await import(
  '../../api/services/bruteForceProtectionService.js'
);

describe('bruteForceProtectionService', () => {
  it('tracks and locks by IP for admin-email attempts, but does not lock a different IP using the same admin email', async () => {
    const ip = '10.0.0.1';
    const otherIp = '10.0.0.2';

    for (let i = 0; i < 6; i++) {
      await trackFailedAttempt(ip, ADMIN_EMAIL);
    }

    const ipResult = await isLockedOut(ip, ADMIN_EMAIL);
    expect(ipResult.locked).toBe(true);

    const otherIpResult = await isLockedOut(otherIp, ADMIN_EMAIL);
    expect(otherIpResult.locked).toBe(false);
  });

  it('locks both IP and email for normal (non-admin) account attempts', async () => {
    const ip = '10.0.0.3';
    const otherIp = '10.0.0.4';

    for (let i = 0; i < 6; i++) {
      await trackFailedAttempt(ip, NORMAL_EMAIL);
    }

    const ipResult = await isLockedOut(ip, NORMAL_EMAIL);
    expect(ipResult.locked).toBe(true);

    // A different IP using the same (locked-out) normal email is still
    // caught by the email-keyed lockout.
    const otherIpResult = await isLockedOut(otherIp, NORMAL_EMAIL);
    expect(otherIpResult.locked).toBe(true);
  });
});
