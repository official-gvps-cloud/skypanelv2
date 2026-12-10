import { randomInt } from "node:crypto";
import { query } from "./database.js";
import { EnhanceService } from "../services/enhanceService.js";
import { unwrapItems } from "./unwrapItems.js";

/** Server-assigned staging label: "s" plus 10 lowercase alphanumeric characters. */
export const GENERATED_STAGING_LABEL = /^s[a-z0-9]{10}$/;

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const LABEL_SUFFIX_LENGTH = 10;
const DEFAULT_MAX_ATTEMPTS = 5;

const TAKEN_DOMAIN_STATUSES = new Set([
  "inUseCurrentOrg",
  "inUseAnotherOrg",
  "inUseDeletedSite",
]);

function normalizeSuffix(suffix: string): string {
  return suffix.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
}

export function generateStagingLabel(nextInt: (max: number) => number = (max) => randomInt(max)): string {
  let label = "s";
  for (let i = 0; i < LABEL_SUFFIX_LENGTH; i++) {
    label += ALPHABET[nextInt(ALPHABET.length)] ?? "a";
  }
  return label;
}

export function isGeneratedStagingLabel(label: string): boolean {
  return GENERATED_STAGING_LABEL.test(label);
}

export function stagingHostname(label: string, suffix: string): string {
  return `${label}.${normalizeSuffix(suffix)}`;
}

/** Label when `domain` is `{generatedLabel}.{suffix}`, otherwise null. */
export function stagingLabelFromDomain(domain: string, suffix: string): string | null {
  const normalizedSuffix = normalizeSuffix(suffix);
  const host = domain.trim().toLowerCase();
  const suffixWithDot = `.${normalizedSuffix}`;
  if (!normalizedSuffix || !host.endsWith(suffixWithDot)) return null;
  const label = host.slice(0, -suffixWithDot.length);
  return isGeneratedStagingLabel(label) ? label : null;
}

/**
 * A staging name is taken when Enhance reports it in use, a website search
 * returns that exact hostname, or a non-cancelled local subscription already
 * holds it. `prohibited` is ignored: Enhance returns that for every name under
 * the platform staging suffix, including free ones.
 */
export function isStagingCandidateTaken(input: {
  domainCheckStatus?: string | null;
  websiteDomains: string[];
  fqdn: string;
  reservedLocally: boolean;
}): boolean {
  if (input.domainCheckStatus && TAKEN_DOMAIN_STATUSES.has(input.domainCheckStatus)) {
    return true;
  }
  const wanted = input.fqdn.trim().toLowerCase();
  if (input.websiteDomains.some((domain) => domain.trim().toLowerCase() === wanted)) {
    return true;
  }
  return input.reservedLocally;
}

export async function stagingHostnameTaken(masterOrgId: string, fqdn: string): Promise<boolean> {
  const normalized = fqdn.trim().toLowerCase();
  const [domainCheck, websites, local] = await Promise.all([
    EnhanceService.checkDomain(masterOrgId, normalized),
    EnhanceService.getWebsites(masterOrgId, {
      search: normalized,
      recursion: "infinite",
      limit: 20,
    }),
    query(
      `SELECT 1 FROM hosting_subscriptions
       WHERE lower(domain) = $1 AND status <> 'cancelled'
       LIMIT 1`,
      [normalized],
    ),
  ]);

  const websiteDomains = unwrapItems<any>(websites, ["items", "results"]).map((item) =>
    String(item?.domain ?? item?.name ?? ""),
  );

  return isStagingCandidateTaken({
    domainCheckStatus: domainCheck?.status ?? null,
    websiteDomains,
    fqdn: normalized,
    reservedLocally: local.rows.length > 0,
  });
}

/**
 * Returns a hostname Enhance does not already have, or null when every
 * attempt was taken. Throws if a check cannot be completed.
 */
export async function allocateStagingSubdomain(options: {
  suffix: string;
  isTaken: (fqdn: string) => Promise<boolean>;
  nextInt?: (max: number) => number;
  maxAttempts?: number;
}): Promise<{ domain: string; label: string } | null> {
  const suffix = normalizeSuffix(options.suffix);
  if (!suffix) return null;

  const attempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  for (let i = 0; i < attempts; i++) {
    const label = generateStagingLabel(options.nextInt);
    const domain = stagingHostname(label, suffix);
    if (!(await options.isTaken(domain))) {
      return { domain, label };
    }
  }
  return null;
}
