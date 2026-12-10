import express, { type Request, type Response } from "express";
import { body, validationResult } from "express-validator";
import { authenticateToken } from "../../middleware/auth.js";
import { requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { query } from "../../lib/database.js";
import { linodeService } from "../../services/linodeService.js";
import { normalizeProviderStatus } from "../vps/shared/types.js";
import { isInstanceBusy } from "../vps/shared/utils.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import { logActivity } from "../../services/activityLogger.js";
import {
  enqueueProvisioningJob,
  processProvisioningJobById,
} from "../../services/provisioningQueueService.js";

const router = express.Router();

type BulkPowerAction = "reboot" | "shutdown";

function isAuditOnlyStatus(status: string | null | undefined): boolean {
  const normalized = String(status || "").toLowerCase();
  return normalized === "deleted" || normalized === "destroyed" || normalized === "terminated";
}

interface BulkActionResult {
  id: string;
  label: string;
}

interface BulkActionFailure extends BulkActionResult {
  reason: string;
}

// ponytail: sequential per-server loop, not parallelized — fine at admin-fleet
// scale (dozens, not thousands); parallelize with a concurrency limit if this
// ever needs to bulk-act on hundreds of servers at once.
async function performBulkPowerAction(
  serverIds: string[],
  action: BulkPowerAction,
): Promise<{ succeeded: BulkActionResult[]; failed: BulkActionFailure[] }> {
  const succeeded: BulkActionResult[] = [];
  const failed: BulkActionFailure[] = [];

  for (const serverId of serverIds) {
    const instance = await query(
      "SELECT id, label, provider_instance_id, provider_id, status FROM vps_instances WHERE id = $1",
      [serverId],
    );

    if (instance.rows.length === 0) {
      failed.push({ id: serverId, label: serverId, reason: "Server not found" });
      continue;
    }

    const { label, provider_instance_id, provider_id, status } = instance.rows[0];

    if (isAuditOnlyStatus(status)) {
      failed.push({ id: serverId, label, reason: "Server is deleted" });
      continue;
    }

    if (isInstanceBusy(status)) {
      failed.push({
        id: serverId,
        label,
        reason: `Server is currently ${status}; wait for that operation to finish`,
      });
      continue;
    }

    const provider = await query("SELECT type FROM service_providers WHERE id = $1", [provider_id]);
    if (provider.rows[0]?.type !== "linode") {
      failed.push({
        id: serverId,
        label,
        reason: `Unsupported provider type for power actions: ${provider.rows[0]?.type ?? "unknown"}`,
      });
      continue;
    }

    try {
      if (provider_instance_id) {
        if (action === "reboot") {
          await linodeService.rebootLinodeInstance(Number(provider_instance_id));
        } else {
          await linodeService.shutdownLinodeInstance(Number(provider_instance_id));
        }
      }
      const newStatus = action === "reboot" ? "running" : "stopped";
      await query("UPDATE vps_instances SET status = $1, updated_at = NOW() WHERE id = $2", [
        newStatus,
        serverId,
      ]);
      succeeded.push({ id: serverId, label });
    } catch (actionErr: any) {
      failed.push({ id: serverId, label, reason: actionErr.message || "Action failed" });
    }
  }

  return { succeeded, failed };
}

const isMissingTableError = (err: any): boolean => {
  const msg = (err?.message || "").toLowerCase();
  return (
    msg.includes("could not find the table") ||
    (msg.includes("relation") && msg.includes("does not exist")) ||
    msg.includes("schema cache")
  );
};

router.get(
  "/servers",
  authenticateToken,
  requireAdmin,
  async (_req: Request, res: Response) => {
    try {
      const result = await query(
        `SELECT
        v.id,
        v.organization_id,
        v.plan_id,
        v.provider_instance_id,
        v.label,
        v.status,
        v.ip_address,
        v.configuration,
        v.created_at,
        v.updated_at,
        ps.id AS platform_server_id,
        org.name AS organization_name,
        org.slug AS organization_slug,
        u.id AS owner_id,
        u.name AS owner_name,
        u.email AS owner_email,
        plan_data.id AS plan_record_id,
        plan_data.name AS plan_name,
        plan_data.provider_plan_id AS plan_provider_plan_id,
        plan_data.specifications AS plan_specifications,
        COALESCE(plan_data.provider_id, v.provider_id) AS provider_id,
        sp.name AS provider_name,
        sp.type AS provider_type
      FROM vps_instances v
      LEFT JOIN platform_servers ps ON ps.vps_instance_id = v.id
      LEFT JOIN organizations org ON org.id = v.organization_id
      LEFT JOIN users u ON u.id = org.owner_id
      LEFT JOIN LATERAL (
        SELECT p.*
        FROM vps_plans p
        WHERE (p.id::text = v.plan_id) OR (p.provider_plan_id = v.plan_id)
        ORDER BY (p.id::text = v.plan_id)::int DESC
        LIMIT 1
      ) AS plan_data ON TRUE
      LEFT JOIN service_providers sp ON sp.id = COALESCE(plan_data.provider_id, v.provider_id)
      ORDER BY v.created_at DESC`,
      );

      const rows = result.rows || [];

      const providerIds = Array.from(
        new Set(
          rows
            .map((row) => row.provider_id)
            .filter(
              (value): value is string =>
                typeof value === "string" && value.length > 0,
            ),
        ),
      );

      // Only the provider TYPE is needed here — provider credentials are
      // resolved inside linodeService, so never select or decrypt them here.
      const providerTypes = new Map<string, string | null>();
      if (providerIds.length > 0) {
        const providerRows = await query(
          `SELECT id, type
             FROM service_providers
            WHERE id = ANY($1::uuid[])`,
          [providerIds],
        );

        for (const provider of providerRows.rows) {
          providerTypes.set(provider.id, provider.type ?? null);
        }
      }

      let regionLabelMap: Record<string, string> = {};
      const requiresLinodeRegions = rows.some((row) => {
        const providerType =
          row.provider_type ?? providerTypes.get(row.provider_id ?? "");
        return providerType === "linode";
      });

      if (requiresLinodeRegions) {
        try {
          const regions = await linodeService.getLinodeRegions();
          regionLabelMap = Object.fromEntries(
            regions.map((r) => [r.id, r.label]),
          );
        } catch (regionErr) {
          console.warn(
            "Admin servers: failed to fetch Linode regions",
            regionErr,
          );
        }
      }

      const LINODE_NOT_FOUND = Symbol("linode-not-found");
      const linodeDetailCache = new Map<number, any | typeof LINODE_NOT_FOUND>();
      const linodeInflight = new Map<
        number,
        Promise<any | typeof LINODE_NOT_FOUND>
      >();

      const resolveLinodeDetail = (
        instanceId: number,
      ): Promise<any | typeof LINODE_NOT_FOUND> => {
        const cached = linodeDetailCache.get(instanceId);
        if (cached !== undefined) {
          return Promise.resolve(cached);
        }

        const inflight = linodeInflight.get(instanceId);
        if (inflight) return inflight;

        const pending = linodeService
          .getLinodeInstance(instanceId)
          .then((detail) => {
            linodeDetailCache.set(instanceId, detail);
            return detail;
          })
          .catch((detailErr: any) => {
            if (detailErr?.status === 404) {
              linodeDetailCache.set(instanceId, LINODE_NOT_FOUND);
              return LINODE_NOT_FOUND;
            }
            throw detailErr;
          })
          .finally(() => {
            linodeInflight.delete(instanceId);
          });

        linodeInflight.set(instanceId, pending);
        return pending;
      };

      const enriched = await Promise.all(
        rows.map(async (row) => {
          const resolvedProviderId: string | null = row.provider_id ?? null;
          const providerType =
            row.provider_type ??
            (resolvedProviderId
              ? providerTypes.get(resolvedProviderId) ?? null
              : null);

          let status = row.status;
          let ipAddress = row.ip_address;
          const configuration =
            row.configuration && typeof row.configuration === "object"
              ? { ...row.configuration }
              : {};
          let regionLabel: string | null = null;

          const networks: { ipv4: string[]; ipv6: string[] } = {
            ipv4: [],
            ipv6: [],
          };

          if (providerType === "linode" && !isAuditOnlyStatus(status)) {
            const instanceId = Number(row.provider_instance_id);
            if (Number.isFinite(instanceId)) {
              try {
                const detail = await resolveLinodeDetail(instanceId);

                if (detail === LINODE_NOT_FOUND) {
                  await query(
                    "UPDATE vps_instances SET status = 'deleted', deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND status <> 'deleted'",
                    [row.id],
                  );
                  status = "deleted";
                  console.info(
                    "Admin servers: Linode instance gone at provider; marked deleted",
                    { providerInstanceId: row.provider_instance_id, vpsId: row.id },
                  );
                } else if (detail) {
                  const currentIp =
                    Array.isArray(detail.ipv4) && detail.ipv4.length > 0
                      ? detail.ipv4[0]
                      : null;
                  const normalizedStatus = normalizeProviderStatus(
                    detail.status,
                    status,
                  );

                  if (normalizedStatus !== status || currentIp !== ipAddress) {
                    await query(
                      "UPDATE vps_instances SET status = $1, ip_address = $2, updated_at = NOW() WHERE id = $3",
                      [normalizedStatus, currentIp, row.id],
                    );
                    status = normalizedStatus;
                    ipAddress = currentIp;
                  }

                  configuration.image =
                    configuration.image || detail.image || null;
                  configuration.region =
                    configuration.region || detail.region || null;
                  configuration.type =
                    configuration.type || detail.type || null;
                  configuration.ipv6 =
                    configuration.ipv6 || detail.ipv6 || null;

                  networks.ipv4 = Array.isArray(detail.ipv4)
                    ? Array.from(
                        new Set(detail.ipv4.filter(Boolean).map(String)),
                      )
                    : [];
                  networks.ipv6 = detail.ipv6
                    ? Array.from(new Set([String(detail.ipv6)]))
                    : [];

                  const regionCode = configuration.region ?? null;
                  if (regionCode && regionLabelMap[regionCode]) {
                    regionLabel = regionLabelMap[regionCode];
                  }
                }
              } catch (detailErr) {
                console.warn(
                  "Admin servers: unable to refresh Linode instance",
                  { providerInstanceId: row.provider_instance_id },
                  detailErr,
                );
              }
            }
          }

          return {
            ...row,
            status,
            ip_address: ipAddress,
            configuration,
            region_label: regionLabel,
            provider_type: providerType,
            networks,
          };
        }),
      );

      res.json({ servers: enriched });
    } catch (err: any) {
      if (isMissingTableError(err)) {
        return res.json({
          servers: [],
          warning: "vps_instances table not found. Apply migrations.",
        });
      }
      console.error("Admin servers list error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to fetch servers" });
    }
  },
);

