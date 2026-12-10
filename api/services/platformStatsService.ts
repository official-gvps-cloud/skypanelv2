/**
 * Platform Statistics Service for SkyPanelV2
 * Provides aggregated statistics for VPS infrastructure and platform-wide metrics
 */

import { query } from "../lib/database.js";
import { PUBLIC_VPS_INSTANCE_QUALIFIED_SQL, PUBLIC_VPS_INSTANCE_SQL } from "../lib/platformInstance.js";
import { linodeService } from "./linodeService.js";
import { PlatformToggleService } from "./platformToggle.js";

interface VPSStatusBreakdown {
  running: number;
  stopped: number;
  provisioning: number;
  rebooting: number;
  error: number;
  unknown: number;
  [key: string]: number;
}

interface PlatformServerStatusBreakdown {
  ready: number;
  provisioning: number;
  installing: number;
  degraded: number;
  stopped: number;
  suspended: number;
  migrating: number;
}

interface PlatformServerStats {
  total: number;
  byStatus: PlatformServerStatusBreakdown;
}

interface VPSResources {
  totalVCPUs: number;
  totalMemoryGB: number;
  totalDiskGB: number;
}

interface VPSStats {
  total: number;
  byStatus: VPSStatusBreakdown;
  resources: VPSResources;
}

interface PlatformStats {
  users: {
    total: number;
    admins: number;
    regular: number;
  };
  organizations: {
    total: number;
  };
  vps: {
    total: number;
    active: number;
  };
  support: {
    totalTickets: number;
    openTickets: number;
  };
  plans: {
    vpsPlans: number;
  };
  regions: {
    total: number;
  };
  hosting: {
    active: number;
  };
  cacheExpiry: string;
}

interface FleetStats {
  vps: VPSStats;
  platform: PlatformServerStats | null;
}

interface CachedStats<T> {
  data: T;
  timestamp: number;
}

export class PlatformStatsService {
  private static vpsStatsCache: CachedStats<FleetStats> | null = null;
  private static platformStatsCache: CachedStats<PlatformStats> | null = null;
  private static readonly CACHE_TTL_MS = 60 * 1000; // 1 minute

  /**
   * Check if cached data is still valid
   */
  private static isCacheValid<T>(cache: CachedStats<T> | null): boolean {
    if (!cache) return false;
    const now = Date.now();
    return now - cache.timestamp < this.CACHE_TTL_MS;
  }

