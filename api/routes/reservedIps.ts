/**
 * Customer Reserved IP routes — /api/reserved-ips
 */

import { Router, type Request, type Response } from "express";
import { body, param, validationResult } from "express-validator";
import { authenticateToken } from "../middleware/auth.js";
import { sendSafeErrorResponse } from "../lib/errorHandling.js";
import {
  listEnabledRegionsForReservedIps,
  listReservedIpsForOrg,
  releaseReservedIp,
  reserveIpForOrg,
  ReservedIpError,
} from "../services/reservedIpService.js";

const router = Router();

router.use(authenticateToken);

function orgId(req: Request): string | null {
  const user = (req as any).user;
  return user?.organizationId || user?.organization_id || null;
}

function userId(req: Request): string | null {
  return (req as any).user?.id || null;
}

function handleReservedIpError(res: Response, err: unknown): boolean {
  if (err instanceof ReservedIpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return true;
  }
  return false;
}

router.get("/", async (req: Request, res: Response) => {
  try {
    const organizationId = orgId(req);
    if (!organizationId) {
      return res.status(400).json({ error: "Organization required" });
    }
    const data = await listReservedIpsForOrg(organizationId);
    res.json(data);
  } catch (err) {
    sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: "Failed to list reserved IPs",
    });
  }
});

router.get("/regions", async (_req: Request, res: Response) => {
  try {
    const regions = await listEnabledRegionsForReservedIps();
    res.json({ regions });
  } catch (err) {
    sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: "Failed to list regions",
    });
  }
});

router.post(
  "/",
  [body("region").isString().trim().notEmpty()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    try {
      const organizationId = orgId(req);
      const uid = userId(req);
      if (!organizationId || !uid) {
        return res.status(400).json({ error: "Organization and user required" });
      }
      const ip = await reserveIpForOrg({
        organizationId,
        userId: uid,
        region: String(req.body.region),
      });
      res.status(201).json({
        ip,
        billing: {
          monthly_price: ip.monthly_price,
          hourly_price: ip.hourly_price,
        },
      });
    } catch (err) {
      if (handleReservedIpError(res, err)) return;
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to reserve IP",
      });
    }
  },
);

router.delete(
  "/:id",
  [param("id").isUUID()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    try {
      const organizationId = orgId(req);
      const uid = userId(req);
      if (!organizationId || !uid) {
        return res.status(400).json({ error: "Organization and user required" });
      }
      await releaseReservedIp({
        organizationId,
        userId: uid,
        reservedIpId: req.params.id,
      });
      res.json({ success: true });
    } catch (err) {
      if (handleReservedIpError(res, err)) return;
      sendSafeErrorResponse(res, err, 500, {
        fallbackMessage: "Failed to release reserved IP",
      });
    }
  },
);

export default router;
