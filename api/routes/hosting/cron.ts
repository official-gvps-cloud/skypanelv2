import express, { type Request, type Response } from "express";
import { body, validationResult } from "express-validator";
import { authenticateToken } from "../../middleware/auth.js";
import { requireOrganization } from "../../middleware/auth.js";
import { requireHostingEnabledForUsers, requireOrgPermission } from "../../middleware/hosting.js";
import { getEnhanceWebsiteOrgId, getHostingSubscriptionForOrganization } from "../../lib/hostingEnhanceOrg.js";
import { EnhanceService } from "../../services/enhanceService.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";
import type { AuthenticatedRequest } from "../../middleware/auth.js";

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireHostingEnabledForUsers);

/**
 * Server-side mirror of `validateCronField` from
 * `src/pages/hosting-detail/cronUtils.ts:147`.
 *
 * Returns `null` when the value is valid, or a user-facing error string.
 * Patterns are anchored + linear (no nested quantifiers) so input length
 * cannot trigger ReDoS — the validator itself is the trust boundary because
 * the body is forwarded straight to Enhance afterwards.
 */
type CronFieldBounds = { label: string; min: number; max: number };

const FIELD_BOUNDS: Record<string, CronFieldBounds> = {
  minute: { label: "Minute", min: 0, max: 59 },
  hour: { label: "Hour", min: 0, max: 23 },
  dayOfMonth: { label: "Day of month", min: 1, max: 31 },
  month: { label: "Month", min: 1, max: 12 },
  dayOfWeek: { label: "Day of week", min: 0, max: 7 },
};

const FIELD_ORDER = ["minute", "hour", "dayOfMonth", "month", "dayOfWeek"] as const;

// Anchored, linear-time patterns — each character class is bounded and there
// is no nested quantifier, so worst-case matching is O(n) on the segment.
const SEGMENT_STAR_RE = /^\*$/;
const SEGMENT_STEP_RE = /^\*\/\d+$/;
const SEGMENT_NUMBER_RE = /^\d+$/;
const SEGMENT_RANGE_RE = /^\d+-\d+$/;
// Five required schedule fields plus an optional sixth command token. The
// command token uses a non-greedy `.*?` only at the END of the pattern, so it
// cannot backtrack catastrophically across large inputs.
const STANDARD_CRON_PATTERN = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$/;

function validateSegment(segment: string, bounds: CronFieldBounds): string | null {
  if (SEGMENT_STAR_RE.test(segment)) {
    return null;
  }
  if (SEGMENT_STEP_RE.test(segment)) {
    const step = Number(segment.slice(2));
    if (step < 1) {
      return `${bounds.label} step must be at least 1.`;
    }
    return null;
  }
  if (SEGMENT_NUMBER_RE.test(segment)) {
    const value = Number(segment);
    if (value < bounds.min || value > bounds.max) {
      return `${bounds.label} must be between ${bounds.min} and ${bounds.max}.`;
    }
    return null;
  }
  if (SEGMENT_RANGE_RE.test(segment)) {
    const [startStr, endStr] = segment.split("-");
    const start = Number(startStr);
    const end = Number(endStr);
    if (start < bounds.min || end > bounds.max) {
      return `${bounds.label} range must stay between ${bounds.min} and ${bounds.max}.`;
    }
    if (start > end) {
      return `${bounds.label} range start must be less than or equal to end.`;
    }
    return null;
  }
  return `${bounds.label} supports *, */n, numbers, ranges, and comma-separated lists.`;
}

function validateCronField(value: unknown, bounds: CronFieldBounds): string | null {
  if (typeof value !== "string") {
    return `${bounds.label} is required.`;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return `${bounds.label} is required.`;
  }
  const segments = trimmed.split(",").map((s) => s.trim());
  if (segments.some((segment) => !segment)) {
    return `${bounds.label} contains an empty list item.`;
  }
  for (const segment of segments) {
    const error = validateSegment(segment, bounds);
    if (error) {
      return error;
    }
  }
  return null;
}

const CRON_ITEM_COMMAND_MAX = 1000;
const CRON_ITEMS_MAX = 50;

