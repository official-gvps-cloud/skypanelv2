import express, { type Response } from "express";
import { body, validationResult } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { logActivity } from "../../services/activityLogger.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import { runPanelBackup } from "../../services/panelBackupService.js";
import {
  getRequestClientIp,
  getSecurityParitySettings,
  ipMatchesAllowlist,
  parseAllowlist,
  parseSecurityParitySettings,
  saveSecurityParitySettings,
} from "../../services/securityParityService.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

router.get("/", async (req: AuthenticatedRequest, res: Response) => {
  try {
    const settings = await getSecurityParitySettings();
    const clientIp = getRequestClientIp(req);
    res.json({
      settings,
      clientIp,
      backup: {
        lastRunAt: settings.panel_backup_last_run_at,
        lastStatus: settings.panel_backup_last_status,
        lastError: settings.panel_backup_last_error,
        lastPath: settings.panel_backup_last_path,
      },
    });
  } catch (error) {
    console.error("Failed to load security parity settings:", error);
    res.status(500).json({ error: "Failed to load security parity settings" });
  }
});

router.put(
  "/",
  [
    body("require_2fa_clients").optional().isBoolean(),
    body("require_2fa_admins").optional().isBoolean(),
    body("admin_ip_allowlist").optional(),
    body("panel_backup_enabled").optional().isBoolean(),
    body("panel_backup_destination").optional().isString(),
    body("panel_backup_command").optional().isString(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          error: "Validation failed",
          errors: errors.array(),
          code: "VALIDATION_ERROR",
          timestamp: new Date().toISOString(),
        });
      }

      const current = await getSecurityParitySettings();
      const merged = parseSecurityParitySettings({
        ...current,
        ...req.body,
        admin_ip_allowlist:
          req.body.admin_ip_allowlist !== undefined
            ? req.body.admin_ip_allowlist
            : current.admin_ip_allowlist,
        panel_backup_last_run_at: current.panel_backup_last_run_at,
        panel_backup_last_status: current.panel_backup_last_status,
        panel_backup_last_error: current.panel_backup_last_error,
        panel_backup_last_path: current.panel_backup_last_path,
      });

      if (req.body.admin_ip_allowlist !== undefined) {
        merged.admin_ip_allowlist = parseAllowlist(req.body.admin_ip_allowlist);
        const rawItems: unknown[] = Array.isArray(req.body.admin_ip_allowlist)
          ? req.body.admin_ip_allowlist
          : typeof req.body.admin_ip_allowlist === "string"
            ? req.body.admin_ip_allowlist.split(/[\n,]+/)
            : [];
        const invalid = rawItems
          .map((item) => (typeof item === "string" ? item.trim() : ""))
          .filter((item) => item.length > 0)
          .filter((item) => !parseAllowlist([item]).length);
        if (invalid.length > 0) {
          return res.status(400).json({
            error: `Invalid IP or CIDR: ${invalid.join(", ")}`,
            code: "VALIDATION_ERROR",
          });
        }
      }

      if (merged.admin_ip_allowlist.length > 0) {
        const clientIp = getRequestClientIp(req);
        if (!ipMatchesAllowlist(clientIp, merged.admin_ip_allowlist)) {
          return res.status(400).json({
            error:
              "The allowlist must include your current IP so you are not locked out.",
            code: "ADMIN_IP_SELF_LOCKOUT",
            clientIp,
          });
        }
      }

      const saved = await saveSecurityParitySettings(merged);

      if (req.user?.id) {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "platform_settings.update",
            entityType: "platform_settings",
            entityId: "security_parity",
            message: "Updated security parity settings",
            status: "success",
            metadata: {
              require_2fa_clients: saved.require_2fa_clients,
              require_2fa_admins: saved.require_2fa_admins,
              admin_ip_allowlist_count: saved.admin_ip_allowlist.length,
              panel_backup_enabled: saved.panel_backup_enabled,
            },
          },
          req,
        );
      }

      res.json({
        settings: saved,
        clientIp: getRequestClientIp(req),
      });
    } catch (error: any) {
      console.error("Failed to update security parity settings:", error);
      sendSafeErrorResponse(res, error, 500, {
        fallbackMessage: "Failed to update security parity settings",
      });
    }
  },
);

router.post("/backup/run", async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await runPanelBackup({ trigger: "manual" });
    if (req.user?.id) {
      await logActivity(
        {
          userId: req.user.id,
          organizationId: req.user.organizationId ?? null,
          eventType: "platform_settings.update",
          entityType: "platform_settings",
          entityId: "security_parity_backup",
          message: result.ok
            ? "Ran panel database backup"
            : `Panel backup ${result.status}`,
          status: result.ok ? "success" : "warning",
          metadata: {
            status: result.status,
            skipped: result.skipped ?? false,
            reason: result.reason,
            path: result.path,
          },
        },
        req,
      );
    }
    res.status(result.ok ? 200 : 409).json({ backup: result });
  } catch (error: any) {
    console.error("Failed to run panel backup:", error);
    sendSafeErrorResponse(res, error, 500, {
      fallbackMessage: "Failed to run panel backup",
    });
  }
});

export default router;
