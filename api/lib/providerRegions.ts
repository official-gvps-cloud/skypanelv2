export const DEFAULT_LINODE_ALLOWED_REGIONS = [
  "us-east",
  "us-west",
  "us-central",
  "us-southeast",
  "eu-west",
  "eu-central",
  "ap-south",
  "ap-southeast",
  "ap-northeast",
  "ca-central",
];

/**
 * Known Linode region slugs, grouped by geography.
 * Used as the fallback region catalog when the live Linode API is unavailable.
 * (Akamai retired the per-region speedtest hosts these slugs were mapped to —
 * the browser-side latency test was removed with them.)
 */
export const KNOWN_LINODE_REGION_IDS: string[] = [
  // Americas
  "us-southeast",
  "us-ord",
  "us-central",
  "us-west",
  "us-lax",
  "us-mia",
  "us-east",
  "br-gru",
  "us-sea",
  "ca-central",
  "us-iad",
  "us-iad-2",
  // Europe
  "nl-ams",
  "eu-central",
  "de-fra-2",
  "eu-west",
  "gb-lon",
  "es-mad",
  "it-mil",
  "fr-par",
  "fr-par-2",
  "se-sto",
  // Asia-Pacific
  "in-maa",
  "id-cgk",
  "ap-west",
  "in-bom-2",
  "jp-osa",
  "ap-south",
  "sg-sin-2",
  "ap-northeast",
  "jp-tyo-3",
  "au-mel",
  "ap-southeast",
];

const normalizedLinodeDefaults = new Set(
  DEFAULT_LINODE_ALLOWED_REGIONS.map((region) => region.toLowerCase())
);

export const normalizeRegionList = (regions: string[]): string[] =>
  Array.from(
    new Set(
      regions
        .map((value) => value.trim().toLowerCase())
        .filter((value) => value.length > 0)
    )
  );

export const matchesDefaultAllowedRegions = (
  normalizedRegions: string[]
): boolean => {
  if (normalizedRegions.length === 0) {
    return false;
  }

  if (normalizedRegions.length !== normalizedLinodeDefaults.size) {
    return false;
  }
  return normalizedRegions.every((region) =>
    normalizedLinodeDefaults.has(region)
  );
};

export const shouldFilterByAllowedRegions = (
  normalizedRegions: string[]
): boolean => normalizedRegions.length > 0;

export const parseStoredAllowedRegions = (rawValue: unknown): string[] => {
  if (!rawValue) {
    return [];
  }

  if (Array.isArray(rawValue)) {
    return normalizeRegionList(
      rawValue.filter((value: unknown): value is string => typeof value === "string")
    );
  }

  if (typeof rawValue === "string") {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      return [];
    }

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return normalizeRegionList(
          parsed.filter((value: unknown): value is string => typeof value === "string")
        );
      }
    } catch (err) {
      console.warn("Failed to parse stored allowed_regions value", err);
    }
  }

  if (typeof rawValue === "object" && rawValue !== null) {
    // Handle JSONB objects that might resemble {"0": "region"}
    try {
      const entries = Object.values(rawValue);
      if (entries.length > 0) {
        return normalizeRegionList(
          entries.filter((value: unknown): value is string => typeof value === "string")
        );
      }
    } catch (err) {
      console.warn("Failed to normalize structured allowed_regions value", err);
    }
  }

  return [];
};

/**
 * Resolve the admin-enabled region allowlist for a VPS provider
 * (`/admin#regions` Access tab). Prefers `provider_region_overrides`, else
 * `service_providers.allowed_regions`. Empty list = unrestricted (same as VPS).
 */
export async function resolveProviderAllowedRegions(
  providerId: string,
  queryFn: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Array<Record<string, unknown>> }>,
): Promise<string[]> {
  let allowedRegions: string[] = [];

  try {
    const overridesResult = await queryFn(
      "SELECT region FROM provider_region_overrides WHERE provider_id = $1",
      [providerId],
    );
    if (overridesResult.rows.length > 0) {
      allowedRegions = normalizeRegionList(
        overridesResult.rows
          .map((row) => row.region)
          .filter((value): value is string => typeof value === "string"),
      );
    }
  } catch (overrideErr: unknown) {
    const message = String(
      (overrideErr as { message?: string })?.message || "",
    ).toLowerCase();
    const relationMissing =
      message.includes("relation") &&
      message.includes("provider_region_overrides");
    if (!relationMissing) {
      throw overrideErr;
    }
  }

  if (allowedRegions.length === 0) {
    const providerResult = await queryFn(
      "SELECT allowed_regions FROM service_providers WHERE id = $1 AND active = true LIMIT 1",
      [providerId],
    );
    allowedRegions = parseStoredAllowedRegions(
      providerResult.rows[0]?.allowed_regions ?? null,
    );
  }

  return allowedRegions;
}

/** True when `region` is allowed under `/admin#regions` semantics. */
export function isRegionAllowed(
  region: string,
  allowedRegions: string[],
): boolean {
  if (!shouldFilterByAllowedRegions(allowedRegions)) {
    return true;
  }
  return allowedRegions.includes(region.trim().toLowerCase());
}
