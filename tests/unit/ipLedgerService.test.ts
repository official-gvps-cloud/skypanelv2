import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Unit tests for the IP/device ledger service (migrations/168_user_ip_ledger.sql).
 * DB is mocked — these tests never touch a real database.
 */

const dbCalls: { text: string; params?: unknown[] }[] = [];
let shouldThrow = false;
vi.mock('../../api/lib/database.js', () => ({
  query: async (text: string, params?: unknown[]) => {
    if (shouldThrow) throw new Error('db down');
    dbCalls.push({ text, params });
    if (text.includes('SELECT id, user_id, event_type')) {
      return {
        rows: [
          {
            id: 'evt-1',
            user_id: 'user-1',
            event_type: 'login',
            ip_address: '203.0.113.5',
            user_agent: 'Mozilla/5.0 (Windows NT 10.0)',
            browser: 'Chrome',
            os: 'Windows',
            source: 'auth',
            created_at: '2026-01-01T00:00:00.000Z',
          },
        ],
      };
    }
    return { rows: [] };
  },
}));

import { getLedgerForIp, getLedgerForUser, recordIpEvent, setSignupIp } from '../../api/services/ipLedgerService.js';

beforeEach(() => {
  dbCalls.length = 0;
  shouldThrow = false;
});

describe('recordIpEvent', () => {
  it('inserts a row with the given event/source and parsed browser/os', async () => {
    await recordIpEvent({
      userId: 'user-1',
      event: 'login',
      ip: '203.0.113.5',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
      source: 'auth',
    });
    const insert = dbCalls.find((c) => c.text.includes('INSERT INTO user_ip_events'));
    expect(insert).toBeTruthy();
    expect(insert!.params).toContain('user-1');
    expect(insert!.params).toContain('login');
    expect(insert!.params).toContain('203.0.113.5');
    expect(insert!.params).toContain('auth');
    // browser/os parsed via ua-parser-js (sessionService.parseUserAgent)
    expect(insert!.params).toContain('Chrome');
  });

  it('is a no-op when ip is missing (never throws)', async () => {
    await recordIpEvent({ userId: 'user-1', event: 'login', ip: null, source: 'auth' });
    expect(dbCalls.find((c) => c.text.includes('INSERT INTO user_ip_events'))).toBeUndefined();
  });

  it('swallows DB errors instead of throwing', async () => {
    shouldThrow = true;
    await expect(
      recordIpEvent({ userId: 'user-1', event: 'login', ip: '1.2.3.4', source: 'auth' }),
    ).resolves.toBeUndefined();
  });
});

describe('setSignupIp', () => {
  it('runs a guarded UPDATE that only fills a null signup_ip', async () => {
    await setSignupIp('user-1', '203.0.113.5', 'Mozilla/5.0');
    const update = dbCalls.find((c) => c.text.includes('UPDATE users SET signup_ip'));
    expect(update).toBeTruthy();
    expect(update!.text).toContain('signup_ip IS NULL');
    expect(update!.params).toEqual(['203.0.113.5', 'Mozilla/5.0', 'user-1']);
  });

  it('is a no-op when ip is missing', async () => {
    await setSignupIp('user-1', null, 'Mozilla/5.0');
    expect(dbCalls.find((c) => c.text.includes('UPDATE users SET signup_ip'))).toBeUndefined();
  });
});

describe('getLedgerForUser / getLedgerForIp', () => {
  it('maps DB rows to camelCase IpLedgerRow objects', async () => {
    const rows = await getLedgerForUser('user-1');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'evt-1',
      userId: 'user-1',
      eventType: 'login',
      ipAddress: '203.0.113.5',
      browser: 'Chrome',
      os: 'Windows',
      source: 'auth',
    });
  });

  it('queries by ip_address for getLedgerForIp', async () => {
    await getLedgerForIp('203.0.113.5');
    const select = dbCalls.find((c) => c.text.includes('WHERE ip_address = $1'));
    expect(select).toBeTruthy();
    expect(select!.params).toEqual(['203.0.113.5']);
  });
});
