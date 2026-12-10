/**
 * DB-backed Linode credential resolution.
 *
 * The Linode API token lives encrypted in service_providers (managed at
 * /admin/compute/providers) — never in the environment. These tests cover the
 * shared resolver cache and the provider-gated feature toggles that used to
 * hard-gate on LINODE_API_TOKEN.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockedQuery, mockedLogActivity, mockedResolveRdnsBaseDomain } = vi.hoisted(() => ({
  mockedQuery: vi.fn(),
  mockedLogActivity: vi.fn(),
  mockedResolveRdnsBaseDomain: vi.fn(),
}));

vi.mock('../../api/lib/database.js', () => ({
  query: mockedQuery,
}));

vi.mock('../../api/services/activityLogger.js', () => ({
  logActivity: mockedLogActivity,
}));

vi.mock('../../api/lib/rdnsHostname.js', () => ({
  resolveRdnsBaseDomain: mockedResolveRdnsBaseDomain,
  rdnsFqdn: vi.fn(() => '1-2-3-4.zone.example.com'),
}));

import { encryptSecret, decryptSecret } from '../../api/lib/crypto.js';
import {
  getProviderTokenByType,
  invalidateActiveProviderTokenCache,
  normalizeProviderToken,
  resolveActiveProviderToken,
} from '../../api/lib/providerTokens.js';
import { LinodeToggleService } from '../../api/services/linodeToggle.js';
import { PlatformToggleService } from '../../api/services/platformToggle.js';
import { linodeService } from '../../api/services/linodeService.js';

const PROVIDER_SELECT = 'FROM service_providers WHERE type';

/** Routes the mocked query by SQL text so each test only shapes its own rows. */
function mockQueryBySql(handlers: Array<{ match: string; result: () => unknown }>) {
  mockedQuery.mockImplementation(async (sql: string) => {
    for (const handler of handlers) {
      if (sql.includes(handler.match)) {
        const result = handler.result();
        return typeof result === 'object' && result !== null ? result : { rows: [] };
      }
    }
    return { rows: [] };
  });
}

function providerRow(encryptedToken: string | null) {
  return {
    match: PROVIDER_SELECT,
    result: () =>
      encryptedToken
        ? { rows: [{ id: 'prov-1', api_key_encrypted: encryptedToken }] }
        : { rows: [] },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  invalidateActiveProviderTokenCache();
  mockedResolveRdnsBaseDomain.mockResolvedValue('zone.example.com');
});

describe('getProviderTokenByType', () => {
  it('decrypts the stored credential and returns it with the provider id', async () => {
    const encrypted = encryptSecret('linode-token-abc123');
    mockQueryBySql([providerRow(encrypted)]);

    const resolved = await getProviderTokenByType('linode');

    expect(resolved).toEqual({ providerId: 'prov-1', token: 'linode-token-abc123' });
    expect(mockedQuery).toHaveBeenCalledTimes(1);
    expect(mockedQuery.mock.calls[0][0]).toContain('ORDER BY display_order ASC');
  });

  it('returns null when no active provider row exists', async () => {
    mockQueryBySql([providerRow(null)]);

    await expect(getProviderTokenByType('linode')).resolves.toBeNull();
  });
});

describe('resolveActiveProviderToken cache', () => {
  it('serves repeated resolves from the cache without re-querying', async () => {
    mockQueryBySql([providerRow(encryptSecret('linode-token-abc123'))]);

    await resolveActiveProviderToken('linode');
    await resolveActiveProviderToken('linode');
    await resolveActiveProviderToken('linode');

    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('caches a negative result until invalidated', async () => {
    mockQueryBySql([providerRow(null)]);

    await expect(resolveActiveProviderToken('linode')).resolves.toBeNull();
    await expect(resolveActiveProviderToken('linode')).resolves.toBeNull();
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('re-queries after invalidation (admin rotated the credential)', async () => {
    mockQueryBySql([providerRow(encryptSecret('linode-token-abc123'))]);

    await resolveActiveProviderToken('linode');
    invalidateActiveProviderTokenCache('linode');
    const resolved = await resolveActiveProviderToken('linode');

    expect(resolved?.token).toBe('linode-token-abc123');
    expect(mockedQuery).toHaveBeenCalledTimes(2);
  });

  it('re-queries after the TTL expires', async () => {
    vi.useFakeTimers();
    mockQueryBySql([providerRow(encryptSecret('linode-token-abc123'))]);

    await resolveActiveProviderToken('linode');
    vi.advanceTimersByTime(31_000);
    await resolveActiveProviderToken('linode');

    expect(mockedQuery).toHaveBeenCalledTimes(2);
  });
});

describe('provider-key separation and migration', () => {
  const ORIGINAL_PROVIDER_SECRET = process.env.PROVIDER_TOKEN_SECRET;
  const ORIGINAL_LEGACY_FLAG = process.env.ALLOW_LEGACY_PLAINTEXT_SECRETS;

  beforeEach(() => {
    // Distinct from SSH_CRED_SECRET in tests/setup.ts so 'provider' and 'ssh'
    // ciphertexts are genuinely different keys.
    process.env.PROVIDER_TOKEN_SECRET = 'test-provider-key-secret-32-chars';
    process.env.ALLOW_LEGACY_PLAINTEXT_SECRETS = 'false';
  });

  afterEach(() => {
    if (ORIGINAL_PROVIDER_SECRET === undefined) {
      delete process.env.PROVIDER_TOKEN_SECRET;
    } else {
      process.env.PROVIDER_TOKEN_SECRET = ORIGINAL_PROVIDER_SECRET;
    }
    if (ORIGINAL_LEGACY_FLAG === undefined) {
      delete process.env.ALLOW_LEGACY_PLAINTEXT_SECRETS;
    } else {
      process.env.ALLOW_LEGACY_PLAINTEXT_SECRETS = ORIGINAL_LEGACY_FLAG;
    }
  });

  it('re-encrypts a legacy ssh-keyed row with the dedicated provider key', async () => {
    const legacyCiphertext = encryptSecret('linode-token-abc123', 'ssh');
    const updateValues: string[] = [];
    mockedQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM service_providers WHERE type')) {
        return { rows: [{ id: 'prov-1', api_key_encrypted: legacyCiphertext }] };
      }
      if (sql.includes('UPDATE service_providers SET api_key_encrypted')) {
        updateValues.push(String(params?.[0]));
        return { rowCount: 1 };
      }
      return { rows: [] };
    });

    const token = await normalizeProviderToken('prov-1', legacyCiphertext);

    expect(token).toBe('linode-token-abc123');
    expect(updateValues).toHaveLength(1);
    // The migrated value must decrypt with the dedicated provider key.
    expect(decryptSecret(updateValues[0], 'provider')).toBe('linode-token-abc123');
  });

  it('leaves provider-keyed rows untouched (no re-encrypt UPDATE)', async () => {
    mockQueryBySql([providerRow(encryptSecret('linode-token-abc123', 'provider'))]);

    const resolved = await getProviderTokenByType('linode');

    expect(resolved?.token).toBe('linode-token-abc123');
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('fails closed when neither key can decrypt the stored value', async () => {
    await expect(
      normalizeProviderToken('prov-1', 'not-a-valid-encrypted-payload'),
    ).rejects.toThrow();
  });

  it('re-encrypts legacy plaintext rows with the provider key when the aid is on', async () => {
    process.env.ALLOW_LEGACY_PLAINTEXT_SECRETS = 'true';
    const updateValues: string[] = [];
    mockedQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('UPDATE service_providers SET api_key_encrypted')) {
        updateValues.push(String(params?.[0]));
        return { rowCount: 1 };
      }
      return { rows: [] };
    });

    const token = await normalizeProviderToken('prov-1', 'legacy-plaintext-token');

    expect(token).toBe('legacy-plaintext-token');
    expect(updateValues).toHaveLength(1);
    expect(decryptSecret(updateValues[0], 'provider')).toBe('legacy-plaintext-token');
  });
});

