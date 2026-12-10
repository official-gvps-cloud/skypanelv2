/**
 * Customer VPS Activity Route
 *
 * `GET /api/vps/:id/activity` — returns the app-level activity log rows
 * associated with this VPS and its volumes, so the per-VPS Activity tab
 * can show both:
 *   - Provider events (Linode boot/reboot/etc.) — already on detail.activity
 *   - App events (volume.created / detached / attached / resized / deleted,
 *     vps.create, vps.boot, etc.) — fetched here
 *
 * Mounted at `/api/vps` via `routes/vps/index.ts`. Org-scoped via the parent
 * router's `authenticateToken` + `requireOrganization`. Admin can see any VPS.
 *
 * Shape is unified with `InstanceEventSummary` (src/pages/VPSDetail/types.ts)
 * and adds a `source: 'app' | 'provider'` discriminator so the frontend can
 * merge both lists and render them in a single sorted feed.
 */

import { Router, type Request, type Response } from "express";
import { query } from "../../lib/database.js";
import { ensureActivityLogsTable } from "../../services/activityLogger.js";

const router = Router();

router.get("/:id/activity", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const organizationId = user?.organizationId;
    const userRole = user?.role;
    const vpsId = req.params.id;

    if (!vpsId) {
      res.status(400).json({ error: "VPS id required" });
      return;
    }
    if (!organizationId && userRole !== "admin") {
      res.status(403).json({ error: "Organization context required" });
      return;
    }

    // Org-scope: admins can fetch any VPS; non-admins must own the row.
    let vpsRes;
    if (userRole === "admin") {
      vpsRes = await query(
        `SELECT id, organization_id FROM vps_instances WHERE id = $1`,
        [vpsId],
      );
    } else {
      vpsRes = await query(
        `SELECT id, organization_id FROM vps_instances
         WHERE id = $1 AND organization_id = $2`,
        [vpsId, organizationId],
      );
    }
    if (vpsRes.rows.length === 0) {
      res.status(404).json({ error: "VPS not found" });
      return;
    }
    const vpsOrgId =
      vpsRes.rows[0].organization_id ?? organizationId ?? null;

    await ensureActivityLogsTable();

    // Pull app activity rows that reference either this VPS row directly
    // (`entity_type='vps'`) or one of this VPS's volume rows
    // (`entity_type='volumes' AND entity_id IN (volumes for this VPS)`).
    //
    // `activity_logs.entity_id` is varchar while `volumes.id` / the VPS id are
    // uuid, so cast the uuid sides to text (never the varchar column) to avoid
    // a "character varying = uuid" operator error and any bad-row cast risk.
    //
    // We left-join the volumes table so the row can carry the volume's label
    // as `entityLabel` (matches what the provider event feed does for
    // `entity.label`).
    const result = await query(
      `SELECT a.id, a.user_id, a.event_type, a.entity_type, a.entity_id,
              a.message, a.status, a.metadata, a.created_at,
              u.name AS user_name, u.email,
              v.label AS volume_label
       FROM activity_logs a
       LEFT JOIN users u ON a.user_id = u.id
       LEFT JOIN volumes v
         ON a.entity_type = 'volumes' AND a.entity_id = v.id::text
       WHERE a.organization_id = $1
         AND (
           (a.entity_type = 'vps' AND a.entity_id = $3)
           OR (a.entity_type = 'volumes' AND (
             -- Currently attached to this VPS (covers historical rows that
             -- predate metadata attribution). $2 is the VPS id as uuid.
             a.entity_id IN (SELECT id::text FROM volumes WHERE vps_id = $2)
             -- OR logged against this VPS via metadata (covers detached/deleted
             -- events, whose volume.vps_id is nulled before logging). $3 is the
             -- same VPS id as text, for the varchar/text comparisons below.
             OR a.metadata->>'vps_id' = $3
           ))
         )
       ORDER BY a.created_at DESC
       LIMIT 100`,
      [vpsOrgId, vpsId, vpsId],
    );

    const events = (result.rows || []).map((r: any) => {
      const name = typeof r.user_name === "string" ? r.user_name.trim() : "";
      const username = name || (typeof r.email === "string" ? r.email : null);
      return {
        id: r.id,
        source: "app" as const,
        action: r.event_type,
        status: r.status,
        message: r.message,
        created: r.created_at ? new Date(r.created_at).toISOString() : null,
        username,
        percentComplete: null,
        entityLabel: r.volume_label ?? null,
      };
    });

    res.json({ events });
  } catch (err: any) {
    console.error("Error fetching VPS activity:", err);
    res.status(500).json({ error: "Failed to fetch VPS activity" });
  }
});

export default router;
