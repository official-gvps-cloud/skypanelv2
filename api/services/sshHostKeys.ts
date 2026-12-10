import { createHash } from 'crypto';
import { config } from '../config/index.js';

/**
 * LISH gateway host key fingerprint management.
 *
 * Linode publishes the SSH fingerprints for each regional LISH gateway. The
 * set of trusted fingerprints can be configured via the `LISH_HOST_KEYS`
 * environment variable (JSON array of {@link LishHostKeyEntry}).
 *
 * Fingerprints are SHA256 of the SSH wire-format public key, formatted
 * `SHA256:<base64>` — the same format `ssh-keygen -lf` prints.
 *
 * Behavior when no fingerprints are configured:
 *  - `LISH_HOST_KEYS_REQUIRED=true`  → connection refused (fail closed)
 *  - otherwise (default)            → warning logged, connection allowed
 *    (preserves current behavior until an operator pins real keys)
 */

export interface LishHostKeyEntry {
  /** Linode region id (e.g. "us-east"), or "*" to match every region. */
  region: string;
  /** `SHA256:<base64>` fingerprint, as printed by `ssh-keygen -lf`. */
  fingerprint: string;
  /** Optional key type hint (informational; matching is by fingerprint). */
  keyType?: 'ssh-rsa' | 'ssh-ed25519' | 'ecdsa-sha2-nistp256' | 'ssh-dss';
}

let cache: LishHostKeyEntry[] | null = null;

function getEntries(): LishHostKeyEntry[] {
  if (cache) return cache;
  const fromEnv = config.LISH_HOST_KEYS;
  cache = Array.isArray(fromEnv) ? fromEnv : [];
  return cache;
}

/** Clear the cached entries. Intended for tests / hot-reload. */
export function _resetHostKeyCache(): void {
  cache = null;
}

/**
 * Compute the SHA256 fingerprint of an SSH public key buffer, formatted the
 * same way `ssh-keygen -lf` prints it (raw key bytes, no algorithm prefix,
 * base64 with trailing `=` padding stripped).
 */
export function fingerprintKey(key: Buffer): string {
  const hash = createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
  return `SHA256:${hash}`;
}

/**
 * Factory: returns an ssh2 `hostVerifier` callback for the given region.
 *
 * The callback resolves `true` only if the host key fingerprint matches a
 * known LISH entry. When no entries are configured the behavior depends on
 * `LISH_HOST_KEYS_REQUIRED`: refused when `true`, allowed-with-warning
 * otherwise.
 */
export function getLishHostVerifier(region: string | null) {
  return (key: Buffer, callback: (err: Error | null, verified: boolean) => void) => {
    const entries = getEntries().filter(
      (e) => !region || e.region === region || e.region === '*',
    );

    if (entries.length === 0) {
      const required = config.LISH_HOST_KEYS_REQUIRED === true;
      if (required) {
        return callback(
          new Error(
            `No configured LISH host keys for region=${region ?? 'unknown'}; refusing connection. Set LISH_HOST_KEYS or unset LISH_HOST_KEYS_REQUIRED to override.`,
          ),
          false,
        );
      }
      console.warn(
        `[sshHostKeys] No LISH host keys configured; LISH_HOST_KEYS_REQUIRED is not true — host key will NOT be verified. Pin LISH_HOST_KEYS for production hardening.`,
      );
      return callback(null, true);
    }

    const fp = fingerprintKey(key);
    const trusted = entries.some((e) => e.fingerprint === fp);
    if (!trusted) {
      console.error(`[sshHostKeys] Host key fingerprint mismatch for region=${region ?? 'unknown'}: got ${fp}, no trusted entry matched.`);
    }
    return callback(null, trusted);
  };
}
