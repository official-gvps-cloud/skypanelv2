/**
 * Countdown formatting for PayRam payment windows (src/lib/formatters.ts).
 *
 * The dialog previously rendered the expiry as an absolute wall-clock
 * timestamp — with a fixed 24h TTL that is creation-time shifted by exactly
 * one day (same H:M:S), which customers read as "when the payment started".
 * These tests pin the unit-tagged replacement so it can never be mistaken
 * for a clock time.
 */
import { describe, expect, it } from 'vitest';

import { formatRemainingTime } from '@/lib/formatters';

describe('formatRemainingTime', () => {
  it('renders hours, minutes and seconds with padded units', () => {
    expect(formatRemainingTime(24 * 60 * 60 * 1000)).toBe('24h 00m 00s');
    expect(formatRemainingTime(23 * 60 * 60 * 1000 + 8 * 60 * 1000 + 41 * 1000)).toBe(
      '23h 08m 41s',
    );
    expect(formatRemainingTime(61 * 60 * 1000)).toBe('1h 01m 00s');
  });

  it('drops the hours segment under one hour', () => {
    expect(formatRemainingTime(12 * 60 * 1000 + 5 * 1000)).toBe('12m 05s');
    expect(formatRemainingTime(59 * 1000)).toBe('0m 59s');
    expect(formatRemainingTime(1000)).toBe('0m 01s');
  });

  it('falls back once the window has lapsed or the input is unusable', () => {
    expect(formatRemainingTime(0)).toBe('Expiring…');
    expect(formatRemainingTime(-5000)).toBe('Expiring…');
    expect(formatRemainingTime(null)).toBe('Expiring…');
    expect(formatRemainingTime(undefined)).toBe('Expiring…');
    expect(formatRemainingTime(Number.NaN)).toBe('Expiring…');
    expect(formatRemainingTime(null, { fallback: 'Expired' })).toBe('Expired');
  });

  it('floors fractional milliseconds instead of rounding up', () => {
    // 12m 04.999s must render 12m 04s, never claim 12m 05s
    expect(formatRemainingTime(12 * 60 * 1000 + 4 * 1000 + 999)).toBe('12m 04s');
  });
});
