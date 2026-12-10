/**
 * Shared volume lifecycle helpers used by both the admin and customer volume routes.
 *
 * Centralises:
 *   - row fetch / org-scoping
 *   - creation flow (provider create + DB insert; billing starts from created_at)
 *   - resize flow (grow-only)
 *   - detach flow (provider detach + poll for linode_id=null + clear vps_id in DB)
 *   - attach flow (region-match pre-validate + provider attach + set vps_id in DB)
 *   - deletion flow (detach-if-attached + provider delete + final partial bill +
 *     mark deleted). Billing stops immediately because rows with status='deleted'
 *     are excluded from VolumeBillingService.getActiveVolumes().
 *
 * Billing strategy: volumes are charged from creation until deletion exactly like
 * Linode bills us, regardless of VM power/attach state. The final partial period
 * is captured at delete-time so the customer is billed down to the last full hour.
 * Detached volumes (vps_id IS NULL) continue to bill — Linode bills by provisioned
 * size, not by attachment, and `vps_id IS NULL` is the source of truth for
 * portability, not the row's `status` (which stays `'active'`).
 *
 * Detach race: POST /volumes/{id}/detach on Linode returns `200 {}` (empty body),
 * so we cannot tell from the call's return value when Linode has actually
 * transitioned `linode_id` to null. `detachVolume()` polls `getVolume()` to
 * confirm the transition before clearing our DB row; this same polling is reused
 * by `deleteVolumeFinalize` so deletes on attached volumes work without a
 * follow-up click.
 */

import { linodeService } from "../services/linodeService.js";
import { VolumeBillingService } from "../services/volumeBillingService.js";
import { getVolumePricing } from "../services/volumePricingService.js";
import { query } from "../lib/database.js";

/** Tiny promise-based delay, file-local — no infra. */
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Max attempts × interval for waiting on Linode to finish a detach.
 *
 * 15 × 1.5s = 22.5s total. The default (10 × 1s = 10s) was too tight on
 * sustained Linode load — the detach would eventually complete but the
 * caller already saw a 504. Bumping the budget to 22.5s absorbs the common
 * case while still surfacing a clear retry message if the provider is
 * genuinely stuck. The 1.5s interval also reduces API call volume vs. the
 * 1s default.
 */
const DETACH_POLL_MAX_ATTEMPTS = 15;
const DETACH_POLL_INTERVAL_MS = 1500;

/**
 * Canonical provider type used by all volume provider calls. Centralised
 * here so the customer + admin volume error paths can stay in lockstep with
 * the provider-neutral refactor (migration 079) instead of hard-coding the
 * string `"linode"` at every error handler.
 */
export const VOLUME_PROVIDER_TYPE = "linode";

/**
 * Strictly parse a `provider_instance_id` value (which may come back from pg
 * as a string, number, or null) into a positive integer. Rejects NaN,
 * non-integers, and partially-numeric strings like `"12abc"` (which a naive
 * `Number() + Number.isFinite()` would happily accept as 12). Returns null
 * when the value is missing or unparseable so the caller can map that to a
 * 400 instead of silently passing garbage downstream.
 */
