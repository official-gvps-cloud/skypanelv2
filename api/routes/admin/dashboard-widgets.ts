/**
 * Admin dashboard widget layout (per-staff) + cheap cockpit summary.
 *
 * GET    /api/admin/dashboard-widgets                 layout for the current admin
 * PUT    /api/admin/dashboard-widgets                 save layout
 * GET    /api/admin/dashboard-widgets/summary         8-figure + widget payloads
 * GET    /api/admin/dashboard-widgets/items           reminders, tasks, notes
 * POST   /api/admin/dashboard-widgets/items           create reminder|task|note
 * PATCH  /api/admin/dashboard-widgets/items/:id       update or complete
 * DELETE /api/admin/dashboard-widgets/items/:id       delete
 */
import express, { type Response } from "express";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import {
  WidgetLayoutError,
  getDashboardSummary,
  getWidgetLayout,
  parseWidgetLayoutBody,
  saveWidgetLayout,
  WIDGET_IDS,
} from "../../services/adminDashboardWidgetService.js";
import {
  DashboardItemError,
  createDashboardItem,
  deleteDashboardItem,
  listDashboardItems,
  parseItemCreateBody,
  parseItemPatchBody,
  updateDashboardItem,
  type DashboardItemType,
} from "../../services/adminDashboardItemService.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

const ITEM_TYPES = new Set(["reminder", "task", "note"]);

function sendItemError(res: Response, err: unknown, fallback: string): void {
  if (err instanceof DashboardItemError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(fallback, err);
  sendSafeErrorResponse(res, err, 500, { fallbackMessage: fallback });
}

router.get("/summary", async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const summary = await getDashboardSummary(req.user.id);
    res.json({ summary });
  } catch (err: unknown) {
    if (err instanceof WidgetLayoutError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("Admin dashboard summary error:", err);
    sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: "Failed to load dashboard summary",
    });
  }
});

router.get("/items", async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const rawType = typeof req.query.type === "string" ? req.query.type : undefined;
    if (rawType && !ITEM_TYPES.has(rawType)) {
      res.status(400).json({ error: "type must be reminder, task, or note" });
      return;
    }
    const payload = await listDashboardItems(
      req.user.id,
      rawType as DashboardItemType | undefined,
    );
    res.json(payload);
  } catch (err: unknown) {
    sendItemError(res, err, "Failed to load dashboard items");
  }
});

router.post("/items", async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const input = parseItemCreateBody(req.body);
    const item = await createDashboardItem({
      userId: req.user.id,
      organizationId: req.user.organizationId ?? null,
      actorEmail: req.user.email,
      input,
      req,
    });
    res.status(201).json({ item });
  } catch (err: unknown) {
    sendItemError(res, err, "Failed to create dashboard item");
  }
});

router.patch("/items/:id", async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const patch = parseItemPatchBody(req.body);
    const item = await updateDashboardItem({
      userId: req.user.id,
      itemId: req.params.id,
      organizationId: req.user.organizationId ?? null,
      actorEmail: req.user.email,
      patch,
      req,
    });
    res.json({ item });
  } catch (err: unknown) {
    sendItemError(res, err, "Failed to update dashboard item");
  }
});

router.delete("/items/:id", async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    await deleteDashboardItem({
      userId: req.user.id,
      itemId: req.params.id,
      organizationId: req.user.organizationId ?? null,
      actorEmail: req.user.email,
      req,
    });
    res.json({ success: true });
  } catch (err: unknown) {
    sendItemError(res, err, "Failed to delete dashboard item");
  }
});

router.get("/", async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const layout = await getWidgetLayout(req.user.id);
    res.json({ layout, catalog: WIDGET_IDS });
  } catch (err: unknown) {
    if (err instanceof WidgetLayoutError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("Admin dashboard widgets GET error:", err);
    sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: "Failed to load dashboard widgets",
    });
  }
});

router.put("/", async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user?.id) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const parsed = parseWidgetLayoutBody(req.body);
    const layout = await saveWidgetLayout({
      userId: req.user.id,
      layout: parsed,
      actorEmail: req.user.email,
      organizationId: req.user.organizationId ?? null,
      req,
    });
    res.json({ layout });
  } catch (err: unknown) {
    if (err instanceof WidgetLayoutError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("Admin dashboard widgets PUT error:", err);
    sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: "Failed to save dashboard widgets",
    });
  }
});

export default router;
