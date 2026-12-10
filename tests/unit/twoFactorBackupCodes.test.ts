/**
 * Unit tests for 2FA backup-code hash / consume / disable behavior.
 * Mocks the DB layer — never touches a real database.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
const mockClientQuery = vi.fn();

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  transaction: async (fn: (client: { query: typeof mockClientQuery }) => Promise<unknown>) =>
    fn({ query: mockClientQuery }),
}));

vi.mock('../../api/lib/crypto.js', () => ({
  encryptSecret: (v: string) => `enc:${v}`,
  decryptSecret: (v: string) => (v.startsWith('enc:') ? v.slice(4) : v),
}));

vi.mock('otplib', () => ({
  authenticator: {
    generateSecret: () => 'TESTSECRETBASE32AAAA',
    keyuri: () => 'otpauth://totp/test',
    verify: vi.fn(),
  },
}));

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,qq') },
}));

import { authenticator } from 'otplib';
import {
  AuthService,
  countBackupCodes,
  generateBackupCode,
  generateBackupCodeSet,
  hashBackupCode,
  normalizeBackupCode,
} from '../../api/services/authService.js';

describe('backup code helpers', () => {
  it('normalizes hyphen / case / whitespace', () => {
    expect(normalizeBackupCode('AbCd-EfGh')).toBe('abcdefgh');
    expect(normalizeBackupCode('  abcd efgh  ')).toBe('abcdefgh');
  });

  it('hashes the normalized form so formats collide', () => {
    expect(hashBackupCode('abcd-efgh')).toBe(hashBackupCode('ABCD EFGH'));
  });

  it('generates xxxx-xxxx codes', () => {
    const code = generateBackupCode();
    expect(code).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
  });

  it('generateBackupCodeSet returns matching plaintext + hashes', () => {
    const { plaintext, hashes } = generateBackupCodeSet(8);
    expect(plaintext).toHaveLength(8);
    expect(hashes).toHaveLength(8);
    expect(new Set(hashes).size).toBe(8);
    for (let i = 0; i < plaintext.length; i++) {
      expect(hashes[i]).toBe(hashBackupCode(plaintext[i]!));
    }
  });

  it('countBackupCodes ignores non-arrays and empty strings', () => {
    expect(countBackupCodes(null)).toBe(0);
    expect(countBackupCodes(['a', '', 'b'])).toBe(2);
  });
});

describe('AuthService backup code lifecycle', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    mockClientQuery.mockReset();
    vi.mocked(authenticator.verify).mockReset();
  });

  it('verify2FASetup stores only hashes and returns plaintext once', async () => {
    vi.mocked(authenticator.verify).mockReturnValue(true);
    mockQuery
      .mockResolvedValueOnce({
        rows: [{ two_factor_secret: 'enc:TESTSECRETBASE32AAAA' }],
      })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await AuthService.verify2FASetup('user-1', '123456');

    expect(result.success).toBe(true);
    expect(result.backupCodes).toHaveLength(8);
    expect(result.backupCodesRemaining).toBe(8);
    for (const code of result.backupCodes) {
      expect(code).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    }

    const updateCall = mockQuery.mock.calls[1];
    expect(updateCall?.[0]).toMatch(/two_factor_backup_codes/);
    const storedJson = updateCall?.[1]?.[0] as string;
    const storedHashes = JSON.parse(storedJson) as string[];
    expect(storedHashes).toHaveLength(8);
    // Stored values must be hashes, not plaintext
    expect(storedHashes).not.toEqual(expect.arrayContaining(result.backupCodes));
    for (let i = 0; i < result.backupCodes.length; i++) {
      expect(storedHashes[i]).toBe(hashBackupCode(result.backupCodes[i]!));
    }
  });

  it('verifyTwoFactorCode accepts an unused backup code when TOTP fails', async () => {
    const code = 'wxyz-1234';
    const hash = hashBackupCode(code);
    vi.mocked(authenticator.verify).mockReturnValue(false);

    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          two_factor_enabled: true,
          two_factor_secret: 'enc:TESTSECRETBASE32AAAA',
          two_factor_backup_codes: [hash, hashBackupCode('aaaa-bbbb')],
        },
      ],
    });
    mockClientQuery
      .mockResolvedValueOnce({
        rows: [{ two_factor_backup_codes: [hash, hashBackupCode('aaaa-bbbb')] }],
      })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await AuthService.verifyTwoFactorCode('user-1', code);
    expect(result.success).toBe(true);
    expect(result.usedBackupCode).toBe(true);

    const updatePayload = mockClientQuery.mock.calls[1]?.[1]?.[0] as string;
    const remaining = JSON.parse(updatePayload) as string[];
    expect(remaining).toEqual([hashBackupCode('aaaa-bbbb')]);
  });

  it('verifyTwoFactorCode rejects a used / unknown backup code', async () => {
    vi.mocked(authenticator.verify).mockReturnValue(false);
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          two_factor_enabled: true,
          two_factor_secret: 'enc:TESTSECRETBASE32AAAA',
          two_factor_backup_codes: [hashBackupCode('aaaa-bbbb')],
        },
      ],
    });
    mockClientQuery.mockResolvedValueOnce({
      rows: [{ two_factor_backup_codes: [hashBackupCode('aaaa-bbbb')] }],
    });

    await expect(
      AuthService.verifyTwoFactorCode('user-1', 'zzzz-zzzz'),
    ).rejects.toThrow('Invalid authentication code');
  });

  it('disable2FA clears backup codes to []', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    await AuthService.disable2FA('user-1');
    const sql = mockQuery.mock.calls[0]?.[0] as string;
    expect(sql).toMatch(/two_factor_backup_codes\s*=\s*'\[\]'/);
    expect(sql).toMatch(/two_factor_enabled\s*=\s*FALSE/);
    expect(sql).toMatch(/two_factor_secret\s*=\s*NULL/);
  });

  it('regenerateBackupCodes replaces hashes and returns plaintext', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [{ two_factor_enabled: true }] })
      .mockResolvedValueOnce({ rowCount: 1 });

    const result = await AuthService.regenerateBackupCodes('user-1');
    expect(result.backupCodes).toHaveLength(8);
    expect(result.backupCodesRemaining).toBe(8);

    const storedHashes = JSON.parse(mockQuery.mock.calls[1]?.[1]?.[0] as string) as string[];
    expect(storedHashes).toHaveLength(8);
    expect(storedHashes[0]).toBe(hashBackupCode(result.backupCodes[0]!));
  });
});