router.post(
  "/servers/:id/boot",
  authenticateToken,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const instance = await query("SELECT provider_instance_id, provider_id, status FROM vps_instances WHERE id = $1", [id]);
      if (instance.rows.length === 0) {
        return res.status(404).json({ error: "Server not found" });
      }
      const { provider_instance_id, provider_id, status } = instance.rows[0];
      if (isAuditOnlyStatus(status)) {
        return res.status(409).json({ error: "Deleted servers cannot be powered on", code: "INSTANCE_DELETED", status });
      }
      if (isInstanceBusy(status)) {
        return res.status(409).json({
          error: `This server is currently ${status}. Please wait for that operation to finish before taking further action.`,
          code: "INSTANCE_BUSY",
          status,
        });
      }
      const provider = await query("SELECT type FROM service_providers WHERE id = $1", [provider_id]);
      if (provider.rows[0]?.type !== "linode") {
        return res.status(400).json({ error: `Unsupported provider type for power actions: ${provider.rows[0]?.type ?? "unknown"}` });
      }
      if (provider_instance_id) {
        await linodeService.bootLinodeInstance(Number(provider_instance_id));
      }
      await query("UPDATE vps_instances SET status = 'running', updated_at = NOW() WHERE id = $1", [id]);
      res.json({ success: true, message: "Boot initiated" });
    } catch (err: any) {
      console.error("Admin server boot error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to boot server" });
    }
  },
);

