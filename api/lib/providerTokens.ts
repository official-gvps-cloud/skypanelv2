import { query } from "./database.js";
import { encryptSecret, decryptSecret } from "./crypto.js";

export type ProviderType = "linode";

function providerLogContext(providerId: string) {
  return { providerId };
}

/**
 * Normalizes a provider token to the dedicated 'provider' encryption key.
 *
 * Rows encrypted under the legacy shared 'ssh' key (or stored as legacy
 * plaintext when that migration aid was enabled) are transparently
 * re-encrypted with the 'provider' key on first read. GCM authentication
 * success/failure discriminates which key encrypted a given row.
 */
export async function normalizeProviderToken(
  providerId: string,
  encryptedValue: string | null
): Promise<string | null> {
  if (!encryptedValue) {
    return null;
  }

  let decrypted: string;
  let needsReEncrypt = false;

  try {
    const providerKeyed = decryptSecret(encryptedValue, "provider");
    if (providerKeyed === encryptedValue) {
      // Legacy plaintext passthrough (non-production migration aid only).
      decrypted = providerKeyed;
      needsReEncrypt = true;
    } else {
      return providerKeyed;
    }
  } catch {
    // Not decryptable with the provider key — try the legacy shared 'ssh'
    // key used before key separation.
    try {
      const sshKeyed = decryptSecret(encryptedValue, "ssh");
      decrypted = sshKeyed;
      needsReEncrypt = true;
    } catch (err) {
      console.error(
        'normalizeProviderToken: failed to decrypt API token',
        providerLogContext(providerId),
        err
      );
      throw err;
    }
  }

  if (needsReEncrypt) {
    try {
      const reEncrypted = encryptSecret(decrypted, "provider");
      await query(
        "UPDATE service_providers SET api_key_encrypted = $1, updated_at = NOW() WHERE id = $2",
        [reEncrypted, providerId]
      );
      console.info(
        'normalizeProviderToken: re-encrypted provider token with the dedicated provider key',
        providerLogContext(providerId),
      );
    } catch (reEncryptErr) {
      console.error(
        'normalizeProviderToken: failed to re-encrypt provider token',
        providerLogContext(providerId),
        reEncryptErr
      );
    }
  }

  return decrypted;
}

export async function getProviderTokenByType(
  providerType: ProviderType
): Promise<{ providerId: string; token: string } | null> {
  const result = await query(
    "SELECT id, api_key_encrypted FROM service_providers WHERE type = $1 AND active = true ORDER BY display_order ASC LIMIT 1",
    [providerType]
  );

  if (result.rows.length === 0) {
    return null;
  }

  const row = result.rows[0];
  const token = await normalizeProviderToken(row.id, row.api_key_encrypted);

  if (!token) {
    return null;
  }

  return { providerId: row.id, token };
}

export interface ActiveProviderCredential {
  providerId: string;
  token: string;
}

const ACTIVE_TOKEN_TTL_MS = 30_000;

const activeTokenCache = new Map<ProviderType, { credential: ActiveProviderCredential | null; cachedAt: number }>();
const activeTokenInFlight = new Map<ProviderType, Promise<ActiveProviderCredential | null>>();

/**
 * Resolves the active provider's decrypted token with a short-lived cache, so
 * per-request middleware and the linodeService singleton don't query the DB on
 * every call. Negative results (no active provider) are cached too. Admin
 * provider mutations must call invalidateActiveProviderTokenCache().
 */
export async function resolveActiveProviderToken(
  providerType: ProviderType
): Promise<ActiveProviderCredential | null> {
  const cached = activeTokenCache.get(providerType);
  if (cached && Date.now() - cached.cachedAt < ACTIVE_TOKEN_TTL_MS) {
    return cached.credential;
  }

  const inFlight = activeTokenInFlight.get(providerType);
  if (inFlight) {
    return inFlight;
  }

  const load = (async () => {
    try {
      const credential = await getProviderTokenByType(providerType);
      activeTokenCache.set(providerType, { credential, cachedAt: Date.now() });
      return credential;
    } finally {
      activeTokenInFlight.delete(providerType);
    }
  })();

  activeTokenInFlight.set(providerType, load);
  return load;
}

export function invalidateActiveProviderTokenCache(providerType?: ProviderType): void {
  if (providerType) {
    activeTokenCache.delete(providerType);
  } else {
    activeTokenCache.clear();
  }
}
