import { decryptSecret, encryptSecret } from './crypto.js';

export function encryptEnvMap(env: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!env) return out;
  for (const [key, value] of Object.entries(env)) {
    if (!key) continue;
    out[key] = encryptSecret(String(value ?? ''), 'provider');
  }
  return out;
}

export function decryptEnvMap(enc: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!enc || typeof enc !== 'object') return out;
  for (const [key, value] of Object.entries(enc as Record<string, unknown>)) {
    if (typeof value !== 'string' || !value) continue;
    try {
      out[key] = decryptSecret(value, 'provider');
    } catch {
      // Skip undecryptable keys rather than failing the whole deploy.
    }
  }
  return out;
}