  /**
   * Get VPS + App Platform infrastructure statistics with status breakdowns
   */
  static async getVPSStats(): Promise<{
    vps: VPSStats;
    platform: PlatformServerStats | null;
    lastUpdated: string;
  }> {
    if (this.isCacheValid(this.vpsStatsCache)) {
      return {
        vps: this.vpsStatsCache!.data.vps,
        platform: this.vpsStatsCache!.data.platform,
        lastUpdated: new Date(this.vpsStatsCache!.timestamp).toISOString(),
      };
    }

    try {
      const statusResult = await query(`
        SELECT 
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE 
            CASE 
              WHEN status IN ('running') THEN 'running'
              WHEN status IN ('stopped', 'offline', 'shutting_down', 'suspended') THEN 'stopped'
              WHEN status IN ('provisioning', 'booting', 'migrating', 'rebuilding', 'cloning', 'restoring') THEN 'provisioning'
              WHEN status IN ('rebooting') THEN 'rebooting'
              WHEN status IN ('error', 'deleting') THEN 'error'
              ELSE 'unknown'
            END = 'running'
          ) as running,
          COUNT(*) FILTER (WHERE 
            CASE 
              WHEN status IN ('running') THEN 'running'
              WHEN status IN ('stopped', 'offline', 'shutting_down', 'suspended') THEN 'stopped'
              WHEN status IN ('provisioning', 'booting', 'migrating', 'rebuilding', 'cloning', 'restoring') THEN 'provisioning'
              WHEN status IN ('rebooting') THEN 'rebooting'
              WHEN status IN ('error', 'deleting') THEN 'error'
              ELSE 'unknown'
            END = 'stopped'
          ) as stopped,
          COUNT(*) FILTER (WHERE 
            CASE 
              WHEN status IN ('running') THEN 'running'
              WHEN status IN ('stopped', 'offline', 'shutting_down', 'suspended') THEN 'stopped'
              WHEN status IN ('provisioning', 'booting', 'migrating', 'rebuilding', 'cloning', 'restoring') THEN 'provisioning'
              WHEN status IN ('rebooting') THEN 'rebooting'
              WHEN status IN ('error', 'deleting') THEN 'error'
              ELSE 'unknown'
            END = 'provisioning'
          ) as provisioning,
          COUNT(*) FILTER (WHERE 
            CASE 
              WHEN status IN ('running') THEN 'running'
              WHEN status IN ('stopped', 'offline', 'shutting_down', 'suspended') THEN 'stopped'
              WHEN status IN ('provisioning', 'booting', 'migrating', 'rebuilding', 'cloning', 'restoring') THEN 'provisioning'
              WHEN status IN ('rebooting') THEN 'rebooting'
              WHEN status IN ('error', 'deleting') THEN 'error'
              ELSE 'unknown'
            END = 'rebooting'
          ) as rebooting,
          COUNT(*) FILTER (WHERE 
            CASE 
              WHEN status IN ('running') THEN 'running'
              WHEN status IN ('stopped', 'offline', 'shutting_down', 'suspended') THEN 'stopped'
              WHEN status IN ('provisioning', 'booting', 'migrating', 'rebuilding', 'cloning', 'restoring') THEN 'provisioning'
              WHEN status IN ('rebooting') THEN 'rebooting'
              WHEN status IN ('error', 'deleting') THEN 'error'
              ELSE 'unknown'
            END = 'error'
          ) as error,
          COUNT(*) FILTER (WHERE 
            CASE 
              WHEN status IN ('running') THEN 'running'
              WHEN status IN ('stopped', 'offline', 'shutting_down', 'suspended') THEN 'stopped'
              WHEN status IN ('provisioning', 'booting', 'migrating', 'rebuilding', 'cloning', 'restoring') THEN 'provisioning'
              WHEN status IN ('rebooting') THEN 'rebooting'
              WHEN status IN ('error', 'deleting') THEN 'error'
              ELSE 'unknown'
            END = 'unknown'
          ) as unknown
        FROM vps_instances
        WHERE ${PUBLIC_VPS_INSTANCE_SQL}
      `);

      const statusRow = statusResult.rows[0] || {
        total: 0,
        running: 0,
        stopped: 0,
        provisioning: 0,
        rebooting: 0,
        error: 0,
        unknown: 0,
      };

      const resourceResult = await query(`
        SELECT 
          COALESCE(SUM(COALESCE((vps_plans.specifications->>'vcpus')::INTEGER, 0)), 0) as total_vcpus,
          COALESCE(SUM(COALESCE((vps_plans.specifications->>'memory')::INTEGER, 0)), 0) as total_memory_mb,
          COALESCE(SUM(COALESCE((vps_plans.specifications->>'disk')::INTEGER, 0)), 0) as total_disk_mb
        FROM vps_instances
        LEFT JOIN vps_plans ON (vps_plans.id::text = vps_instances.plan_id OR vps_plans.provider_plan_id = vps_instances.plan_id)
        WHERE ${PUBLIC_VPS_INSTANCE_QUALIFIED_SQL}
      `);

      const resourceRow = resourceResult.rows[0] || {
        total_vcpus: 0,
        total_memory_mb: 0,
        total_disk_mb: 0,
      };

      const vpsStats: VPSStats = {
        total: parseInt(statusRow.total) || 0,
        byStatus: {
          running: parseInt(statusRow.running) || 0,
          stopped: parseInt(statusRow.stopped) || 0,
          provisioning: parseInt(statusRow.provisioning) || 0,
          rebooting: parseInt(statusRow.rebooting) || 0,
          error: parseInt(statusRow.error) || 0,
          unknown: parseInt(statusRow.unknown) || 0,
        },
        resources: {
          totalVCPUs: parseInt(resourceRow.total_vcpus) || 0,
          totalMemoryGB: Math.round(
            (parseInt(resourceRow.total_memory_mb) || 0) / 1024
          ),
          totalDiskGB: Math.round(
            (parseInt(resourceRow.total_disk_mb) || 0) / 1024
          ),
        },
      };

      const platformEnabled = await PlatformToggleService.isEffectivelyEnabled();
      const platform = platformEnabled ? await this.getPlatformServerStats() : null;

      const now = Date.now();
      this.vpsStatsCache = {
        data: { vps: vpsStats, platform },
        timestamp: now,
      };

      return {
        vps: vpsStats,
        platform,
        lastUpdated: new Date(now).toISOString(),
      };
    } catch (error) {
      console.error("Error fetching VPS stats:", error);
      throw error;
    }
  }

  private static async getPlatformServerStats(): Promise<PlatformServerStats> {
    const result = await query(`
      SELECT
        COUNT(*) FILTER (WHERE status <> 'destroyed') AS total,
        COUNT(*) FILTER (WHERE status = 'ready') AS ready,
        COUNT(*) FILTER (WHERE status = 'provisioning') AS provisioning,
        COUNT(*) FILTER (WHERE status = 'installing') AS installing,
        COUNT(*) FILTER (WHERE status = 'degraded') AS degraded,
        COUNT(*) FILTER (WHERE status = 'stopped') AS stopped,
        COUNT(*) FILTER (WHERE status = 'suspended') AS suspended,
        COUNT(*) FILTER (WHERE status = 'migrating') AS migrating
      FROM platform_servers
    `);

    const row = result.rows[0] || {};
    return {
      total: parseInt(row.total) || 0,
      byStatus: {
        ready: parseInt(row.ready) || 0,
        provisioning: parseInt(row.provisioning) || 0,
        installing: parseInt(row.installing) || 0,
        degraded: parseInt(row.degraded) || 0,
        stopped: parseInt(row.stopped) || 0,
        suspended: parseInt(row.suspended) || 0,
        migrating: parseInt(row.migrating) || 0,
      },
    };
  }