describe('linodeService without a configured provider', () => {
  it('reports a clear message pointing at /admin/compute/providers', async () => {
    mockQueryBySql([providerRow(null)]);

    const result = await linodeService.testConnection();

    expect(result.success).toBe(false);
    expect(result.message).toContain('/admin/compute/providers');
  });
});

describe('LinodeToggleService provider gating', () => {
  it('refuses to enable VPS when no active provider exists', async () => {
    mockQueryBySql([providerRow(null)]);

    await expect(
      LinodeToggleService.setRuntimeEnabled(true, 'user-1'),
    ).rejects.toThrow('/admin/compute/providers');
  });

  it('reports the provider as the missing requirement in status', async () => {
    mockQueryBySql([
      providerRow(null),
      { match: 'INSERT INTO platform_integrations', result: () => ({ rowCount: 0 }) },
      { match: 'SELECT enabled FROM platform_integrations', result: () => ({ rows: [{ enabled: true }] }) },
    ]);

    const status = await LinodeToggleService.getStatus();

    expect(status.hardEnabled).toBe(false);
    expect(status.envConfigured).toBe(false);
    expect(status.missingEnv.join(' ')).toContain('Active Linode provider');
    expect(status.effectiveEnabled).toBe(false);
  });

  it('enables VPS when an active provider credential resolves', async () => {
    mockQueryBySql([
      providerRow(encryptSecret('linode-token-abc123')),
      { match: 'INSERT INTO platform_integrations', result: () => ({ rowCount: 0 }) },
      { match: 'UPDATE platform_integrations', result: () => ({ rowCount: 1 }) },
      { match: 'SELECT name FROM service_providers', result: () => ({ rows: [{ name: 'Linode Primary' }] }) },
    ]);

    await expect(
      LinodeToggleService.setRuntimeEnabled(true, 'user-1'),
    ).resolves.toBeUndefined();
    expect(mockedLogActivity).toHaveBeenCalledTimes(1);
  });
});

describe('PlatformToggleService provider gating', () => {
  it('refuses to enable App Platform when no active provider exists', async () => {
    mockQueryBySql([providerRow(null)]);

    await expect(
      PlatformToggleService.setRuntimeEnabled(true, 'user-1'),
    ).rejects.toThrow('/admin/compute/providers');
  });

  it('lists the provider and rDNS zone as requirements when both are missing', async () => {
    mockedResolveRdnsBaseDomain.mockResolvedValue(null);
    mockQueryBySql([
      providerRow(null),
      { match: 'INSERT INTO platform_integrations', result: () => ({ rowCount: 0 }) },
      { match: 'SELECT enabled FROM platform_integrations', result: () => ({ rows: [{ enabled: false }] }) },
    ]);

    const status = await PlatformToggleService.getStatus();

    expect(status.hardEnabled).toBe(false);
    expect(status.missingEnv.join(' ')).toContain('Active Linode provider');
    expect(status.missingEnv.join(' ')).toContain('rDNS zone');
  });

  it('enables App Platform when the provider and rDNS zone resolve', async () => {
    mockQueryBySql([
      providerRow(encryptSecret('linode-token-abc123')),
      { match: 'INSERT INTO platform_integrations', result: () => ({ rowCount: 0 }) },
      { match: 'UPDATE platform_integrations', result: () => ({ rowCount: 1 }) },
    ]);

    await expect(
      PlatformToggleService.setRuntimeEnabled(true, 'user-1'),
    ).resolves.toBeUndefined();
  });
});