router.post(
  "/servers/:id/shutdown",
  authenticateToken,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const instance = await query("SELECT provider_instance_id, provider_id, status FROM vps_instances WHERE id = $1", [id]);
      if (instance.rows.length === 0) {
        return res.status(404).json({ error: "Server not found" });
      }
      const { provider_instance_id, provider_id, status } = instance.rows[0];
      if (isAuditOnlyStatus(status)) {
        return res.status(409).json({ error: "Deleted servers cannot be powered off", code: "INSTANCE_DELETED", status });
      }
      if (isInstanceBusy(status)) {
        return res.status(409).json({
          error: `This server is currently ${status}. Please wait for that operation to finish before taking further action.`,
          code: "INSTANCE_BUSY",
          status,
        });
      }
      const provider = await query("SELECT type FROM service_providers WHERE id = $1", [provider_id]);
      if (provider.rows[0]?.type !== "linode") {
        return res.status(400).json({ error: `Unsupported provider type for power actions: ${provider.rows[0]?.type ?? "unknown"}` });
      }
      if (provider_instance_id) {
        await linodeService.shutdownLinodeInstance(Number(provider_instance_id));
      }
      await query("UPDATE vps_instances SET status = 'stopped', updated_at = NOW() WHERE id = $1", [id]);
      res.json({ success: true, message: "Shutdown initiated" });
    } catch (err: any) {
      console.error("Admin server shutdown error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to shutdown server" });
    }
  },
);

