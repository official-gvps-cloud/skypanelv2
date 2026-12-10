import express, { Request, Response } from "express";
import { query } from "../lib/database.js";
import { linodeService } from "../services/linodeService.js";
import {
  DEFAULT_LINODE_ALLOWED_REGIONS,
  KNOWN_LINODE_REGION_IDS,
  parseStoredAllowedRegions,
  normalizeRegionList,
} from "../lib/providerRegions.js";
import {
  getPublicHostingPricing,
  getPublicPlatformPricing,
  getPublicVpsPricing,
} from "../services/publicPricingService.js";
import { getFxSnapshot } from "../services/currencyRateService.js";
import { sendSafeErrorResponse } from "../lib/errorHandling.js";

const router = express.Router();

// ============================================================================
// Regions Cache for public endpoints
// ============================================================================
interface PublicRegion {
  id: string;
  label: string;
  country: string;
  status: string;
  site_type: string;
  displayLabel?: string;
  displayCountry?: string;
  capabilities?: string[];
}

/** Build public regions without calling Linode (allowlist / static catalog). */
function buildRegionsFromIds(
  regionIds: string[],
  displayLabels: Record<string, { displayLabel: string; displayCountry: string }>,
): PublicRegion[] {
  return regionIds.map((rawId) => {
    const id = rawId.toLowerCase();
    const labelInfo = displayLabels[id];
    return {
      id,
      label: labelInfo?.displayLabel || id,
      country: labelInfo?.displayCountry || "",
      status: "ok",
      site_type: "core",
      displayLabel: labelInfo?.displayLabel || undefined,
      displayCountry: labelInfo?.displayCountry || undefined,
      capabilities: [],
    };
  });
}

function resolveFallbackRegionIds(allowedRegionSet: Set<string>): string[] {
  if (allowedRegionSet.size > 0) {
    return Array.from(allowedRegionSet).sort();
  }
  // Unrestricted allowlist + Linode down: use known catalog slugs so the
  // homepage globe / region count still render something real.
  const knownSlugs = normalizeRegionList(KNOWN_LINODE_REGION_IDS);
  if (knownSlugs.length > 0) {
    return knownSlugs.sort();
  }
  return normalizeRegionList([...DEFAULT_LINODE_ALLOWED_REGIONS]).sort();
}

// Fetch region display labels from database
async function getRegionDisplayLabels(): Promise<Record<string, { displayLabel: string; displayCountry: string }>> {
  try {
    const result = await query(
      `SELECT region_id, display_label, display_country FROM region_display_labels WHERE provider = 'linode'`
    );
    const labels: Record<string, { displayLabel: string; displayCountry: string }> = {};
    for (const row of result.rows) {
      labels[row.region_id] = {
        displayLabel: row.display_label,
        displayCountry: row.display_country,
      };
    }
    return labels;
  } catch (err) {
    console.warn("Could not fetch region display labels:", err);
    return {};
  }
}

interface CachedRegions {
  regions: PublicRegion[];
  count: number;
  timestamp: number;
}

let regionsCache: CachedRegions | null = null;
const REGIONS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function isRegionsCacheValid(): boolean {
  if (!regionsCache) return false;
  return Date.now() - regionsCache.timestamp < REGIONS_CACHE_TTL_MS;
}

export function invalidateRegionsCache(): void {
  regionsCache = null;
}

/**
 * GET /api/pricing/public-regions
 * 
 * Public endpoint to retrieve allowed regions from all active providers.
 * Returns only regions that are enabled by admin in the provider configuration.
 * Cached for 5 minutes.
 */