export function toProviderInstanceId(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

export interface VolumeRow {
  id: string;
  organization_id: string;
  vps_id: string | null;
  provider_volume_id: string;
  label: string;
  region: string;
  size_gb: number;
  storage_type: string | null;
  status: string;
  filesystem_path: string | null;
  encryption: string | null;
  encryption_enabled: boolean;
  hourly_price: number;
  last_billed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Fetch a volume row, optionally scoped to a specific organization.
 * Returns null if not found (caller sends 404).
 */
export async function fetchVolume(
  volumeId: string,
  organizationId?: string,
): Promise<VolumeRow | null> {
  const sql = organizationId
    ? `SELECT * FROM volumes WHERE id = $1 AND organization_id = $2`
    : `SELECT * FROM volumes WHERE id = $1`;
  const params = organizationId ? [volumeId, organizationId] : [volumeId];
  const result = await query(sql, params);
  return (result.rows[0] as VolumeRow | undefined) ?? null;
}

export interface CreateVolumeInput {
  organizationId: string;
  vpsId: string;
  label: string;
  sizeGb: number;
  encryptionEnabled: boolean;
  tags?: string[];
}

/**
 * Create a volume in Linode, attach it to the target linode instance, and insert
 * a `volumes` row with `last_billed_at NULL` (so the first billing run charges
 * from created_at). Throws structured provider errors via handleProviderError.
 *
 * Expects the caller to have validated the target VPS belongs to the org and to
 * have already checked count/size limits against volume_pricing config.
 */
export async function createAttachedVolume(
  input: CreateVolumeInput,
  vpsProviderInstanceId: number,
  vpsRegion: string,
): Promise<VolumeRow> {
  const { organizationId, vpsId, label, sizeGb, encryptionEnabled, tags } =
    input;

  // Provider create (with linode_id → auto-attach in a single call).
  // Errors propagate as-is; the caller's try/catch uses handleProviderError().
  const created = await linodeService.createVolume({
    label,
    size: sizeGb,
    region: vpsRegion,
    linode_id: vpsProviderInstanceId,
    encryption: encryptionEnabled ? "enabled" : "disabled",
    tags,
  });

  const providerVolumeId = String(created.id);

  // Insert DB row. hourly_price is denormalised for audit; the billing service
  // always recomputes the authoritative rate from volume_pricing at bill time.
  const cfg = await getVolumePricing();
  const denom = (cfg.base_price_per_gb_month + cfg.markup_price_per_gb_month) / 730;
  const hourlyPrice = Number((denom * sizeGb).toFixed(8));

  const result = await query(
    `INSERT INTO volumes (
       organization_id, vps_id, provider_volume_id, label, region,
       size_gb, status, filesystem_path, encryption_enabled, hourly_price,
       last_billed_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, NULL)
     RETURNING *`,
    [
      organizationId,
      vpsId,
      providerVolumeId,
      label,
      vpsRegion,
      sizeGb,
      created.filesystem_path ?? null,
      encryptionEnabled,
      hourlyPrice,
    ],
  );

  return result.rows[0] as VolumeRow;
}

/**
 * Grow-only resize. Updates both the provider and the DB row. Settles the
 * open partial period at the OLD size first so mid-period growth does not
 * silently under/over-charge the unbilled tip.
 */
export async function resizeVolumeGrow(
  volume: VolumeRow,
  newSizeGb: number,
): Promise<VolumeRow> {
  assertVolumeNotSuspended(volume);
  if (newSizeGb < volume.size_gb) {
    throw new ValidationFailure("Volumes can only be grown, not shrunk");
  }
  if (newSizeGb === volume.size_gb) {
    return volume;
  }

  // Round 4: settle at current size before the rate changes.
  try {
    const { VolumeBillingService } = await import("./volumeBillingService.js");
    await VolumeBillingService.settleBeforeRateChange(volume.id);
  } catch (settleErr) {
    console.warn(
      `Volume grow settle failed for ${volume.id} (continuing with resize):`,
      settleErr,
    );
  }

  const providerVolumeId = Number(volume.provider_volume_id);
  // Errors propagate; route handler wraps with handleProviderError().
  await linodeService.resizeVolume(providerVolumeId, newSizeGb);

  // Recompute denormalised hourly price.
  const cfg = await getVolumePricing();
  const denom =
    (cfg.base_price_per_gb_month + cfg.markup_price_per_gb_month) / 730;
  const hourlyPrice = Number((denom * newSizeGb).toFixed(8));

  const result = await query(
    `UPDATE volumes
     SET size_gb = $1, hourly_price = $2, status = 'active', updated_at = NOW()
     WHERE id = $3
     RETURNING *`,
    [newSizeGb, hourlyPrice, volume.id],
  );
  return result.rows[0] as VolumeRow;
}

/**
 * Reconcile DB rows against the canonical Linode volume list. Any DB row
 * whose `provider_volume_id` is not present in Linode is considered orphaned
 * (deleted upstream, e.g. manually in the Linode dashboard) and is marked
 * `status='deleted'` after a best-effort billing finalization. Subsequent
 * `SELECT ... WHERE status <> 'deleted'` queries naturally exclude them.
 *
 * This runs lazily on the list endpoints — we don't have a cron for it and
 * don't need one, because the list path is the only place phantoms become
 * visible. After the first reconciliation, the orphans are gone for good.
 *
 * `organizationId` is optional: when provided, only that org's rows are
 * checked; when omitted, all non-deleted rows are checked (admin path).
 *
 * Returns the count of rows reconciled.
 */
export async function reconcileOrphanVolumes(
  organizationId?: string,
): Promise<number> {
  let dbRes;
  try {
    if (organizationId) {
      dbRes = await query(
        `SELECT id, provider_volume_id, label, organization_id
         FROM volumes
         WHERE organization_id = $1 AND status <> 'deleted'`,
        [organizationId],
      );
    } else {
      dbRes = await query(
        `SELECT id, provider_volume_id, label, organization_id
         FROM volumes
         WHERE status <> 'deleted'`,
      );
    }
  } catch (err) {
    // If we can't read the DB, don't block the list call.
    console.error("[volumes] reconcileOrphanVolumes: DB read failed", err);
    return 0;
  }

  if (dbRes.rows.length === 0) return 0;

  // Build the canonical ID set from Linode. listVolumes paginates; for a
  // typical account the default page_size=100 covers everything, but we
  // loop until we have it all to be safe.
  const validIds = new Set<string>();
  try {
    let page = 1;
    // Hard cap at 20 pages × 500 = 10k volumes — far above any realistic
    // reseller's count. Loops to completion only if we hit a full page.
    while (page <= 20) {
      const resp = await linodeService.listVolumes(page, 500);
      for (const v of resp.data) validIds.add(String(v.id));
      if (resp.data.length < 500) break;
      page += 1;
    }
  } catch (err) {
    // Linode unreachable / 5xx — don't block the list. Try again next load.
    console.error(
      "[volumes] reconcileOrphanVolumes: Linode listVolumes failed",
      err,
    );
    return 0;
  }

  const orphans = dbRes.rows.filter(
    (r) => !validIds.has(String(r.provider_volume_id)),
  );
  if (orphans.length === 0) return 0;

  for (const o of orphans) {
    console.warn(
      `[volumes] Reconciling orphan DB row ${o.id} (provider ${o.provider_volume_id}, label "${o.label}") — not found in Linode`,
    );
    // Best-effort billing finalize; don't block cleanup on a billing error.
    try {
      await VolumeBillingService.finalizeVolume(o.id);
    } catch (err) {
      console.error(
        `[volumes] reconcileOrphanVolumes: finalizeVolume failed for ${o.id}`,
        err,
      );
    }
    try {
      await query(
        `UPDATE volumes SET status = 'deleted', updated_at = NOW() WHERE id = $1`,
        [o.id],
      );
    } catch (err) {
      console.error(
        `[volumes] reconcileOrphanVolumes: mark-deleted failed for ${o.id}`,
        err,
      );
    }
  }

  return orphans.length;
}

/**
 * Detach a volume from its current VPS. Calls Linode's detach endpoint, polls
 * for `linode_id === null` (since the detach API returns `200 {}` and cannot
 * otherwise signal completion), then clears our DB row.
 *
 * Status remains `'active'` and billing continues — Linode bills by provisioned
 * size, and `vps_id IS NULL` is the portability flag, not a status string.
 *
 * If the polling budget is exhausted, throws an axios-shaped 504 error so the
 * route-level `handleProviderError` can map it to `PROVIDER_TIMEOUT` with a
 * user-friendly retry message.
 */
export async function detachVolume(volume: VolumeRow): Promise<VolumeRow> {
  // Detach is allowed while suspended so customers can unstick an attached
  // volume; attach/resize remain blocked until wallet resume.
  // Already detached — no-op.
  if (!volume.vps_id) {
    return volume;
  }

  const providerVolumeId = Number(volume.provider_volume_id);

  // Fire the detach. Linode returns 200 {} — the body is useless.
  await linodeService.detachVolume(providerVolumeId);

  // Poll until Linode confirms the volume has no linode_id, OR we exhaust
  // the budget. This closes the race window where the subsequent delete call
  // would otherwise 400 with "must be detached before it can be deleted".
  let detached = false;
  for (let attempt = 1; attempt <= DETACH_POLL_MAX_ATTEMPTS; attempt++) {
    const fresh = await linodeService.getVolume(providerVolumeId);
    if (fresh.linode_id === null || fresh.linode_id === undefined) {
      detached = true;
      break;
    }
    await sleep(DETACH_POLL_INTERVAL_MS);
  }

  if (!detached) {
    console.warn(
      `[volumes] detach poll exhausted for volume ${volume.id} after ${DETACH_POLL_MAX_ATTEMPTS} attempts (${DETACH_POLL_MAX_ATTEMPTS * DETACH_POLL_INTERVAL_MS}ms)`,
    );
    const err: any = new Error("Volume did not detach in time");
    err.response = {
      status: 504,
      data: {
        errors: [
          {
            // Don't suggest "detach explicitly" — that's exactly what just
            // timed out. The detach API itself is async; the next caller
            // attempt usually succeeds once the prior one has finished
            // processing on Linode's side.
            reason:
              "Volume detach is taking longer than expected. Please wait a few seconds and try again.",
          },
        ],
      },
    };
    throw err;
  }

  const result = await query(
    `UPDATE volumes
     SET vps_id = NULL, filesystem_path = NULL, status = 'active', updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [volume.id],
  );

  return result.rows[0] as VolumeRow;
}

/**
 * Attach a (detached) volume to a target VPS row. Pre-validates region match
 * and re-uses the row returned by Linode's attach call to populate
 * `filesystem_path` (which changes per-attachment).
 *
 * `targetVpsRow` carries the resolved VPS context (id, provider_instance_id,
 * region) so we don't need an extra DB round trip in the route handler.
 *
 * Throws `ValidationFailure` for region mismatch or already-attached state.
 */
export async function attachVolume(
  volume: VolumeRow,
  targetVpsRow: {
    id: string;
    provider_instance_id: string | number;
    region: string | undefined;
  },
  providerInstanceId: number,
): Promise<VolumeRow> {
  assertVolumeNotSuspended(volume);
  // Region pre-validate — Linode rejects mismatched regions with an opaque
  // 400; this gives a clean message and saves a round trip.
  const targetRegion = targetVpsRow.region?.trim();
  if (targetRegion && volume.region && targetRegion !== volume.region) {
    throw new ValidationFailure(
      `Volume is in ${volume.region}; this instance is in ${targetRegion}. Volumes can only attach to instances in the same region.`,
    );
  }

  // No-op if already attached to this VPS.
  if (volume.vps_id === targetVpsRow.id) {
    return volume;
  }

  // Reject if attached to a different VPS.
  if (volume.vps_id && volume.vps_id !== targetVpsRow.id) {
    throw new ValidationFailure(
      "Volume is already attached to another instance. Detach it first.",
    );
  }

  const providerVolumeId = Number(volume.provider_volume_id);
  // attachVolume returns the fresh LinodeVolume, unlike detach (which is 200 {}).
  const fresh = await linodeService.attachVolume(
    providerVolumeId,
    providerInstanceId,
  );

  const newFilesystemPath = fresh.filesystem_path ?? volume.filesystem_path;
  const newLinodeId =
    fresh.linode_id !== undefined && fresh.linode_id !== null
      ? fresh.linode_id
      : providerInstanceId;

  const result = await query(
    `UPDATE volumes
     SET vps_id = $1,
         filesystem_path = $2,
         status = 'active',
         updated_at = NOW()
     WHERE id = $3
     RETURNING *`,
    [targetVpsRow.id, newFilesystemPath, volume.id],
  );

  // Suppress unused-var lint for the captured linode id; we intentionally keep
  // the assignment in case downstream callers want to read it from logs.
  void newLinodeId;

  return result.rows[0] as VolumeRow;
}

/**
 * Delete a volume: detach if attached (strict, race-aware), provider-delete,
 * then finalize the partial billing period and mark the row deleted.
 *
 * Behavior change vs. the prior swallow-on-error detach: if Linode never
 * finishes the detach, we now surface a structured 504 to the caller instead
 * of silently leaving the volume mid-deletion. This is intentional — a stuck
 * detach is a real bug we want to see.
 */
export async function deleteVolumeFinalize(volume: VolumeRow): Promise<void> {
  const providerVolumeId = Number(volume.provider_volume_id);

  // Mark deleting first so the hourly loop won't race with us.
  await query(
    `UPDATE volumes SET status = 'deleting', updated_at = NOW() WHERE id = $1`,
    [volume.id],
  );

  // Strict detach if currently attached — waits for Linode to confirm
  // linode_id === null before we issue delete. Throws 504 on timeout.
  if (volume.vps_id) {
    await detachVolume(volume);
  }

  // Errors propagate; route handler wraps with handleProviderError().
  await linodeService.deleteVolume(providerVolumeId);

  // Finalize any unbilled partial period up to NOW.
  await VolumeBillingService.finalizeVolume(volume.id);

  await query(
    `UPDATE volumes SET status = 'deleted', updated_at = NOW() WHERE id = $1`,
    [volume.id],
  );
}

/**
 * Validate count/size limits for a new volume on a given VPS.
 * Returns an error message string (caller → 400) or null when valid.
 */
export async function validateNewVolume(
  sizeGb: number,
  currentVolumeCount: number,
): Promise<string | null> {
  const cfg = await getVolumePricing();
  if (!cfg.is_active) {
    return "Volume provisioning is currently disabled";
  }
  if (!Number.isInteger(sizeGb) || sizeGb < 1) {
    return "Volume size must be a positive integer number of gigabytes";
  }
  if (sizeGb < cfg.min_size_gb) {
    return `Minimum volume size is ${cfg.min_size_gb} GB`;
  }
  if (sizeGb > cfg.max_size_gb) {
    return `Maximum volume size is ${cfg.max_size_gb} GB`;
  }
  if (currentVolumeCount >= cfg.max_volumes_per_provider) {
    return `This instance has reached the limit of ${cfg.max_volumes_per_provider} volumes`;
  }
  return null;
}

/**
 * Thin Error subclass used to carry HTTP-style validation messages through the
 * provider-error handler without polluting provider code paths.
 */
export class ValidationFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationFailure";
  }
}

/** Suspended volumes must not be mutated until the wallet is funded and resumed. */
export function assertVolumeNotSuspended(volume: VolumeRow): void {
  if (volume.status === "suspended") {
    throw new ValidationFailure(
      "Volume is suspended due to insufficient wallet balance. Fund your wallet to resume billing, then try again.",
    );
  }
}
