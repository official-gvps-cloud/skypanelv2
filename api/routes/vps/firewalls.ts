import express from 'express';
import type { Request, Response } from 'express';
import { query } from '../../lib/database.js';
import { linodeService } from '../../services/linodeService.js';
import { handleProviderError } from '../../lib/errorHandling.js';
import { logActivity } from '../../services/activityLogger.js';
import { RoleService } from '../../services/roles.js';
import { isPlatformIncludedConfig } from '../../lib/platformInstance.js';
import {
  CustomerFirewallError,
  addFirewallRule,
  assertOrgOwnsFirewall,
  createCustomerFirewall,
  DEFAULT_INBOUND_RULES,
  listAttachedFirewalls,
  parseCreateFirewallBody,
  parseFirewallRule,
  parseFirewallRuleset,
  removeFirewallRule,
  replaceFirewallRules,
  rulesetFromFirewall,
  type FirewallRuleset,
} from '../../services/customerFirewallService.js';

const router = express.Router();

/**
 * Aggregate list: every firewall attached to any non-platform VPS in the org.
 * Must be declared before /:id routes so Express does not match "firewalls" as
 * an instance id.
 */
router.get("/firewalls", async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;
    const rowRes = user.role === "admin"
      ? await query("SELECT id, label, provider_instance_id, configuration FROM vps_instances WHERE status NOT IN ('deleted') ORDER BY created_at DESC")
      : await query(
          "SELECT id, label, provider_instance_id, configuration FROM vps_instances WHERE organization_id = $1 AND status NOT IN ('deleted') ORDER BY created_at DESC",
          [user.organizationId],
        );

    const out: Array<{
      id: number;
      label: string;
      status: string;
      linodeId: number;
      vpsInstanceId: string;
      vpsLabel: string;
      rules: FirewallRuleset;
    }> = [];

    for (const row of rowRes.rows) {
      if (isPlatformIncludedConfig(row.configuration)) continue;
      const linodeId = Number(row.provider_instance_id);
      if (!Number.isFinite(linodeId)) continue;
      try {
        const firewalls = await listAttachedFirewalls(linodeId);
        for (const fw of firewalls) {
          out.push({
            id: Number(fw.id),
            label: String(fw.label || ""),
            status: String(fw.status || ""),
            linodeId,
            vpsInstanceId: String(row.id),
            vpsLabel: String(row.label || ""),
            rules: rulesetFromFirewall(fw),
          });
        }
      } catch {
        // instance may be gone on Linode side; skip
      }
    }

    res.json({ firewalls: out });
  } catch (error) {
    handleVpsFirewallError(res, error, "list firewalls");
  }
});

router.post("/:id/firewalls/attach", async (req: Request, res: Response) => {
  try {
    if (!(await requireVpsManage(req, res))) return;
    const { firewallId } = (req.body || {}) as { firewallId?: number };
    const parsedFirewallId = Number(firewallId);
    if (!Number.isInteger(parsedFirewallId) || parsedFirewallId <= 0) {
      return res.status(400).json({ error: "Valid firewallId is required" });
    }

    const loaded = await loadVpsLinode(req);
    if (!loaded) return res.status(404).json({ error: "Instance not found" });

    const user = (req as any).user;
    await assertOrgOwnsFirewall(user.organizationId, parsedFirewallId);

    await linodeService.attachFirewallToLinode(parsedFirewallId, loaded.linodeId);

    try {
      await logActivity(
        {
          userId: user.id,
          organizationId: user.organizationId,
          eventType: "vps.firewall.attach",
          entityType: "vps",
          entityId: String(loaded.row.id),
          message: `Attached firewall ${parsedFirewallId} to VPS '${loaded.row.label}'`,
          status: "success",
          metadata: { firewallId: parsedFirewallId },
        },
        req as any,
      );
    } catch (logErr) {
      console.warn("Failed to log vps.firewall.attach activity:", logErr);
    }

    res.json({ success: true });
  } catch (err: any) {
    handleVpsFirewallError(res, err, "attach firewall");
  }
});

