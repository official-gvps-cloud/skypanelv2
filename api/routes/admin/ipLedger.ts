/**
 * Admin IP/device ledger routes
 *
 * GET /api/admin/security/ip-ledger?userId=  — full IP/device history for one user
 * GET /api/admin/security/ip-ledger?ip=      — every user ever seen from one IP
 *
 * Backed by user_ip_events (migrations/168_user_ip_ledger.sql) — see
 * api/services/ipLedgerService.ts.
 */

import express, { type Request, type Response } from "express";
import { validationResult, query as queryValidatorFn } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import { getLedgerForUser, getLedgerForIp } from "../../services/ipLedgerService.js";
import { query } from "../../lib/database.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

router.get(
  "/",
  [
    queryValidatorFn("userId").optional().isUUID().withMessage("userId must be a UUID"),
    queryValidatorFn("ip").optional().isIP().withMessage("ip must be a valid IP address"),
  ],
  async (req: Request, res: Response) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const userId = typeof req.query.userId === "string" ? req.query.userId : null;
      const ip = typeof req.query.ip === "string" ? req.query.ip : null;

      if (!userId && !ip) {
        return res.status(400).json({ error: "userId or ip is required" });
      }

      if (userId) {
        const [events, userResult] = await Promise.all([
          getLedgerForUser(userId),
          query("SELECT id, email, name FROM users WHERE id = $1", [userId]),
        ]);
        return res.json({ user: userResult.rows[0] ?? null, events });
      }

      const events = await getLedgerForIp(ip as string);
      const userIds = Array.from(new Set(events.map((e) => e.userId)));
      const usersResult = userIds.length
        ? await query("SELECT id, email, name FROM users WHERE id = ANY($1)", [userIds])
        : { rows: [] };

      res.json({ users: usersResult.rows, events });
    } catch (error) {
      console.error("Failed to load IP ledger:", error);
      res.status(500).json({ error: "Failed to load IP ledger" });
    }
  },
);

export default router;
