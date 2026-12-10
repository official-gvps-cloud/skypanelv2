import express, { type Request, type Response } from "express";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import {
  AdminReportPeriodError,
  getAdminReport,
} from "../../services/adminReportsService.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

/**
 * Period-over-period admin report (clients, services, invoices/revenue, support).
 * GET /api/admin/reports?from=&to=
 *
 * `from` / `to` are optional YYYY-MM-DD (UTC, inclusive). Default is the last
 * 30 UTC calendar days including today. Previous period is the same length
 * immediately before `from`.
 */
router.get("/", async (req: Request, res: Response) => {
  try {
    const from = typeof req.query.from === "string" ? req.query.from : undefined;
    const to = typeof req.query.to === "string" ? req.query.to : undefined;
    const report = await getAdminReport({ from, to });
    res.json({ success: true, report });
  } catch (error) {
    if (error instanceof AdminReportPeriodError) {
      res.status(400).json({
        error: "Validation failed",
        errors: [{ msg: error.message }],
        code: "VALIDATION_ERROR",
        timestamp: new Date().toISOString(),
      });
      return;
    }
    console.error("Get admin reports error:", error);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
});

export default router;