router.post(
  "/servers/:id/reboot",
  authenticateToken,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const instance = await query("SELECT provider_instance_id, provider_id, status FROM vps_instances WHERE id = $1", [id]);
      if (instance.rows.length === 0) {
        return res.status(404).json({ error: "Server not found" });
      }
      const { provider_instance_id, provider_id, status } = instance.rows[0];
      if (isAuditOnlyStatus(status)) {
        return res.status(409).json({ error: "Deleted servers cannot be rebooted", code: "INSTANCE_DELETED", status });
      }
      if (isInstanceBusy(status)) {
        return res.status(409).json({
          error: `This server is currently ${status}. Please wait for that operation to finish before taking further action.`,
          code: "INSTANCE_BUSY",
          status,
        });
      }
      const provider = await query("SELECT type FROM service_providers WHERE id = $1", [provider_id]);
      if (provider.rows[0]?.type !== "linode") {
        return res.status(400).json({ error: `Unsupported provider type for power actions: ${provider.rows[0]?.type ?? "unknown"}` });
      }
      if (provider_instance_id) {
        await linodeService.rebootLinodeInstance(Number(provider_instance_id));
      }
      await query("UPDATE vps_instances SET status = 'running', updated_at = NOW() WHERE id = $1", [id]);
      res.json({ success: true, message: "Reboot initiated" });
    } catch (err: any) {
      console.error("Admin server reboot error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to reboot server" });
    }
  },
);

router.delete(
  "/servers/:id",
  authenticateToken,
  requireAdmin,
  async (req: Request, res: Response) => {
    try {
      const { id } = req.params;
      const instance = await query("SELECT provider_instance_id, provider_id, status, organization_id, label FROM vps_instances WHERE id = $1", [id]);
      if (instance.rows.length === 0) {
        return res.status(404).json({ error: "Server not found" });
      }
      const { provider_instance_id, provider_id, status, organization_id, label } = instance.rows[0];
      if (isAuditOnlyStatus(status)) {
        return res.status(409).json({ error: "Server is already deleted", code: "INSTANCE_DELETED", status });
      }
      const provider = await query("SELECT type FROM service_providers WHERE id = $1", [provider_id]);
      if (provider.rows[0]?.type !== "linode") {
        return res.status(400).json({ error: `Unsupported provider type for delete: ${provider.rows[0]?.type ?? "unknown"}` });
      }
      // Durable terminate job — drained inline; a provider failure leaves a
      // retryable record in the admin provisioning queue.
      const terminateJob = await enqueueProvisioningJob({
        organizationId: String(organization_id),
        provider: "linode",
        action: "terminate",
        targetType: "vps_instance",
        targetId: String(id),
        payload: {
          vpsInstanceId: String(id),
          providerInstanceId: provider_instance_id ? Number(provider_instance_id) : null,
          label,
          userId: (req as AuthenticatedRequest).user?.id ?? null,
        },
        userId: (req as AuthenticatedRequest).user?.id ?? null,
      });
      await processProvisioningJobById(terminateJob.id, { rescheduleOnFailure: false });
      res.status(204).send();
    } catch (err: any) {
      console.error("Admin server delete error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to delete server" });
    }
  },
);

const bulkServerIdsValidator = [
  body("serverIds").isArray({ min: 1 }).withMessage("serverIds must be a non-empty array"),
  body("serverIds.*").isUUID().withMessage("Each serverId must be a valid UUID"),
];