  /**
   * Get platform-wide statistics for the about page
   */
  static async getPlatformStats(): Promise<PlatformStats> {
    // Check cache first
    if (this.isCacheValid(this.platformStatsCache)) {
      return this.platformStatsCache!.data;
    }

    try {
      // Get user statistics
      const userResult = await query(`
        SELECT 
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE role = 'admin') as admins,
          COUNT(*) FILTER (WHERE role = 'user') as regular
        FROM users
      `);

      const userRow = userResult.rows[0] || { total: 0, admins: 0, regular: 0 };

      // Get organization count
      const orgResult = await query(`
        SELECT COUNT(*) as total
        FROM organizations
      `);

      const orgRow = orgResult.rows[0] || { total: 0 };

      // Get VPS statistics (all-time total and currently active)
      const vpsResult = await query(`
        SELECT 
          COUNT(*) as total,
          COUNT(*) as active
        FROM vps_instances
      `);

      const vpsRow = vpsResult.rows[0] || { total: 0, active: 0 };

      // Get support ticket statistics
      const ticketResult = await query(`
        SELECT 
          COUNT(*) as total,
          COUNT(*) FILTER (WHERE status IN ('open', 'in_progress')) as open
        FROM support_tickets
      `);

      const ticketRow = ticketResult.rows[0] || { total: 0, open: 0 };

      // Get available VPS plans count
      const plansResult = await query(`
        SELECT COUNT(*) as vps_plans
        FROM vps_plans
        WHERE active = true
      `);

      const plansRow = plansResult.rows[0] || { vps_plans: 0 };

      // Get active hosting subscriptions count
      let hostingActiveCount = 0;
      try {
        const hostingResult = await query(`
          SELECT COUNT(*) FILTER (WHERE status = 'active') AS active
          FROM hosting_subscriptions
        `);
        hostingActiveCount = parseInt(hostingResult.rows[0]?.active) || 0;
      } catch {
        // hosting_subscriptions table may not exist in older environments
      }

      // Get regions count from admin-allowed regions across all providers
      let regionCount = 0;
      try {
        // First, get all allowed regions from provider_region_overrides
        const allowedRegionSet = new Set<string>();
        
        const providersResult = await query(
          `SELECT id, allowed_regions FROM service_providers WHERE active = true AND type = 'linode'`
        );
        
        for (const provider of providersResult.rows) {
          try {
            const overridesResult = await query(
              "SELECT region FROM provider_region_overrides WHERE provider_id = $1",
              [provider.id]
            );
            
            if (overridesResult.rows.length > 0) {
              overridesResult.rows.forEach((row) => {
                if (typeof row.region === "string") {
                  allowedRegionSet.add(row.region.toLowerCase().trim());
                }
              });
            } else if (provider.allowed_regions) {
              // Fall back to allowed_regions JSONB column
              const parsed = Array.isArray(provider.allowed_regions) 
                ? provider.allowed_regions 
                : [];
              parsed.forEach((r: string) => {
                if (typeof r === "string") {
                  allowedRegionSet.add(r.toLowerCase().trim());
                }
              });
            }
          } catch {
            // If table doesn't exist, skip
          }
        }
        
        if (allowedRegionSet.size > 0) {
          regionCount = allowedRegionSet.size;
        } else {
          // Fallback to all Linode regions if no specific regions configured
          const regions = await linodeService.getLinodeRegions();
          regionCount = regions.length;
        }
      } catch (error) {
        console.warn(
          "Failed to fetch allowed regions for platform stats:",
          error
        );
        // Fallback to 0 if query fails
      }
      const platformStats: PlatformStats = {
        users: {
          total: parseInt(userRow.total) || 0,
          admins: parseInt(userRow.admins) || 0,
          regular: parseInt(userRow.regular) || 0,
        },
        organizations: {
          total: parseInt(orgRow.total) || 0,
        },
        vps: {
          total: parseInt(vpsRow.total) || 0,
          active: parseInt(vpsRow.active) || 0,
        },
        support: {
          totalTickets: parseInt(ticketRow.total) || 0,
          openTickets: parseInt(ticketRow.open) || 0,
        },
        plans: {
          vpsPlans: parseInt(plansRow.vps_plans) || 0,
        },
        regions: {
          total: regionCount,
        },
        hosting: {
          active: hostingActiveCount,
        },
        cacheExpiry: new Date(Date.now() + this.CACHE_TTL_MS).toISOString(),
      };

      // Cache the result
      this.platformStatsCache = {
        data: platformStats,
        timestamp: Date.now(),
      };

      return platformStats;
    } catch (error) {
      console.error("Error fetching platform stats:", error);
      throw error;
    }
  }

  /**
   * Clear all caches (useful for testing or when significant events occur)
   */
  static clearCache(): void {
    this.vpsStatsCache = null;
    this.platformStatsCache = null;
  }
}