router.get("/public-regions", async (_req: Request, res: Response) => {
  try {
    // Check cache first
    if (isRegionsCacheValid() && regionsCache) {
      return res.json({
        success: true,
        regions: regionsCache.regions,
        count: regionsCache.count,
        cached: true,
        cacheExpiry: new Date(regionsCache.timestamp + REGIONS_CACHE_TTL_MS).toISOString(),
      });
    }

    // Fetch all active providers
    const providersResult = await query(
      `SELECT id, type, allowed_regions FROM service_providers WHERE active = true`
    );

    // Collect all allowed regions across providers
    const allowedRegionSet = new Set<string>();

    for (const provider of providersResult.rows) {
      if (provider.type !== "linode") continue;

      // Try to get regions from provider_region_overrides first
      let providerAllowedRegions: string[] = [];
      try {
        const overridesResult = await query(
          "SELECT region FROM provider_region_overrides WHERE provider_id = $1",
          [provider.id]
        );

        if (overridesResult.rows.length > 0) {
          providerAllowedRegions = normalizeRegionList(
            overridesResult.rows
              .map((row) => row.region)
              .filter((value): value is string => typeof value === "string")
          );
        }
      } catch (err: any) {
        const message = String(err?.message || "").toLowerCase();
        const missingTable =
          message.includes("relation") &&
          message.includes("provider_region_overrides");
        if (!missingTable) {
          console.warn("Error fetching provider_region_overrides:", err);
        }
      }

      // Fall back to allowed_regions JSONB column
      if (providerAllowedRegions.length === 0) {
        providerAllowedRegions = parseStoredAllowedRegions(provider.allowed_regions);
      }

      // Add to the set
      providerAllowedRegions.forEach((region) => allowedRegionSet.add(region));
    }

    // Fetch display labels for whitelabeling (independent of Linode)
    const displayLabels = await getRegionDisplayLabels();

    let allowedRegions: PublicRegion[] = [];
    let degraded = false;

    try {
      // Fetch all Linode regions for live labels / status / site_type
      const linodeRegions = await linodeService.getLinodeRegions();

      // Empty allowlist = admin "default" mode (unrestricted) → all Linode regions.
      allowedRegions = linodeRegions
        .filter((region) => {
          const slug = region.id?.toLowerCase() || "";
          if (allowedRegionSet.size === 0) return Boolean(slug);
          return allowedRegionSet.has(slug);
        })
        .map((region) => {
          const slug = region.id?.toLowerCase() || "";
          const labelInfo = displayLabels[slug] || displayLabels[region.id];
          return {
            id: region.id,
            label: region.label || region.id,
            country: region.country || "",
            status: region.status || "unknown",
            site_type: region.site_type || "core",
            displayLabel: labelInfo?.displayLabel || undefined,
            displayCountry: labelInfo?.displayCountry || undefined,
            capabilities: Array.isArray(region.capabilities)
              ? region.capabilities
              : [],
          };
        });
    } catch (linodeErr) {
      console.warn(
        "Linode regions unavailable for public-regions; serving fallback:",
        linodeErr,
      );
      degraded = true;

      // Prefer stale cache over inventing rows when we previously had a good payload
      if (regionsCache && regionsCache.regions.length > 0) {
        return res.json({
          success: true,
          regions: regionsCache.regions,
          count: regionsCache.count,
          cached: true,
          stale: true,
          degraded: true,
          cacheExpiry: new Date(
            regionsCache.timestamp + REGIONS_CACHE_TTL_MS,
          ).toISOString(),
        });
      }

      allowedRegions = buildRegionsFromIds(
        resolveFallbackRegionIds(allowedRegionSet),
        displayLabels,
      );
    }

    // Update cache (including degraded payloads so cold restarts still have something)
    regionsCache = {
      regions: allowedRegions,
      count: allowedRegions.length,
      timestamp: Date.now(),
    };

    res.json({
      success: true,
      regions: allowedRegions,
      count: allowedRegions.length,
      cached: false,
      degraded,
      cacheExpiry: new Date(Date.now() + REGIONS_CACHE_TTL_MS).toISOString(),
    });
  } catch (error) {
    console.error("Public regions fetch error:", error);

    // Last resort: never 500 the marketing homepage if we have any prior cache
    if (regionsCache && regionsCache.regions.length > 0) {
      return res.json({
        success: true,
        regions: regionsCache.regions,
        count: regionsCache.count,
        cached: true,
        stale: true,
        degraded: true,
        cacheExpiry: new Date(
          regionsCache.timestamp + REGIONS_CACHE_TTL_MS,
        ).toISOString(),
      });
    }

    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to fetch regions",
    });
  }
});

/**
 * GET /api/pricing/fx
 *
 * Public USD→display FX snapshot for catalog/portal price conversion.
 * Ledger, wallets, invoices, and PayRam top-ups remain USD.
 */
router.get("/fx", async (_req: Request, res: Response) => {
  try {
    const snapshot = await getFxSnapshot();
    res.json({
      success: true,
      base: snapshot.base,
      rates: snapshot.rates,
      updatedAt: snapshot.updatedAt,
      currencies: snapshot.currencies,
      stale: snapshot.stale,
    });
  } catch (error) {
    console.error("Public FX rates fetch error:", error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to fetch exchange rates",
    });
  }
});

/**
 * GET /api/pricing/vps
 * 
 * Public endpoint to retrieve available VPS plans for pricing display.
 * No authentication required - this is for public pricing pages.
 */
router.get("/vps", async (_req: Request, res: Response) => {
  try {
    res.json(await getPublicVpsPricing());
  } catch (error) {
    console.error("Public VPS plans fetch error:", error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to fetch VPS plans",
    });
  }
});

/**
 * GET /api/pricing/hosting
 *
 * Public endpoint to retrieve active Enhance hosting plans for pricing display.
 * No authentication required - this is for public pricing pages.
 */
router.get("/hosting", async (_req: Request, res: Response) => {
  try {
    res.json(await getPublicHostingPricing());
  } catch (error) {
    console.error("Public hosting plans fetch error:", error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to fetch hosting plans",
    });
  }
});

/**
 * GET /api/pricing/platform
 *
 * Public endpoint to retrieve active App Platform plans for pricing display.
 * No authentication required - this is for public pricing pages.
 */
router.get("/platform", async (_req: Request, res: Response) => {
  try {
    res.json(await getPublicPlatformPricing());
  } catch (error) {
    console.error("Public App Platform plans fetch error:", error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to fetch App Platform plans",
    });
  }
});

/**
 * GET /api/pricing/category-mappings
 *
 * Public endpoint to retrieve enabled category mappings for white-label display.
 * No authentication required - this is for public pricing pages.
 */
router.get("/category-mappings", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT
         original_category,
         custom_name,
         custom_description,
         display_order
       FROM vps_category_mappings
       WHERE enabled = true
       ORDER BY display_order ASC, original_category ASC`
    );

    const mappings = result.rows.map((row: any) => ({
      original_category: row.original_category,
      custom_name: row.custom_name,
      custom_description: row.custom_description,
      display_order: row.display_order,
    }));

    res.json({
      success: true,
      mappings,
    });
  } catch (error) {
    console.error("Public category mappings fetch error:", error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to fetch category mappings",
    });
  }
});

/**
 * GET /api/pricing
 *
 * Public endpoint to retrieve all pricing information (VPS).
 * No authentication required - this is for public pricing pages.
 */
router.get("/", async (_req: Request, res: Response) => {
  try {
    const vpsPricing = await getPublicVpsPricing();
    res.json({
      vps: vpsPricing.plans,
    });
  } catch (error) {
    console.error("Public pricing fetch error:", error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to fetch pricing information",
    });
  }
});

export default router;