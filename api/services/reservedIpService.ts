/**
 * Reserved IP orchestration — reserve / list / release / claim-at-VPS-create.
 * Org-scoped; region gated by /admin#regions allowlist.
 * Reserved IPs are selected as the primary public IPv4 during new VPS or App
 * Platform server create (not attached post-create onto existing instances).
 * A row binds to at most one of `vps_instance_id` / `platform_server_id`.
 */

import { query, transaction } from "../lib/database.js";
import { scrubProviderErrorMessage } from "../lib/errorHandling.js";
import {
  isRegionAllowed,
  resolveProviderAllowedRegions,
} from "../lib/providerRegions.js";
import { getProviderTokenByType } from "../lib/providerTokens.js";
import { linodeService } from "./linodeService.js";
import { logActivity } from "./activityLogger.js";
import { ReservedIpBillingService } from "./reservedIpBillingService.js";
import {
  customerHourlyRate,
  customerMonthlyRate,
  customerRates,
  getReservedIpPricing,
} from "./reservedIpPricingService.js";

export class ReservedIpError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface ReservedIpRow {
  id: string;
  organization_id: string;
  address: string;
  region: string;
  provider: string;
  vps_instance_id: string | null;
  vps_label?: string | null;
  platform_server_id: string | null;
  platform_server_label?: string | null;
  status: string;
  hourly_price: number;
  monthly_price: number;
  last_billed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

async function resolveLinodeProvider(): Promise<{
  providerId: string;
  token: string;
}> {
  const result = await getProviderTokenByType("linode");
  if (!result?.token) {
    throw new ReservedIpError(
      "No active compute provider configured",
      "NO_PROVIDER",
      503,
    );
  }
  return result;
}

export async function assertRegionAllowedForReserve(
  region: string,
): Promise<void> {
  const { providerId } = await resolveLinodeProvider();
  const allowed = await resolveProviderAllowedRegions(providerId, query);
  if (!isRegionAllowed(region, allowed)) {
    throw new ReservedIpError(
      "Region is not available for reserved IPs",
      "REGION_NOT_ALLOWED",
      400,
    );
  }
}

export async function listEnabledRegionsForReservedIps(): Promise<
  Array<{ id: string; label: string; country?: string | null }>
> {
  const { providerId, token } = await resolveLinodeProvider();
  const allowed = await resolveProviderAllowedRegions(providerId, query);
  const allRegions = await linodeService.getLinodeRegions(token);
  let regions = allRegions.filter(
    (r) => r && typeof r.id === "string" && r.id.length > 0,
  );
  if (allowed.length > 0) {
    const set = new Set(allowed);
    regions = regions.filter((r) => set.has(String(r.id).toLowerCase()));
  }

  const labelsResult = await query(
    `SELECT region_id, display_label, display_country
     FROM region_display_labels WHERE provider = 'linode'`,
  );
  const labelMap = new Map<
    string,
    { displayLabel: string; displayCountry: string | null }
  >();
  for (const row of labelsResult.rows) {
    labelMap.set(String(row.region_id).toLowerCase(), {
      displayLabel: row.display_label,
      displayCountry: row.display_country ?? null,
    });
  }

  return regions.map((r) => {
    const id = String(r.id).toLowerCase();
    const override = labelMap.get(id);
    return {
      id,
      label: override?.displayLabel || r.label || id,
      country: override?.displayCountry ?? r.country ?? null,
    };
  });
}

function mapRow(
  row: Record<string, unknown>,
  rates: { monthly: number; hourly: number },
): ReservedIpRow {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    address: String(row.address),
    region: String(row.region),
    provider: String(row.provider || "linode"),
    vps_instance_id: (row.vps_instance_id as string | null) ?? null,
    vps_label: (row.vps_label as string | null) ?? null,
    platform_server_id: (row.platform_server_id as string | null) ?? null,
    platform_server_label: (row.platform_server_label as string | null) ?? null,
    status: String(row.status),
    hourly_price: rates.hourly,
    monthly_price: rates.monthly,
    last_billed_at: row.last_billed_at
      ? new Date(row.last_billed_at as Date)
      : null,
    created_at: new Date(row.created_at as Date),
    updated_at: new Date(row.updated_at as Date),
  };
}

