import express, { type Response } from "express";
import { body, param, query as queryParam, validationResult } from "express-validator";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";
import {
  AutomationTaskNotFoundError,
  getAutomationRunHistory,
  isAutomationSchedulerRunning,
  listAutomationTasks,
  runAutomationTaskNow,
  selfTestAutomationCatalog,
  setAutomationTaskEnabled,
} from "../../services/automationService.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

function validationFailed(req: AuthenticatedRequest, res: Response): boolean {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({
    error: "Validation failed",
    errors: errors.array(),
    code: "VALIDATION_ERROR",
    timestamp: new Date().toISOString(),
  });
  return true;
}

function handleAutomationError(res: Response, error: unknown, context: string): void {
  if (error instanceof AutomationTaskNotFoundError) {
    res.status(404).json({ error: error.message });
    return;
  }
  console.error(`${context}:`, error);
  res.status(500).json({ error: "Internal server error" });
}

router.get("/tasks", async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const tasks = await listAutomationTasks();
    res.json({
      tasks,
      schedulerRunning: isAutomationSchedulerRunning(),
    });
  } catch (error) {
    handleAutomationError(res, error, "List automation tasks");
  }
});

router.get(
  "/tasks/:id/runs",
  [
    param("id").isString().trim().notEmpty(),
    queryParam("limit").optional().isInt({ min: 1, max: 200 }),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const runs = await getAutomationRunHistory(String(req.params.id), limit);
      res.json({ runs });
    } catch (error) {
      handleAutomationError(res, error, "Get automation run history");
    }
  },
);

router.post(
  "/tasks/:id/toggle",
  [
    param("id").isString().trim().notEmpty(),
    body("enabled").isBoolean(),
  ],
  async (req: AuthenticatedRequest, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const task = await setAutomationTaskEnabled(
        String(req.params.id),
        Boolean(req.body.enabled),
        {
          userId: req.user?.id,
          organizationId: req.user?.organizationId ?? req.organizationId ?? null,
        },
      );
      res.json({ task });
    } catch (error) {
      handleAutomationError(res, error, "Toggle automation task");
    }
  },
);

router.post(
  "/tasks/:id/run",
  [param("id").isString().trim().notEmpty()],
  async (req: AuthenticatedRequest, res: Response) => {
    if (validationFailed(req, res)) return;
    try {
      const run = await runAutomationTaskNow(String(req.params.id), {
        userId: req.user?.id,
        organizationId: req.user?.organizationId ?? req.organizationId ?? null,
      });
      res.status(202).json({ run });
    } catch (error) {
      handleAutomationError(res, error, "Run automation task");
    }
  },
);

router.post("/self-test", async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await selfTestAutomationCatalog();
    res.json(result);
  } catch (error) {
    handleAutomationError(res, error, "Automation self-test");
  }
});

export default router;
