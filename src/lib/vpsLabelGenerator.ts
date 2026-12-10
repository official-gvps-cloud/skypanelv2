/**
 * VPS Label Generation Utility
 *
 * Labels are `gvps-` + 32 lowercase alphanumeric characters.
 * Word-pair labels (e.g. vps-calm-pulse) collide as fleet size grows;
 * 32-char random IDs make collisions negligible while staying Linode-valid.
 */

/** Lowercase only — Linode labels reject uppercase. */
const ALPHANUM = "abcdefghijklmnopqrstuvwxyz0123456789";
const RANDOM_ID_LENGTH = 32;
const LABEL_PREFIX = "gvps-";

/**
 * Cryptographically strong random alphanumeric string (lowercase a-z0-9).
 */
function randomAlphanumeric(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    // Rejection sampling avoids modulo bias when alphabet size is not a power of 2.
    // 36 does not divide 256 evenly; re-roll values that would bias.
    let b = bytes[i];
    // Fast path: re-sample single bytes that fall in the biased remainder.
    // For alphabet size 36, valid range is 0..251 (252 = 7*36).
    while (b >= 252) {
      const retry = new Uint8Array(1);
      crypto.getRandomValues(retry);
      b = retry[0];
    }
    out += ALPHANUM[b % ALPHANUM.length];
  }
  return out;
}

/**
 * Generate a unique VPS label: `gvps-` + 32 random a-z0-9 chars.
 *
 * @param _companyName - Unused (kept for call-site compatibility). Always `gvps`.
 * @param existingLabels - Existing instance labels to avoid (client-side dedupe).
 * @param maxAttempts - Retries if a generated id collides with existingLabels.
 */
function generatePrefixedLabel(
  prefix: string,
  existingLabels: string[],
  maxAttempts: number = 100,
): string {
  const existingSet = new Set(
    existingLabels.map((label) => label.toLowerCase())
  );

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const label = `${prefix}${randomAlphanumeric(RANDOM_ID_LENGTH)}`;
    if (!existingSet.has(label)) {
      return label;
    }
  }

  // Astronomically unlikely; still fail safe with extra entropy.
  return `${prefix}${randomAlphanumeric(RANDOM_ID_LENGTH)}${Date.now().toString(36).slice(-4)}`;
}

export function generateUniqueVPSLabel(
  _companyName: string,
  existingLabels: string[],
  maxAttempts: number = 100
): string {
  return generatePrefixedLabel(LABEL_PREFIX, existingLabels, maxAttempts);
}

/** App Platform display name. Distinct prefix from VPS `gvps-`. */
export function generateUniquePlatformLabel(
  existingLabels: string[],
  maxAttempts: number = 100
): string {
  return generatePrefixedLabel("gapp-", existingLabels, maxAttempts);
}

/**
 * Validate if a label meets Linode's requirements
 * - 3-63 characters
 * - Lowercase alphanumeric and hyphens only
 * - Cannot start or end with hyphen
 */
export function isValidLinodeLabel(label: string): boolean {
  if (label.length < 3 || label.length > 63) return false;
  if (!/^[a-z0-9-]+$/.test(label)) return false;
  if (label.startsWith("-") || label.endsWith("-")) return false;
  return true;
}
