import { config } from "../config/index.js";
import { EnhanceService } from "../services/enhanceService.js";

export type HostnameValidation =
  | { ok: true; hostname: string }
  | { ok: false; error: string };

export function normalizeCustomerHostname(raw: unknown): HostnameValidation {
  const host = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (!host) return { ok: false, error: "Domain is required" };
  if (host.length > 253) {
    return { ok: false, error: "Domain must be 253 characters or fewer" };
  }
  if (!host.includes(".")) {
    return { ok: false, error: "Enter a fully-qualified domain such as example.com" };
  }
  for (const label of host.split(".")) {
    if (!label) return { ok: false, error: "Domain contains an empty label" };
    if (label.length > 63) {
      return { ok: false, error: "Each domain label must be 63 characters or fewer" };
    }
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)) {
      return {
        ok: false,
        error: "Domain labels may only contain letters, numbers, and hyphens",
      };
    }
  }
  return { ok: true, hostname: host };
}

export function isUnderStagingSuffix(
  hostname: string,
  stagingSuffix: string | null | undefined,
): boolean {
  const suffix = String(stagingSuffix ?? "")
    .trim()
    .toLowerCase()
    .replace(/^\.+|\.+$/g, "");
  if (!suffix) return false;
  const host = hostname.trim().toLowerCase();
  return host === suffix || host.endsWith(`.${suffix}`);
}

export function mappingDomainName(domain: any): string {
  return String(domain?.domain ?? domain?.name ?? "")
    .trim()
    .toLowerCase();
}

export function mappingDomainId(domain: any): string {
  return String(domain?.id ?? domain?.domainId ?? domain?.domain_id ?? "").trim();
}

/**
 * Validate a customer-owned hostname and reject staging / in-use / prohibited
 * names. `allowWebsiteId` treats inUseCurrentOrg on that website as already
 * mapped (safe to set primary).
 */
export async function assertMappableCustomerDomain(
  enhanceOrgId: string,
  raw: unknown,
  options?: { allowWebsiteId?: string },
): Promise<HostnameValidation> {
  const parsed = normalizeCustomerHostname(raw);
  if (!parsed.ok) return parsed;

  const stagingSuffix = config.ENHANCE_MASTER_ORG_ID
    ? await EnhanceService.getStagingDomain(config.ENHANCE_MASTER_ORG_ID).catch(() => null)
    : null;
  if (isUnderStagingSuffix(parsed.hostname, stagingSuffix)) {
    return {
      ok: false,
      error: "Enter a domain you own. Staging and preview hostnames cannot be used here.",
    };
  }

  try {
    const check = await EnhanceService.checkDomain(enhanceOrgId, parsed.hostname);
    const status = check?.status;
    if (status === "inUseCurrentOrg") {
      const existingWebsiteId = String(check?.websiteId ?? "");
      if (options?.allowWebsiteId && existingWebsiteId === String(options.allowWebsiteId)) {
        return parsed;
      }
      return { ok: false, error: "This domain is already in use on another website in your account." };
    }
    if (status === "inUseAnotherOrg") {
      return { ok: false, error: "This domain is already in use by another hosting plan." };
    }
    if (status === "prohibited") {
      return { ok: false, error: "This domain is not available for hosting." };
    }
    if (status === "inUseDeletedSite") {
      return { ok: false, error: "This domain is still attached to a deleted website. Contact support." };
    }
  } catch {
    // Enhance check is best-effort; create/map still validates remotely.
  }

  return parsed;
}