export async function listReservedIpsForOrg(
  organizationId: string,
): Promise<{
  ips: ReservedIpRow[];
  pricing: ReturnType<typeof customerRates>;
  is_active: boolean;
}> {
  const cfg = await getReservedIpPricing();
  const rates = customerRates(cfg);
  const result = await query(
    `SELECT
       ri.id,
       ri.organization_id,
       ri.address,
       ri.region,
       ri.provider,
       ri.status,
       ri.hourly_price,
       ri.last_billed_at,
       ri.created_at,
       ri.updated_at,
       COALESCE(ri.vps_instance_id, vi_by_ip.id) AS vps_instance_id,
       COALESCE(vi.label, vi_by_ip.label) AS vps_label,
       ri.platform_server_id,
       ps.label AS platform_server_label,
       (ri.vps_instance_id IS NULL AND vi_by_ip.id IS NOT NULL) AS needs_link_backfill
     FROM reserved_ips ri
     LEFT JOIN vps_instances vi
       ON vi.id = ri.vps_instance_id
      AND vi.organization_id = ri.organization_id
     LEFT JOIN platform_servers ps
       ON ps.id = ri.platform_server_id
      AND ps.organization_id = ri.organization_id
      AND ps.status <> 'destroyed'
     LEFT JOIN LATERAL (
       SELECT v.id, v.label
       FROM vps_instances v
       WHERE v.organization_id = ri.organization_id
         AND v.ip_address = ri.address::inet
         AND ri.vps_instance_id IS NULL
         AND ri.platform_server_id IS NULL
         -- App Platform servers keep a shadow vps_instances row with the same
         -- IP; it must never be backfilled as a customer VPS link.
         AND COALESCE(v.configuration->>'billingMode', '') <> 'platform_included'
       ORDER BY v.created_at DESC
       LIMIT 1
     ) vi_by_ip ON TRUE
     WHERE ri.organization_id = $1
       AND ri.status <> 'released'
     ORDER BY ri.created_at DESC`,
    [organizationId],
  );

  for (const row of result.rows) {
    if (!row.needs_link_backfill || !row.vps_instance_id) continue;
    void query(
      `UPDATE reserved_ips
       SET vps_instance_id = $1, updated_at = NOW()
       WHERE id = $2
         AND organization_id = $3
         AND vps_instance_id IS NULL
         AND platform_server_id IS NULL
         AND status = 'active'`,
      [row.vps_instance_id, row.id, organizationId],
    ).catch((err) => {
      console.warn("Failed to backfill reserved IP VPS link", err);
    });
  }

  return {
    ips: result.rows.map((row) => mapRow(row, rates)),
    pricing: rates,
    is_active: cfg.is_active,
  };
}

