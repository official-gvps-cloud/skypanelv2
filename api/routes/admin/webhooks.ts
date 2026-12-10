import express, { type Request, type Response } from "express";
import { authenticateToken, requireAdmin } from "../../middleware/auth.js";
import { query } from "../../lib/database.js";
import { encryptSecret, decryptSecret } from "../../lib/crypto.js";
import {
  DISCORD_WEBHOOK_EVENT_TYPES,
  normalizeEventTypes,
  invalidateWebhookCache,
} from "../../services/discordWebhookService.js";
import { sendSafeErrorResponse } from "../../lib/errorHandling.js";

const router = express.Router();

router.use(authenticateToken, requireAdmin);

// Discord incoming-webhook URLs only. The secret token lives in the path, so
// HTTPS + this host restriction is also an inherent SSRF guard.
const WEBHOOK_URL_PATTERN =
  /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/;

function safeDecrypt(encrypted: string): string {
  if (!encrypted) return "";
  try {
    return decryptSecret(encrypted, "webhook");
  } catch {
    return "";
  }
}

/** Reveal the numeric webhook id; mask the secret token segment. */
function maskWebhookUrl(encrypted: string): string {
  const url = safeDecrypt(encrypted);
  const match = url.match(
    /^(https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/)([\w-]+)$/,
  );
  return match ? `${match[1]}••••••••` : "••••••••";
}

function rowToPublic(row: any) {
  return {
    id: row.id,
    name: row.name,
    webhookUrl: maskWebhookUrl(row.webhook_url_enc),
    eventTypes: Array.isArray(row.event_types) ? row.event_types : [],
    enabled: !!row.enabled,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * GET /api/admin/webhooks/event-types
 * Declared before /:id so "event-types" is not captured as an id.
 */
router.get("/event-types", (_req: Request, res: Response) => {
  res.json({ eventTypes: DISCORD_WEBHOOK_EVENT_TYPES });
});

/**
 * GET /api/admin/webhooks
 */
router.get("/", async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT id, name, webhook_url_enc, event_types, enabled, created_at, updated_at
       FROM discord_webhooks ORDER BY created_at DESC`,
    );
    res.json({ webhooks: result.rows.map(rowToPublic) });
  } catch (error) {
    console.error("Failed to list Discord webhooks:", error);
    res.status(500).json({ error: "Failed to list webhooks" });
  }
});

/**
 * POST /api/admin/webhooks
 */
router.post("/", async (req: Request, res: Response) => {
  try {
    const { name, webhookUrl, eventTypes, enabled } = req.body;
    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "name is required" });
    }
    if (!webhookUrl || typeof webhookUrl !== "string" || !WEBHOOK_URL_PATTERN.test(webhookUrl)) {
      return res
        .status(400)
        .json({ error: "webhookUrl must be a valid https://discord.com/api/webhooks/... URL" });
    }
    const types = normalizeEventTypes(eventTypes);
    const isEnabled = enabled !== false; // default true
    const encrypted = encryptSecret(webhookUrl, "webhook");
    const result = await query(
      `INSERT INTO discord_webhooks (name, webhook_url_enc, event_types, enabled)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, webhook_url_enc, event_types, enabled, created_at, updated_at`,
      [name.trim(), encrypted, types, isEnabled],
    );
    invalidateWebhookCache();
    res.status(201).json({ webhook: rowToPublic(result.rows[0]) });
  } catch (error: any) {
    console.error("Failed to create Discord webhook:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create webhook" });
  }
});

/**
 * PUT /api/admin/webhooks/:id
 */
router.put("/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, webhookUrl, eventTypes, enabled } = req.body;

    const sets: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ error: "name must be a non-empty string" });
      }
      sets.push(`name = $${idx++}`);
      params.push(name.trim());
    }
    if (webhookUrl !== undefined) {
      if (typeof webhookUrl !== "string" || !WEBHOOK_URL_PATTERN.test(webhookUrl)) {
        return res.status(400).json({ error: "webhookUrl must be a valid Discord webhook URL" });
      }
      sets.push(`webhook_url_enc = $${idx++}`);
      params.push(encryptSecret(webhookUrl, "webhook"));
    }
    if (eventTypes !== undefined) {
      sets.push(`event_types = $${idx++}`);
      params.push(normalizeEventTypes(eventTypes));
    }
    if (enabled !== undefined) {
      sets.push(`enabled = $${idx++}`);
      params.push(!!enabled);
    }
    if (sets.length === 0) {
      return res.status(400).json({ error: "No valid fields to update" });
    }
    sets.push(`updated_at = NOW()`);
    params.push(id);

    const result = await query(
      `UPDATE discord_webhooks SET ${sets.join(", ")} WHERE id = $${idx}
       RETURNING id, name, webhook_url_enc, event_types, enabled, created_at, updated_at`,
      params,
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Webhook not found" });
    }
    invalidateWebhookCache();
    res.json({ webhook: rowToPublic(result.rows[0]) });
  } catch (error: any) {
    console.error("Failed to update Discord webhook:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update webhook" });
  }
});

/**
 * DELETE /api/admin/webhooks/:id
 */
router.delete("/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await query(
      `DELETE FROM discord_webhooks WHERE id = $1 RETURNING id`,
      [id],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Webhook not found" });
    }
    invalidateWebhookCache();
    res.json({ success: true });
  } catch (error) {
    console.error("Failed to delete Discord webhook:", error);
    res.status(500).json({ error: "Failed to delete webhook" });
  }
});

/**
 * POST /api/admin/webhooks/:id/test
 * Sends a test embed directly to the configured URL (bypasses the cache).
 */
router.post("/:id/test", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const result = await query(
      `SELECT name, webhook_url_enc FROM discord_webhooks WHERE id = $1`,
      [id],
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Webhook not found" });
    }
    const row = result.rows[0];
    const url = safeDecrypt(row.webhook_url_enc);
    if (!url) {
      return res.status(500).json({ error: "Webhook URL could not be decrypted" });
    }
    const adminId = (req as any).user?.id;
    const body = {
      content: "🔔 Discord webhook test from SkyPanelV2",
      embeds: [
        {
          title: "Test message",
          description: `This is a test from webhook "${row.name}". If you can read this, the webhook is configured correctly.`,
          color: 0x2563eb,
          footer: { text: `triggered by admin ${adminId ?? "unknown"}` },
        },
      ],
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let status = 0;
    let errMsg: string | undefined;
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      status = r.status;
      if (!r.ok && r.status !== 204) {
        const text = await r.text().catch(() => "");
        errMsg = text ? `${r.status}: ${text.slice(0, 200)}` : `Discord returned ${r.status}`;
      }
    } catch (err: any) {
      errMsg = err?.name === "AbortError" ? "Request timed out" : (err?.message || "Network error sending to Discord");
    } finally {
      clearTimeout(timer);
    }

    if (errMsg) {
      return res.status(502).json({ error: errMsg });
    }
    res.json({ success: true, status });
  } catch (error: any) {
    console.error("Failed to test Discord webhook:", error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to test webhook" });
  }
});

export default router;