router.post("/:id/firewalls/detach", async (req: Request, res: Response) => {
  try {
    if (!(await requireVpsManage(req, res))) return;
    const { firewallId, deviceId } = (req.body || {}) as {
      firewallId?: number;
      deviceId?: number;
    };
    const parsedFirewallId = Number(firewallId);
    const parsedDeviceId = Number(deviceId);
    if (
      !Number.isInteger(parsedFirewallId) ||
      parsedFirewallId <= 0 ||
      !Number.isInteger(parsedDeviceId) ||
      parsedDeviceId <= 0
    ) {
      return res
        .status(400)
        .json({ error: "Valid firewallId and deviceId are required" });
    }

    const loaded = await loadVpsLinode(req);
    if (!loaded) return res.status(404).json({ error: "Instance not found" });

    try {
      const devices = await linodeService.getFirewallDevices(parsedFirewallId);
      const match = devices.find((device) => {
        const id = Number((device as { id?: unknown }).id);
        const entity = (device as { entity?: { type?: string; id?: number } }).entity;
        return (
          id === parsedDeviceId &&
          entity?.type === "linode" &&
          Number(entity?.id) === loaded.linodeId
        );
      });
      if (!match) {
        return res.status(400).json({
          error: "deviceId is not attached to this instance for the given firewall",
        });
      }
    } catch (deviceErr) {
      console.error("Failed to verify firewall device ownership before detach:", deviceErr);
      return res.status(502).json({
        error: "Could not verify firewall device ownership",
      });
    }

    await linodeService.detachFirewallFromLinode(parsedFirewallId, parsedDeviceId);

    try {
      const user = (req as any).user;
      await logActivity(
        {
          userId: user.id,
          organizationId: user.organizationId,
          eventType: "vps.firewall.detach",
          entityType: "vps",
          entityId: String(loaded.row.id),
          message: `Detached firewall ${parsedFirewallId} from VPS '${loaded.row.label}'`,
          status: "success",
          metadata: { firewallId: parsedFirewallId, deviceId: parsedDeviceId },
        },
        req as any,
      );
    } catch (logErr) {
      console.warn("Failed to log vps.firewall.detach activity:", logErr);
    }

    res.json({ success: true });
  } catch (err: any) {
    handleVpsFirewallError(res, err, "detach firewall");
  }
});

async function requireVpsManage(req: Request, res: Response): Promise<boolean> {
  const user = (req as any).user;
  if (user?.role === "admin") return true;
  const ok = await RoleService.checkPermission(user.id, user.organizationId, "vps_manage");
  if (!ok) {
    res.status(403).json({ error: "Insufficient permissions", required: "vps_manage" });
    return false;
  }
  return true;
}

async function loadVpsLinode(req: Request): Promise<{ row: any; linodeId: number } | null> {
  const user = (req as any).user;
  const id = req.params.id;
  const rowRes = user.role === "admin"
    ? await query("SELECT * FROM vps_instances WHERE id = $1", [id])
    : await query("SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2", [id, user.organizationId]);
  if (rowRes.rows.length === 0) return null;
  const row = rowRes.rows[0];
  if (isPlatformIncludedConfig(row.configuration)) return null;
  const linodeId = Number(row.provider_instance_id);
  if (!Number.isFinite(linodeId)) {
    throw new CustomerFirewallError("Instance is missing provider reference", 400);
  }
  return { row, linodeId };
}