export async function reserveIpForOrg(params: {
  organizationId: string;
  userId: string;
  region: string;
}): Promise<ReservedIpRow> {
  const region = params.region.trim().toLowerCase();
  if (!region) {
    throw new ReservedIpError("Region is required", "REGION_REQUIRED");
  }

  const cfg = await getReservedIpPricing();
  if (!cfg.is_active) {
    throw new ReservedIpError(
      "Reserved IP purchases are currently disabled",
      "PRICING_INACTIVE",
      403,
    );
  }

  await assertRegionAllowedForReserve(region);
  const { token: providerToken } = await resolveLinodeProvider();
  const hourlyRate = customerHourlyRate(cfg);
  const rates = customerRates(cfg);

  // Pre-check wallet balance with FOR UPDATE (same pattern as volumes).
  await transaction(async (client) => {
    const walletResult = await client.query(
      "SELECT id, balance FROM wallets WHERE organization_id = $1 FOR UPDATE",
      [params.organizationId],
    );
    if (walletResult.rows.length === 0) {
      throw new ReservedIpError("Wallet not found", "NO_WALLET", 400);
    }
    const balance = parseFloat(walletResult.rows[0].balance);
    if (balance < hourlyRate) {
      throw new ReservedIpError(
        "Insufficient wallet balance for the first hour",
        "INSUFFICIENT_BALANCE",
        400,
      );
    }
  });

  let reserved: Awaited<ReturnType<typeof linodeService.reserveIP>>;
  try {
    reserved = await linodeService.reserveIP({ region }, providerToken);
  } catch (err) {
    const raw =
      err instanceof Error && err.message
        ? err.message
        : "Failed to reserve IP with provider";
    throw new ReservedIpError(
      scrubProviderErrorMessage(raw) || "Failed to reserve IP with provider",
      "RESERVE_FAILED",
      502,
    );
  }
  const address = reserved.address;
  if (!address) {
    throw new ReservedIpError(
      "Provider did not return an IP address",
      "PROVIDER_ERROR",
      502,
    );
  }

  let rowId: string;
  try {
    const insert = await query(
      `INSERT INTO reserved_ips (
         organization_id, address, region, provider, status, hourly_price
       ) VALUES ($1, $2, $3, 'linode', 'active', $4)
       RETURNING *`,
      [params.organizationId, address, region, hourlyRate],
    );
    rowId = insert.rows[0].id;
  } catch (err) {
    try {
      await linodeService.unreserveIP(address, providerToken);
    } catch (rollbackErr) {
      console.error("Failed to roll back reserved IP after DB insert error", {
        address,
        rollbackErr,
      });
    }
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: unknown }).code || "")
        : "";
    if (code === "23505") {
      throw new ReservedIpError(
        "This IP address is already held",
        "ADDRESS_IN_USE",
        409,
      );
    }
    throw err;
  }

  const billed = await ReservedIpBillingService.chargeCreation(
    params.organizationId,
    rowId,
    address,
    hourlyRate,
  );
  if (!billed) {
    try {
      await linodeService.unreserveIP(address, providerToken);
    } catch {
      /* ignore */
    }
    await query(
      `UPDATE reserved_ips SET status = 'released', updated_at = NOW() WHERE id = $1`,
      [rowId],
    );
    throw new ReservedIpError(
      "Initial billing failed",
      "INITIAL_BILLING_FAILED",
      402,
    );
  }

  await logActivity({
    userId: params.userId,
    organizationId: params.organizationId,
    eventType: "ip.reserved",
    entityType: "reserved_ip",
    entityId: rowId,
    message: `Reserved IP ${address} in ${region}`,
    status: "success",
    metadata: { address, region, hourlyRate },
  });

  const refreshed = await query(
    `SELECT ri.*, vi.label AS vps_label
     FROM reserved_ips ri
     LEFT JOIN vps_instances vi ON vi.id = ri.vps_instance_id
     WHERE ri.id = $1`,
    [rowId],
  );
  return mapRow(refreshed.rows[0], rates);
}

/**
 * Validate an unassigned reserved IP for use as the primary public IPv4
 * on a new VPS in the given region. Locks the row for the transaction.
 */
/**
 * Self-heal a reserved IP row that no longer exists at the provider.
 * Marks it released, settles any outstanding fractional billing, and logs the
 * event. Safe to call repeatedly; never throws (best-effort).
 */