function validateCronItem(item: unknown, index: number): string | null {
  if (!item || typeof item !== "object") {
    return `items[${index}] must be an object.`;
  }
  const record = item as Record<string, unknown>;
  const expr = record.expr;
  if (typeof expr !== "string" || !expr.trim()) {
    return `items[${index}].expr is required.`;
  }
  const trimmed = expr.trim();
  if (trimmed.startsWith("@")) {
    return `items[${index}].expr must use the 5-field standard form (no @shortcuts).`;
  }
  const match = trimmed.match(STANDARD_CRON_PATTERN);
  if (!match) {
    return `items[${index}].expr must be a 5-field cron expression followed by a command.`;
  }
  const [, minute, hour, dayOfMonth, month, dayOfWeek, command = ""] = match;
  const schedule: Record<string, string> = { minute, hour, dayOfMonth, month, dayOfWeek };
  for (const field of FIELD_ORDER) {
    const err = validateCronField(schedule[field], FIELD_BOUNDS[field]);
    if (err) {
      return `items[${index}].${field}: ${err}`;
    }
  }
  const commandText = command.trim();
  if (!commandText) {
    return `items[${index}].command is required.`;
  }
  if (commandText.length > CRON_ITEM_COMMAND_MAX) {
    return `items[${index}].command must be at most ${CRON_ITEM_COMMAND_MAX} characters.`;
  }
  return null;
}

async function resolveSubscription(req: Request, res: Response) {
  const { organizationId } = (req as AuthenticatedRequest).user;
  const { id } = req.params;
  const subscription = await getHostingSubscriptionForOrganization(id, organizationId);
  if (!subscription) {
    res.status(404).json({ error: "Service not found" });
    return null;
  }
  return subscription;
}

function requireWebsiteId(subscription: any, res: Response): string | null {
  if (!subscription.enhance_website_id) {
    res.status(400).json({ error: "Website not yet provisioned" });
    return null;
  }

  return String(subscription.enhance_website_id);
}

// Whether the website can edit its own crontab from inside the container.
// Orgless Enhance endpoint — only the websiteId is needed.
router.get("/:id/container-cron-enabled", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const result = await EnhanceService.getContainerCronEnabled(websiteId);
    res.json({ enabled: Boolean(result) });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get container cron status" });
  }
});

router.put("/:id/container-cron-enabled", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enabled = typeof req.body === "boolean" ? req.body : Boolean(req.body?.enabled);
    await EnhanceService.setContainerCronEnabled(websiteId, enabled);
    res.json({ enabled });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to set container cron status" });
  }
});

router.get("/:id/crontab", requireOrgPermission("hosting_view"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    const result = await EnhanceService.getCrontab(enhanceWebsiteOrgId, websiteId);
    res.json(result);
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get crontab" });
  }
});

router.patch(
  "/:id/crontab",
  requireOrgPermission("hosting_manage"),
  body("items").isArray({ max: CRON_ITEMS_MAX }).withMessage(
    `items must be an array of at most ${CRON_ITEMS_MAX} entries.`,
  ),
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({ errors: errors.array() });
      return;
    }

    // Deep-validate each item against the same rules the frontend uses
    // (mirrors `validateCronField` from src/pages/hosting-detail/cronUtils.ts
    // + a command-length cap). Enhance remains the ultimate enforcer; this
    // is a defense-in-depth check that prevents forwarding clearly malformed
    // bodies — patterns are anchored and linear to avoid ReDoS.
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    for (let i = 0; i < items.length; i++) {
      const itemError = validateCronItem(items[i], i);
      if (itemError) {
        res.status(400).json({ error: itemError, code: "VALIDATION_ERROR" });
        return;
      }
    }

    const sub = await resolveSubscription(req, res);
    if (!sub) return;
    const websiteId = requireWebsiteId(sub, res);
    if (!websiteId) return;
    try {
      const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
      const result = await EnhanceService.updateCrontab(enhanceWebsiteOrgId, websiteId, req.body);
      res.json(typeof result === "undefined" ? { success: true } : result);
    } catch (error: any) {
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update crontab" });
    }
  },
);

router.delete("/:id/crontab", requireOrgPermission("hosting_manage"), async (req: Request, res: Response) => {
  const sub = await resolveSubscription(req, res);
  if (!sub) return;
  const websiteId = requireWebsiteId(sub, res);
  if (!websiteId) return;
  try {
    const enhanceWebsiteOrgId = getEnhanceWebsiteOrgId(sub);
    await EnhanceService.deleteCrontab(enhanceWebsiteOrgId, websiteId);
    res.json({ success: true });
  } catch (error: any) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to delete crontab" });
  }
});

export default router;