function handleVpsFirewallError(res: Response, error: unknown, fallback: string) {
  if (error instanceof CustomerFirewallError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  const structuredError = handleProviderError(error, "linode", fallback);
  res.status(structuredError.statusCode).json({ error: structuredError.message });
}

router.get("/:id/firewalls", async (req: Request, res: Response) => {
  try {
    const loaded = await loadVpsLinode(req);
    if (!loaded) return res.status(404).json({ error: "Instance not found" });
    const firewalls = await listAttachedFirewalls(loaded.linodeId);
    res.json({
      firewalls: firewalls.map((fw) => ({ ...fw, rules: rulesetFromFirewall(fw) })),
    });
  } catch (error) {
    handleVpsFirewallError(res, error, "list firewalls");
  }
});

router.post("/:id/firewalls", async (req: Request, res: Response) => {
  try {
    if (!(await requireVpsManage(req, res))) return;
    const loaded = await loadVpsLinode(req);
    if (!loaded) return res.status(404).json({ error: "Instance not found" });
    const existing = await listAttachedFirewalls(loaded.linodeId);
    if (existing.length > 0) {
      return res.status(409).json({ error: "This instance already has a firewall" });
    }
    const user = (req as any).user;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasCustomBody = Boolean(body.label || body.rules);
    const createdItem = hasCustomBody
      ? await createCustomerFirewall({
          organizationId: user.organizationId,
          userId: user.id,
          ...parseCreateFirewallBody({
            ...body,
            devices: [{ type: 'vps', id: String(loaded.row.id) }],
          }),
        })
      : await createCustomerFirewall({
          organizationId: user.organizationId,
          userId: user.id,
          label: `vps-${String(loaded.row.id).slice(0, 8)}`,
          rules: {
            inbound_policy: 'DROP',
            outbound_policy: 'ACCEPT',
            inbound: DEFAULT_INBOUND_RULES,
            outbound: [],
          },
          devices: [{ type: 'vps', id: String(loaded.row.id) }],
        });
    await logActivity(
      {
        userId: user.id,
        organizationId: user.organizationId,
        eventType: "vps.firewall.create",
        entityType: "vps",
        entityId: String(loaded.row.id),
        message: `Created firewall ${createdItem.id} for VPS '${loaded.row.label}'`,
        status: "success",
        metadata: { firewallId: createdItem.id },
      },
      req as any,
    );
    res.status(201).json({
      firewall: {
        id: createdItem.id,
        label: createdItem.label,
        status: createdItem.status,
        rules: createdItem.rules,
      },
    });
  } catch (error) {
    handleVpsFirewallError(res, error, "create firewall");
  }
});

router.put("/:id/firewalls/:firewallId/rules", async (req: Request, res: Response) => {
  try {
    if (!(await requireVpsManage(req, res))) return;
    const loaded = await loadVpsLinode(req);
    if (!loaded) return res.status(404).json({ error: "Instance not found" });
    const firewall = await replaceFirewallRules({
      firewallId: Number(req.params.firewallId),
      linodeId: loaded.linodeId,
      rules: parseFirewallRuleset(req.body),
    });
    res.json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleVpsFirewallError(res, error, "update firewall rules");
  }
});

router.post("/:id/firewalls/:firewallId/rules", async (req: Request, res: Response) => {
  try {
    if (!(await requireVpsManage(req, res))) return;
    const loaded = await loadVpsLinode(req);
    if (!loaded) return res.status(404).json({ error: "Instance not found" });
    const direction = req.body?.direction === "outbound" ? "outbound" : "inbound";
    const firewall = await addFirewallRule({
      firewallId: Number(req.params.firewallId),
      linodeId: loaded.linodeId,
      direction,
      rule: parseFirewallRule(req.body),
    });
    res.status(201).json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleVpsFirewallError(res, error, "add firewall rule");
  }
});

router.delete("/:id/firewalls/:firewallId/rules/:index", async (req: Request, res: Response) => {
  try {
    if (!(await requireVpsManage(req, res))) return;
    const loaded = await loadVpsLinode(req);
    if (!loaded) return res.status(404).json({ error: "Instance not found" });
    const direction = req.query.direction === "outbound" ? "outbound" : "inbound";
    const firewall = await removeFirewallRule({
      firewallId: Number(req.params.firewallId),
      linodeId: loaded.linodeId,
      direction,
      index: Number(req.params.index),
    });
    res.json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleVpsFirewallError(res, error, "delete firewall rule");
  }
});

export default router;