export async function markReservedIpOrphaned(
  reservedIpId: string,
  address: string,
): Promise<void> {
  try {
    await query(
      `UPDATE reserved_ips
       SET status = 'releasing', updated_at = NOW()
       WHERE id = $1 AND status IN ('active', 'suspended', 'claiming')`,
      [reservedIpId],
    );
    await ReservedIpBillingService.finalizeReservedIp(reservedIpId);
    await query(
      `UPDATE reserved_ips
       SET status = 'released',
           vps_instance_id = NULL,
           platform_server_id = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [reservedIpId],
    );
    await logActivity({
      userId: "",
      organizationId: null,
      eventType: "ip.released",
      entityType: "reserved_ip",
      entityId: reservedIpId,
      message: `Reserved IP ${address} released (no longer present at provider)`,
      status: "success",
      metadata: { address, reason: "reconciled_orphan" },
    }).catch(() => {
      /* non-fatal */
    });
  } catch (err) {
    console.error("Failed to mark orphaned reserved IP as released", {
      reservedIpId,
      address,
      err,
    });
  }
}

/** Resolve the active provider token, falling back to the singleton env token. */
async function resolveLinodeTokenBestEffort(): Promise<string | undefined> {
  try {
    return (await resolveLinodeProvider()).token;
  } catch {
    return undefined;
  }
}

/**
 * Verify a claimed reserved IP still exists at the provider before using it at
 * VPS create. If the provider reports it gone (404), self-heal the DB row and
 * throw RESERVED_IP_GONE so the caller gets a clear, actionable error instead
 * of an opaque provider create failure.
 */
async function verifyReservedIpAtProvider(claimed: {
  id: string;
  address: string;
}): Promise<void> {
  const token = await resolveLinodeTokenBestEffort();
  try {
    await linodeService.getReservedIP(claimed.address, token);
  } catch (err: any) {
    if (err?.status === 404) {
      await markReservedIpOrphaned(claimed.id, claimed.address);
      throw new ReservedIpError(
        "This reserved IP is no longer available and has been released. Please choose another or use automatic assignment.",
        "RESERVED_IP_GONE",
        409,
      );
    }
    throw new ReservedIpError(
      "Failed to verify reserved IP with provider",
      "RESERVED_IP_CHECK_FAILED",
      502,
    );
  }
}

export async function claimReservedIpForCreate(params: {
  organizationId: string;
  reservedIpId: string;
  region: string;
}): Promise<{ id: string; address: string; region: string }> {
  const region = params.region.trim().toLowerCase();
  const claimed = await transaction(async (client) => {
    const result = await client.query(
      `SELECT id, address, region, status, vps_instance_id, platform_server_id
       FROM reserved_ips
       WHERE id = $1 AND organization_id = $2
       FOR UPDATE`,
      [params.reservedIpId, params.organizationId],
    );
    const row = result.rows[0];
    if (!row || String(row.status) !== "active") {
      throw new ReservedIpError("Reserved IP not found", "NOT_FOUND", 404);
    }
    if (row.vps_instance_id || row.platform_server_id) {
      throw new ReservedIpError(
        "Reserved IP is already used by a server",
        "ALREADY_IN_USE",
        409,
      );
    }
    if (String(row.region).toLowerCase() !== region) {
      throw new ReservedIpError(
        "Reserved IP must be in the same region as the VPS",
        "REGION_MISMATCH",
        400,
      );
    }

    // Hold the IP across provider create so concurrent creates cannot both pass.
    const held = await client.query(
      `UPDATE reserved_ips
       SET status = 'claiming', updated_at = NOW()
       WHERE id = $1
         AND organization_id = $2
         AND status = 'active'
         AND vps_instance_id IS NULL
         AND platform_server_id IS NULL
       RETURNING id, address, region`,
      [params.reservedIpId, params.organizationId],
    );
    if (!held.rows[0]) {
      throw new ReservedIpError(
        "Reserved IP is already used by a server",
        "ALREADY_IN_USE",
        409,
      );
    }

    return {
      id: String(held.rows[0].id),
      address: String(held.rows[0].address),
      region: String(held.rows[0].region).toLowerCase(),
    };
  });

  // Pre-flight: confirm the reservation still exists at the provider. This runs
  // outside the row lock (HTTP latency) and self-heals orphans (Fix B).
  try {
    await verifyReservedIpAtProvider(claimed);
  } catch (err) {
    await releaseReservedIpClaim(claimed.id);
    throw err;
  }

  return claimed;
}

/** Release a create-time claim hold when VPS create fails before link. */
export async function releaseReservedIpClaim(
  reservedIpId: string,
): Promise<void> {
  await query(
    `UPDATE reserved_ips
     SET status = 'active', updated_at = NOW()
     WHERE id = $1
       AND status = 'claiming'
       AND vps_instance_id IS NULL
       AND platform_server_id IS NULL`,
    [reservedIpId],
  );
}

/** Link a reserved IP to a newly created VPS (create-time selection). */
export async function linkReservedIpToVps(params: {
  organizationId: string;
  reservedIpId: string;
  vpsInstanceId: string;
  userId: string;
  address: string;
  vpsLabel: string;
}): Promise<void> {
  const updated = await query(
    `UPDATE reserved_ips
     SET vps_instance_id = $1, status = 'active', updated_at = NOW()
     WHERE id = $2
       AND organization_id = $3
       AND status IN ('active', 'claiming')
       AND vps_instance_id IS NULL
       AND platform_server_id IS NULL`,
    [params.vpsInstanceId, params.reservedIpId, params.organizationId],
  );
  if ((updated.rowCount ?? 0) === 0) {
    console.error("Failed to link reserved IP to VPS after create", {
      reservedIpId: params.reservedIpId,
      vpsInstanceId: params.vpsInstanceId,
    });
    return;
  }

  try {
    await logActivity({
      userId: params.userId,
      organizationId: params.organizationId,
      eventType: "ip.bound",
      entityType: "reserved_ip",
      entityId: params.reservedIpId,
      message: `Reserved IP ${params.address} bound as primary IPv4 for new VPS ${params.vpsLabel}`,
      status: "success",
      metadata: {
        address: params.address,
        vpsInstanceId: params.vpsInstanceId,
        atCreate: true,
      },
    });
  } catch (err) {
    console.warn("Activity log for reserved IP link failed", err);
  }
}

/**
 * Link a reserved IP to a newly created App Platform server (create-time
 * selection). Same semantics as `linkReservedIpToVps`, but the binding lives on
 * `platform_server_id` so /reserved-ips can link to /app-platform/:id.
 */
export async function linkReservedIpToPlatformServer(params: {
  organizationId: string;
  reservedIpId: string;
  platformServerId: string;
  userId: string;
  address: string;
  serverLabel: string;
}): Promise<void> {
  const updated = await query(
    `UPDATE reserved_ips
     SET platform_server_id = $1, status = 'active', updated_at = NOW()
     WHERE id = $2
       AND organization_id = $3
       AND status IN ('active', 'claiming')
       AND vps_instance_id IS NULL
       AND platform_server_id IS NULL`,
    [params.platformServerId, params.reservedIpId, params.organizationId],
  );
  if ((updated.rowCount ?? 0) === 0) {
    console.error("Failed to link reserved IP to App Platform server after create", {
      reservedIpId: params.reservedIpId,
      platformServerId: params.platformServerId,
    });
    return;
  }

  try {
    await logActivity({
      userId: params.userId,
      organizationId: params.organizationId,
      eventType: "ip.bound",
      entityType: "reserved_ip",
      entityId: params.reservedIpId,
      message: `Reserved IP ${params.address} bound as primary IPv4 for new App Platform server ${params.serverLabel}`,
      status: "success",
      metadata: {
        address: params.address,
        platformServerId: params.platformServerId,
        atCreate: true,
      },
    });
  } catch (err) {
    console.warn("Activity log for reserved IP link failed", err);
  }
}

/**
 * Clear the create-time link when an App Platform server is destroyed.
 * The reservation (and its hourly billing) is retained — only the binding drops,
 * matching `clearAssignmentsForVps`.
 */
export async function clearAssignmentsForPlatformServer(
  platformServerId: string,
  userId?: string,
): Promise<void> {
  const cleared = await query(
    `UPDATE reserved_ips
     SET platform_server_id = NULL, updated_at = NOW()
     WHERE platform_server_id = $1 AND status IN ('active', 'suspended')
     RETURNING id, organization_id, address`,
    [platformServerId],
  );

  for (const row of cleared.rows) {
    try {
      await logActivity({
        userId: userId || "",
        organizationId: String(row.organization_id),
        eventType: "ip.unbound",
        entityType: "reserved_ip",
        entityId: String(row.id),
        message: `Reserved IP ${row.address} unbound after App Platform server destroy (reservation retained)`,
        status: "success",
        metadata: {
          address: row.address,
          platformServerId,
        },
      });
    } catch (err) {
      console.warn("Activity log for reserved IP unbind failed", err);
    }
  }
}

export async function releaseReservedIp(params: {
  organizationId: string;
  userId: string;
  reservedIpId: string;
}): Promise<void> {
  const ipResult = await query(
    `SELECT * FROM reserved_ips
     WHERE id = $1 AND organization_id = $2 AND status IN ('active', 'suspended')`,
    [params.reservedIpId, params.organizationId],
  );
  if (!ipResult.rows[0]) {
    throw new ReservedIpError("Reserved IP not found", "NOT_FOUND", 404);
  }
  const ip = ipResult.rows[0];
  const priorStatus =
    String(ip.status) === "suspended" ? "suspended" : "active";

  if (ip.vps_instance_id || ip.platform_server_id) {
    throw new ReservedIpError(
      "Release this IP after the server using it is deleted",
      "IN_USE",
      400,
    );
  }

  await query(
    `UPDATE reserved_ips SET status = 'releasing', updated_at = NOW() WHERE id = $1`,
    [params.reservedIpId],
  );

  await ReservedIpBillingService.finalizeReservedIp(params.reservedIpId);

  let providerToken: string | null = null;
  try {
    providerToken = (await resolveLinodeProvider()).token;
  } catch {
    /* fall back to singleton token below */
  }

  try {
    await linodeService.unreserveIP(
      String(ip.address),
      providerToken || undefined,
    );
  } catch (err) {
    console.error("Failed to release reserved IP with provider", {
      address: ip.address,
      err,
    });
    // Restore the pre-release status so suspended orgs are not wrongly billed.
    await query(
      `UPDATE reserved_ips SET status = $2, updated_at = NOW() WHERE id = $1`,
      [params.reservedIpId, priorStatus],
    );
    throw new ReservedIpError(
      "Failed to release reserved IP with provider",
      "RELEASE_FAILED",
      502,
    );
  }

  await query(
    `UPDATE reserved_ips
     SET status = 'released',
         vps_instance_id = NULL,
         platform_server_id = NULL,
         updated_at = NOW()
     WHERE id = $1`,
    [params.reservedIpId],
  );

  await logActivity({
    userId: params.userId,
    organizationId: params.organizationId,
    eventType: "ip.released",
    entityType: "reserved_ip",
    entityId: params.reservedIpId,
    message: `Released reserved IP ${ip.address}`,
    status: "success",
    metadata: { address: ip.address, region: ip.region },
  });
}

/** Clear create-time link when a VPS is deleted; keep reserved + billing. */
export async function clearAssignmentsForVps(
  vpsInstanceId: string,
  userId?: string,
): Promise<void> {
  const cleared = await query(
    `UPDATE reserved_ips
     SET vps_instance_id = NULL, updated_at = NOW()
     WHERE vps_instance_id = $1 AND status IN ('active', 'suspended')
     RETURNING id, organization_id, address`,
    [vpsInstanceId],
  );

  for (const row of cleared.rows) {
    try {
      await logActivity({
        userId: userId || "",
        organizationId: String(row.organization_id),
        eventType: "ip.unbound",
        entityType: "reserved_ip",
        entityId: String(row.id),
        message: `Reserved IP ${row.address} unbound after VPS delete (reservation retained)`,
        status: "success",
        metadata: {
          address: row.address,
          vpsInstanceId,
        },
      });
    } catch (err) {
      console.warn("Activity log for reserved IP unbind failed", err);
    }
  }
}

export interface ReservedIpReconcileResult {
  checked: number;
  orphaned: number;
  providerHeld: number;
  skipped: boolean;
  reason?: string;
}

/**
 * Reconcile local `reserved_ips` rows against the addresses Linode actually
 * holds. Any active/suspended row that is NOT linked to a VPS or an App Platform
 * server and is absent from the provider is an orphan (e.g. deleted
 * out-of-band) and is released.
 *
 * Only acts on a *successful* provider list — a transient API failure skips the
 * run rather than risk mass-releasing rows. Server-linked rows are never touched
 * (the reservation is in use).
 */
export async function reconcileReservedIpsWithProvider(
  apiToken?: string,
): Promise<ReservedIpReconcileResult> {
  const token = apiToken || (await resolveLinodeTokenBestEffort());

  let providerIps: import("../types/linode-reserved-ips.js").LinodeReservedIP[];
  try {
    providerIps = await linodeService.listReservedIPs(token);
  } catch (err) {
    const status = (err as any)?.status;
    console.warn(
      "Reserved IP reconcile skipped: provider list failed",
      { status },
    );
    return {
      checked: 0,
      orphaned: 0,
      providerHeld: 0,
      skipped: true,
      reason: `provider list failed (status ${status ?? "unknown"})`,
    };
  }

  const providerSet = new Set(
    providerIps
      .map((ip) => ip?.address)
      .filter((a): a is string => typeof a === "string" && a.length > 0),
  );

  const rows = await query(
    `SELECT id, address
     FROM reserved_ips
     WHERE status IN ('active', 'suspended')
       AND vps_instance_id IS NULL
       AND platform_server_id IS NULL`,
  );

  let orphaned = 0;
  for (const row of rows.rows) {
    const address = String(row.address);
    if (providerSet.has(address)) continue;
    await markReservedIpOrphaned(String(row.id), address);
    orphaned += 1;
  }

  if (orphaned > 0) {
    console.info(
      `Reserved IP reconcile: released ${orphaned} orphaned reservation(s) not present at provider`,
    );
  }

  return {
    checked: rows.rows.length,
    orphaned,
    providerHeld: providerSet.size,
    skipped: false,
  };
}

export { customerMonthlyRate, customerHourlyRate };
