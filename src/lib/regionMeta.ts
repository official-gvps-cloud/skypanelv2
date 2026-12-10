/**
 * Continent grouping and SkyPanel-facing capability labels for public regions.
 * Linode product names that we do not sell are dropped, not renamed.
 */

export type RegionContinent = "americas" | "europe" | "asia_pacific" | "other";

export const CONTINENT_LABELS: Record<RegionContinent, string> = {
  americas: "Americas",
  europe: "Europe",
  asia_pacific: "Asia-Pacific",
  other: "Other",
};

const COUNTRY_CONTINENT: Record<string, RegionContinent> = {
  us: "americas",
  ca: "americas",
  br: "americas",
  mx: "americas",
  ar: "americas",
  cl: "americas",
  gb: "europe",
  uk: "europe",
  de: "europe",
  nl: "europe",
  fr: "europe",
  es: "europe",
  it: "europe",
  se: "europe",
  pl: "europe",
  ie: "europe",
  fi: "europe",
  be: "europe",
  ch: "europe",
  no: "europe",
  at: "europe",
  sg: "asia_pacific",
  jp: "asia_pacific",
  au: "asia_pacific",
  in: "asia_pacific",
  id: "asia_pacific",
  kr: "asia_pacific",
  hk: "asia_pacific",
  tw: "asia_pacific",
  nz: "asia_pacific",
  za: "other",
};

export function continentForCountry(country: string | undefined | null): RegionContinent {
  if (!country) return "other";
  const code = country.trim().toLowerCase();
  if (code.length === 2 && COUNTRY_CONTINENT[code]) {
    return COUNTRY_CONTINENT[code];
  }
  return COUNTRY_CONTINENT[code] ?? "other";
}

export type RegionCapability = "volumes" | "gpu" | "premium" | "backups";

export const CAPABILITY_LABELS: Record<RegionCapability, string> = {
  volumes: "Volumes",
  gpu: "GPU",
  premium: "Premium CPU",
  backups: "Backups",
};

const RAW_CAPABILITY_MAP: Record<string, RegionCapability> = {
  "block storage": "volumes",
  "gpu linodes": "gpu",
  gpus: "gpu",
  gpu: "gpu",
  "premium plans": "premium",
  backups: "backups",
};

export function mapRegionCapabilities(raw: string[] | undefined | null): RegionCapability[] {
  if (!raw || raw.length === 0) return [];
  const seen = new Set<RegionCapability>();
  for (const entry of raw) {
    const mapped = RAW_CAPABILITY_MAP[entry.trim().toLowerCase()];
    if (mapped) seen.add(mapped);
  }
  return (["volumes", "gpu", "premium", "backups"] as const).filter((key) =>
    seen.has(key),
  );
}

export function regionDisplayName(region: {
  displayLabel?: string;
  label: string;
}): string {
  return region.displayLabel?.trim() || region.label;
}

export function regionDisplayCountry(region: {
  displayCountry?: string;
  country?: string;
}): string {
  return region.displayCountry?.trim() || region.country || "";
}

/** Leading city token from a label like "Newark, NJ". */
export function regionCityName(region: {
  displayLabel?: string;
  label: string;
}): string {
  const label = regionDisplayName(region);
  const comma = label.indexOf(",");
  return (comma === -1 ? label : label.slice(0, comma)).trim();
}