router.post(
  "/servers/bulk-reboot",
  authenticateToken,
  requireAdmin,
  bulkServerIdsValidator,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { serverIds }: { serverIds: string[] } = req.body;
      const { succeeded, failed } = await performBulkPowerAction(serverIds, "reboot");

      if (req.user?.id && succeeded.length > 0) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "servers_bulk_rebooted",
            entityType: "vps_instance",
            entityId: succeeded.map((s) => s.id).join(","),
            message: `Bulk rebooted ${succeeded.length} server(s)`,
            status: "success",
            metadata: {
              succeeded_count: succeeded.length,
              failed_count: failed.length,
              succeeded_labels: succeeded.map((s) => s.label),
              failed: failed.map((f) => ({ label: f.label, reason: f.reason })),
            },
          },
          req,
        );
      }

      res.json({ succeeded, failed });
    } catch (err: any) {
      console.error("Admin bulk server reboot error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to bulk reboot servers" });
    }
  },
);

router.post(
  "/servers/bulk-shutdown",
  authenticateToken,
  requireAdmin,
  bulkServerIdsValidator,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { serverIds }: { serverIds: string[] } = req.body;
      const { succeeded, failed } = await performBulkPowerAction(serverIds, "shutdown");

      if (req.user?.id && succeeded.length > 0) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "servers_bulk_shutdown",
            entityType: "vps_instance",
            entityId: succeeded.map((s) => s.id).join(","),
            message: `Bulk shut down ${succeeded.length} server(s)`,
            status: "success",
            metadata: {
              succeeded_count: succeeded.length,
              failed_count: failed.length,
              succeeded_labels: succeeded.map((s) => s.label),
              failed: failed.map((f) => ({ label: f.label, reason: f.reason })),
            },
          },
          req,
        );
      }

      res.json({ succeeded, failed });
    } catch (err: any) {
      console.error("Admin bulk server shutdown error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to bulk shut down servers" });
    }
  },
);

router.post(
  "/servers/bulk-delete",
  authenticateToken,
  requireAdmin,
  bulkServerIdsValidator,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { serverIds }: { serverIds: string[] } = req.body;
      const deleted: BulkActionResult[] = [];
      const skipped: BulkActionFailure[] = [];

      for (const serverId of serverIds) {
        const instance = await query(
          "SELECT id, label, provider_instance_id, provider_id, status, organization_id FROM vps_instances WHERE id = $1",
          [serverId],
        );

        if (instance.rows.length === 0) {
          skipped.push({ id: serverId, label: serverId, reason: "Server not found" });
          continue;
        }

        const { label, provider_instance_id, provider_id, status, organization_id } = instance.rows[0];
        if (isAuditOnlyStatus(status)) {
          skipped.push({ id: serverId, label, reason: "Server is already deleted" });
          continue;
        }
        const provider = await query("SELECT type FROM service_providers WHERE id = $1", [provider_id]);

        if (provider.rows[0]?.type !== "linode") {
          skipped.push({
            id: serverId,
            label,
            reason: `Unsupported provider type for delete: ${provider.rows[0]?.type ?? "unknown"}`,
          });
          continue;
        }

        try {
          // Durable terminate job per server — drained inline; failures are
          // retryable from the admin provisioning queue.
          const terminateJob = await enqueueProvisioningJob({
            organizationId: String(organization_id),
            provider: "linode",
            action: "terminate",
            targetType: "vps_instance",
            targetId: String(serverId),
            payload: {
              vpsInstanceId: String(serverId),
              providerInstanceId: provider_instance_id ? Number(provider_instance_id) : null,
              label,
              userId: req.user?.id ?? null,
            },
            userId: req.user?.id ?? null,
          });
          await processProvisioningJobById(terminateJob.id, { rescheduleOnFailure: false });
          deleted.push({ id: serverId, label });
        } catch (deleteErr: any) {
          skipped.push({ id: serverId, label, reason: deleteErr.message || "Delete failed" });
        }
      }

      if (req.user?.id && deleted.length > 0) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "servers_bulk_deleted",
            entityType: "vps_instance",
            entityId: deleted.map((s) => s.id).join(","),
            message: `Bulk deleted ${deleted.length} server(s)`,
            status: "success",
            metadata: {
              deleted_count: deleted.length,
              skipped_count: skipped.length,
              deleted_labels: deleted.map((s) => s.label),
              skipped: skipped.map((s) => ({ label: s.label, reason: s.reason })),
            },
          },
          req,
        );
      }

      res.json({ deleted, skipped });
    } catch (err: any) {
      console.error("Admin bulk server delete error:", err);
      sendSafeErrorResponse(res, err, 500, { fallbackMessage: "Failed to bulk delete servers" });
    }
  },
);

export default router;
