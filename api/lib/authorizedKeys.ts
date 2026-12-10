import { query } from './database.js';
import { logError } from './errorHandling.js';

/**
 * Single-line OpenSSH public key: `<type> <base64-data> [comment]`. No
 * leading key options (`command=`, `environment=`, `restrict`, …) and no
 * embedded newlines — either would let a customer-supplied string smuggle
 * extra `authorized_keys` directives into the Linode create/rebuild payload.
 */
const OPENSSH_PUBLIC_KEY_RE =
  /^(ssh-(rsa|dss|ed25519|ecdsa-sha2-nistp(256|384|521))|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com) [A-Za-z0-9+/]+=*( \S.*)?$/;

function isSafeOpenSshPublicKey(key: string): boolean {
  if (key.includes('\n') || key.includes('\r')) return false;
  return OPENSSH_PUBLIC_KEY_RE.test(key.trim());
}

/**
 * Org-scoped resolution of customer-supplied SSH key references into public
 * key material for Linode `authorized_keys` at create/rebuild time.
 *
 * Input entries may be raw public keys (`ssh-…`/`sk-…`), internal
 * `user_ssh_keys.id` values, or `linode_key_id` values — the wizard picker
 * returns `linode_key_id || id`, so both shapes must resolve. Lookup is
 * strictly scoped to the organization: a foreign key id is dropped, never
 * returned. Unresolvable ids warn-and-drop rather than fail the create.
 */
export async function resolveAuthorizedKeys(opts: {
  organizationId: string;
  sshKeys: unknown;
}): Promise<string[]> {
  if (!Array.isArray(opts.sshKeys) || opts.sshKeys.length === 0) {
    return [];
  }

  const normalizedKeys = (opts.sshKeys as unknown[])
    .map((value) => {
      if (typeof value === 'string' || typeof value === 'number') {
        return String(value).trim();
      }
      if (value && typeof value === 'object' && 'id' in (value as object)) {
        return String((value as { id: unknown }).id).trim();
      }
      return '';
    })
    .filter((value) => value.length > 0);

  if (normalizedKeys.length === 0) {
    return [];
  }

  const directPublicKeys: string[] = [];
  const requestedKeyIds: string[] = [];

  for (const key of normalizedKeys) {
    if (key.startsWith('ssh-') || key.startsWith('sk-')) {
      if (isSafeOpenSshPublicKey(key)) {
        directPublicKeys.push(key);
      } else {
        console.warn(
          'Rejected malformed or unsafe SSH public key at App Platform/VPS create',
          { keyPrefix: key.slice(0, 12) },
        );
      }
    } else {
      requestedKeyIds.push(key);
    }
  }

  const resolvedKeys: string[] = [...directPublicKeys];

  if (requestedKeyIds.length > 0) {
    try {
      // Query local database with organization scoping instead of fetching
      // ALL keys from the provider API to prevent cross-org exposure.
      const dbKeys = await query(
        `SELECT id, linode_key_id, public_key
         FROM user_ssh_keys
         WHERE organization_id = $1`,
        [opts.organizationId],
      );

      const keyLookup = new Map<string, string>();
      for (const row of dbKeys.rows) {
        if (row.id) keyLookup.set(String(row.id), row.public_key);
        if (row.linode_key_id) keyLookup.set(String(row.linode_key_id), row.public_key);
      }

      for (const keyId of requestedKeyIds) {
        const matchedKey = keyLookup.get(keyId);
        if (matchedKey && matchedKey.trim().length > 0) {
          resolvedKeys.push(matchedKey.trim());
        } else {
          console.warn(
            'Selected SSH key could not be resolved to a public key for this organization',
            { keyId, organizationId: opts.organizationId },
          );
        }
      }

      if (resolvedKeys.length < directPublicKeys.length + requestedKeyIds.length) {
        console.warn(
          'Some SSH keys were not resolved to public keys or do not belong to this organization',
          {
            requested: requestedKeyIds,
            resolved: resolvedKeys.length,
          },
        );
      }
    } catch (sshKeyErr) {
      logError('SSH key resolution', sshKeyErr, {
        organizationId: opts.organizationId,
        requestedKeys: requestedKeyIds,
      });
    }
  }

  return Array.from(new Set(resolvedKeys));
}
