/**
 * App Platform customer-facing server names.
 * Same Linode-valid alphabet as VPS (`gvps-` + 32), distinct prefix so the
 * two products never share a namespace if they ever sit in one list.
 */
import { randomBytes } from 'crypto';

const ALPHANUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
const RANDOM_ID_LENGTH = 32;
export const PLATFORM_LABEL_PREFIX = 'gapp-';
const PLACEHOLDER_LABELS = new Set(['', 'app-server', 'server']);

function randomAlphanumeric(length: number): string {
  let out = '';
  while (out.length < length) {
    const bytes = randomBytes(length);
    for (let i = 0; i < bytes.length && out.length < length; i += 1) {
      const b = bytes[i];
      if (b >= 252) continue;
      out += ALPHANUM[b % ALPHANUM.length];
    }
  }
  return out;
}

export function isPlaceholderPlatformLabel(label: string | undefined | null): boolean {
  const trimmed = String(label || '').trim().toLowerCase();
  return PLACEHOLDER_LABELS.has(trimmed);
}

export function generatePlatformServerLabel(existingLabels: string[] = []): string {
  const existing = new Set(existingLabels.map((row) => String(row || '').toLowerCase()));
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const label = `${PLATFORM_LABEL_PREFIX}${randomAlphanumeric(RANDOM_ID_LENGTH)}`;
    if (!existing.has(label)) return label;
  }
  return `${PLATFORM_LABEL_PREFIX}${randomAlphanumeric(RANDOM_ID_LENGTH)}${Date.now().toString(36).slice(-4)}`;
}

export function resolvePlatformServerLabel(
  requested: string | undefined | null,
  existingLabels: string[] = [],
): string {
  const trimmed = String(requested || '').trim().slice(0, 64);
  if (!trimmed || isPlaceholderPlatformLabel(trimmed)) {
    return generatePlatformServerLabel(existingLabels);
  }
  return trimmed;
}
