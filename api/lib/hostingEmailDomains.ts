import { config } from "../config/index.js";
import { unwrapItems } from "./unwrapItems.js";
import { EnhanceService } from "../services/enhanceService.js";

export const EMAIL_DOMAIN_NOTE =
  "Email creation can only use customer-owned domains mapped to this website in Enhance. Preview, staging, and internal Enhance domains are not valid mailbox domains.";

export const MAIL_SSL_DOMAIN_INELIGIBLE =
  "Mail SSL can only be issued for customer-owned domains. Preview, staging, and internal Enhance domains are not eligible.";

const INTERNAL_MAPPING_KINDS = new Set([
  "preview",
  "staging",
  "internal",
  "serverhostname",
  "server-hostname",
]);

export type EligibleEmailDomain = {
  id: string;
  domain: string;
  is_primary: boolean;
  mappingKind: string | null;
  emailEligible: boolean;
};

export type EligibleEmailDomainsResult = {
  domains: EligibleEmailDomain[];
  excludedCount: number;
  stagingDomains: string[];
};

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeDomainName(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
}

function collectDomainLikeValues(value: unknown, names: Set<string>) {
  if (!value) return;
  if (typeof value === "string") {
    const normalized = normalizeDomainName(value);
    if (normalized) names.add(normalized);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectDomainLikeValues(item, names));
    return;
  }
  if (isRecord(value)) {
    for (const nestedValue of Object.values(value)) {
      collectDomainLikeValues(nestedValue, names);
    }
  }
}

export function getKnownPreviewDomains(
  serverDomains: unknown,
  stagingDomain: string | null,
): Set<string> {
  const names = new Set<string>();
  if (stagingDomain) names.add(normalizeDomainName(stagingDomain));

  if (isRecord(serverDomains)) {
    for (const [key, value] of Object.entries(serverDomains)) {
      const keyName = key.toLowerCase();
      if (
        keyName.includes("staging") ||
        keyName.includes("preview") ||
        keyName.includes("internal")
      ) {
        collectDomainLikeValues(value, names);
      }
    }
  }

  return names;
}

export function isPreviewDomain(domainName: string, previewDomains: Set<string>): boolean {
  const normalized = normalizeDomainName(domainName);
  if (!normalized) return true;

  for (const previewDomain of previewDomains) {
    if (normalized === previewDomain || normalized.endsWith(`.${previewDomain}`)) {
      return true;
    }
  }

  return false;
}

export function normalizeMappedEmailDomain(
  domain: any,
  previewDomains: Set<string>,
): EligibleEmailDomain {
  const id = String(domain?.id ?? domain?.domainId ?? domain?.domain_id ?? "");
  const domainName = normalizeDomainName(domain?.domain ?? domain?.name);
  const mappingKind = String(
    domain?.mappingKind ?? domain?.mapping_kind ?? domain?.kind ?? "",
  ).toLowerCase();
  const isInternalMapping = INTERNAL_MAPPING_KINDS.has(mappingKind);
  const emailEligible = Boolean(
    id && domainName && !isInternalMapping && !isPreviewDomain(domainName, previewDomains),
  );

  return {
    id,
    domain: domainName,
    is_primary: Boolean(
      domain?.is_primary ?? domain?.isPrimary ?? domain?.mappingKind === "primary",
    ),
    mappingKind: domain?.mappingKind ?? domain?.mapping_kind ?? null,
    emailEligible,
  };
}

export async function getEligibleEmailDomains(
  orgId: string,
  websiteId: string,
): Promise<EligibleEmailDomainsResult> {
  const [domains, serverDomains, stagingDomain] = await Promise.all([
    EnhanceService.getWebsiteDomainMappings(orgId, websiteId),
    EnhanceService.getWebsiteServerDomains(orgId, websiteId).catch(() => null),
    config.ENHANCE_MASTER_ORG_ID
      ? EnhanceService.getStagingDomain(config.ENHANCE_MASTER_ORG_ID).catch(() => null)
      : Promise.resolve(null),
  ]);

  const previewDomains = getKnownPreviewDomains(serverDomains, stagingDomain);
  const allDomains = unwrapItems(domains)
    .map((domain: any) => normalizeMappedEmailDomain(domain, previewDomains))
    .filter((domain: EligibleEmailDomain) => domain.id && domain.domain);

  return {
    domains: allDomains.filter((domain) => domain.emailEligible),
    excludedCount: allDomains.filter((domain) => !domain.emailEligible).length,
    stagingDomains: Array.from(previewDomains),
  };
}

/** Returns true when the domain mapping id is eligible for mailboxes / mail SSL. */
export async function isDomainEmailEligible(
  orgId: string,
  websiteId: string,
  domainId: string,
): Promise<boolean> {
  const eligible = await getEligibleEmailDomains(orgId, websiteId);
  const normalizedId = String(domainId);
  return eligible.domains.some((domain) => domain.id === normalizedId);
}
