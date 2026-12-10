import { describe, expect, it } from 'vitest';

import {
  hasCompletedFirstBackup,
  normalizeHostingBackup,
  type EnhanceBackupRecord,
} from '../../api/lib/hostingBackups';

function backup(overrides: Partial<EnhanceBackupRecord> & { id: string | number }): ReturnType<typeof normalizeHostingBackup> {
  return normalizeHostingBackup(overrides);
}

describe('hasCompletedFirstBackup', () => {
  it('is false for empty, null, or missing lists', () => {
    expect(hasCompletedFirstBackup([])).toBe(false);
    expect(hasCompletedFirstBackup(null)).toBe(false);
    expect(hasCompletedFirstBackup(undefined)).toBe(false);
  });

  it('unlocks when any backup is successful', () => {
    expect(
      hasCompletedFirstBackup([
        backup({
          id: 'ok',
          homeDirStatus: 'successful',
          mysqlDbsStatus: 'successful',
          emailsStatus: 'successful',
        }),
      ]),
    ).toBe(true);
  });

  it('unlocks when any backup is partial', () => {
    expect(
      hasCompletedFirstBackup([
        backup({
          id: 'partial',
          homeDirStatus: 'successful',
          mysqlDbsStatus: 'failed',
        }),
      ]),
    ).toBe(true);
  });

  it('does not unlock for running or failed-only snapshots', () => {
    expect(
      hasCompletedFirstBackup([
        backup({ id: 'running', homeDirStatus: 'started' }),
        backup({ id: 'failed', homeDirStatus: 'failed', mysqlDbsStatus: 'failed' }),
      ]),
    ).toBe(false);
  });

  it('unlocks when a restorable backup sits next to a failed one', () => {
    expect(
      hasCompletedFirstBackup([
        backup({ id: 'failed', homeDirStatus: 'failed' }),
        backup({
          id: 'ok',
          homeDirStatus: 'successful',
          mysqlDbsStatus: 'successful',
        }),
      ]),
    ).toBe(true);
  });
});
