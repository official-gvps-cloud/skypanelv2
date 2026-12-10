/**
 * IP/device ledger service
 *
 * Canonical, append-only record of every IP a user has ever been seen from —
 * registration, email verification, login, payment, and session creation.
 * Backs the admin "Devices & IPs" security tab and per-user IP history (see
 * api/routes/admin/ipLedger.ts). See migrations/168_user_ip_ledger.sql.
 *
 * All writes here are fire-and-forget from the caller's perspective: a
 * ledger write failure must never fail the request it's attached to.
 */
import { query } from '../lib/database.js';
import { parseUserAgent } from './sessionService.js';

export type IpEventType = 'register' | 'verify_email' | 'login' | 'payment' | 'session';
export type IpEventSource = 'auth' | 'payments' | 'fraud' | 'backfill';

export interface RecordIpEventInput {
  userId: string;
  event: IpEventType;
  ip: string | null | undefined;
  userAgent?: string | null;
  source: IpEventSource;
}

export interface IpLedgerRow {
  id: string;
  userId: string;
  eventType: IpEventType;
  ipAddress: string | null;
  userAgent: string | null;
  browser: string | null;
  os: string | null;
  source: IpEventSource;
  createdAt: string;
}

/** Append one IP sighting to the ledger. Never throws — logs and swallows. */
export async function recordIpEvent(input: RecordIpEventInput): Promise<void> {
  const { userId, event, ip, userAgent, source } = input;
  if (!ip) return;
  const { browser, os } = parseUserAgent(userAgent);
  try {
    await query(
      `INSERT INTO user_ip_events (user_id, event_type, ip_address, user_agent, browser, os, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [userId, event, ip, userAgent ?? null, browser, os, source],
    );
  } catch (error) {
    console.warn('[ipLedgerService] Failed to record IP event:', error);
  }
}

/**
 * One-time capture of a user's signup IP/user-agent. No-op if already set
 * (guards against verify-email or later logins overwriting the true signup
 * source, and makes retries/duplicate calls safe).
 */
export async function setSignupIp(
  userId: string,
  ip: string | null | undefined,
  userAgent: string | null | undefined,
): Promise<void> {
  if (!ip) return;
  try {
    await query(
      `UPDATE users SET signup_ip = $1, signup_user_agent = $2 WHERE id = $3 AND signup_ip IS NULL`,
      [ip, userAgent ?? null, userId],
    );
  } catch (error) {
    console.warn('[ipLedgerService] Failed to set signup IP:', error);
  }
}

/** Full IP/device history for one user, newest-first. */
export async function getLedgerForUser(userId: string): Promise<IpLedgerRow[]> {
  const result = await query(
    `SELECT id, user_id, event_type, ip_address, user_agent, browser, os, source, created_at
       FROM user_ip_events
      WHERE user_id = $1
      ORDER BY created_at DESC`,
    [userId],
  );
  return result.rows.map(mapRow);
}

/** Every user ever seen from one IP, newest-first — for multi-account detection. */
export async function getLedgerForIp(ip: string): Promise<IpLedgerRow[]> {
  const result = await query(
    `SELECT id, user_id, event_type, ip_address, user_agent, browser, os, source, created_at
       FROM user_ip_events
      WHERE ip_address = $1
      ORDER BY created_at DESC`,
    [ip],
  );
  return result.rows.map(mapRow);
}

function mapRow(row: any): IpLedgerRow {
  return {
    id: row.id,
    userId: row.user_id,
    eventType: row.event_type,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    browser: row.browser,
    os: row.os,
    source: row.source,
    createdAt: row.created_at,
  };
}
