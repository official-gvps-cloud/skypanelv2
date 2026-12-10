/**
 * SkyPanelV2 API Server
 */

// MUST be the first import — ES module imports are hoisted, so the
// dotenv bootstrap runs before any other module's module-load side
// effects (e.g. services reading process.env at import time).
import "./config/dotenv.js";

import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import type { Stats } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import cors from "cors";
import fs from "fs";
import cookieParser from "cookie-parser";
import { createSecurityMiddleware } from "./middleware/security.js";
import { requireHttpsMiddleware } from "./middleware/requireHttps.js";
import { csrfProtection } from "./middleware/csrfProtection.js";
import {
  smartRateLimit,
  addRateLimitHeaders,
} from "./middleware/rateLimiting.js";
import { fraudGate } from "./middleware/fraudGate.js";
import { config, validateConfig } from "./config/index.js";
import authRoutes from "./routes/auth.js";
import paymentRoutes from "./routes/payments.js";
import adminRoutes from "./routes/admin/index.js";
import vpsRoutes from "./routes/vps/index.js";
import sshHttpRoutes from "./routes/sshHttp.js";
import supportRoutes from "./routes/support.js";
import supportChatRoutes from "./routes/supportChat.js";
import activityRoutes from "./routes/activity.js";
import invoicesRouter from "./routes/invoices.js";
import notificationsRouter from "./routes/notifications.js";
import themeRoutes from "./routes/theme.js";
import healthRoutes from "./routes/health.js";
import siteStatusRoutes from "./routes/siteStatus.js";
import contactRouter from "./routes/contact.js";
import faqRoutes from "./routes/faq.js";
import sshKeysRoutes from "./routes/sshKeys.js";
import organizationRoutes from "./routes/organizations.js";
import pricingRoutes from "./routes/pricing.js";
import reservedIpsRoutes from "./routes/reservedIps.js";
import firewallsRoutes from "./routes/firewalls/index.js";
import activitiesRoutes from "./routes/activities.js";
import egressRoutes from "./routes/egress.js";
import apiKeysRoutes from "./routes/apiKeys/index.js";
import {
  authenticateApiKey,
  enforceApiKeyRoutePermissions,
  rejectApiKeyComputeMutations,
} from "./routes/apiKeys/middleware.js";
import documentationRoutes from "./routes/documentation.js";
import announcementsRoutes from "./routes/announcements.js";
import blogPublicRoutes from "./routes/blog.js";
import changelogRoutes from "./routes/changelog.js";
import notesRoutes from "./routes/notes.js";
import hostingPublicRoutes from "./routes/hosting/public.js";
import hostingAuthenticatedRoutes from "./routes/hosting/store.js";
import hostingWebRoutes from "./routes/hosting/web.js";
import hostingNodeRoutes from "./routes/hosting/node.js";
import hostingEmailRoutes from "./routes/hosting/email.js";
import hostingDnsRoutes from "./routes/hosting/dns.js";
import hostingWordpressRoutes from "./routes/hosting/wordpress.js";
import hostingJoomlaRoutes from "./routes/hosting/joomla.js";
import hostingOpenclawRoutes from "./routes/hosting/openclaw.js";
import hostingMysqlRoutes from "./routes/hosting/mysql.js";
import hostingPostgresqlRoutes from "./routes/hosting/postgresql.js";
import hostingFtpRoutes from "./routes/hosting/ftp.js";
import hostingSslRoutes from "./routes/hosting/ssl.js";
import hostingAppsRoutes from "./routes/hosting/apps.js";
import hostingBackupsRoutes from "./routes/hosting/backups.js";
import hostingCronRoutes from "./routes/hosting/cron.js";
import hostingSshRoutes from "./routes/hosting/ssh.js";
import hostingServiceRequestRoutes from "./routes/hosting/serviceRequests.js";
import platformRoutes from "./routes/platform/index.js";
import { initializeMetricsCollection } from "./services/rateLimitMetrics.js";
import { LinodeToggleService } from "./services/linodeToggle.js";
import { sendSafeErrorResponse } from "./lib/errorHandling.js";
import { addNonceToInlineScripts } from "./lib/htmlNonce.js";
import {
  resolveSpaSocialMeta,
  resolvePublicOrigin,
  defaultOgImageUrl,
  type SpaSocialMeta,
} from "./lib/spaSocialMeta.js";

// for esm mode

// Validate configuration
validateConfig();

const app = express();

// Trust-proxy function. Returns true only for proxies we trust to set
// X-Forwarded-For: loopback, RFC1918 private ranges, and link-local.
// Explicit operator opt-in (TRUST_PROXY=true or a hop count) is also honored.
// With the new default of `false`, this function is the sole gate — an
// arbitrary public IP is no longer trusted.
app.set("trust proxy", function (ip: string) {
  // 1. Always trust loopback (IPv4, IPv6, and IPv4-mapped IPv6).
  if (
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip === "::ffff:127.0.0.1"
  ) {
    return true;
  }

  // 2. RFC1918 private ranges (10/8, 172.16/12, 192.168/16) and link-local
  //    (169.254/16). Note 172.16/12 is matched by checking the leading octet
  //    is in 16..31 after the "172." prefix.
  if (
    ip.startsWith("10.") ||
    ip.startsWith("192.168.") ||
    ip.startsWith("169.254.")
  ) {
    return true;
  }
  if (ip.startsWith("172.")) {
    const secondOctet = parseInt(ip.split(".")[1] || "0", 10);
    if (secondOctet >= 16 && secondOctet <= 31) {
      return true;
    }
  }

  // 3. Honor explicit operator opt-in via TRUST_PROXY (function or true).
  //    With the new default of `false`, this branch only fires when the
  //    operator has explicitly set TRUST_PROXY.
  const staticTrust = config.rateLimiting.trustProxy;
  if (typeof staticTrust === "function") {
    return (staticTrust as any)(ip);
  }
  if (staticTrust === true) {
    return true;
  }

  return false;
});

// Block leading space encoded path probes (/%20/)
app.use((req, res, next) => {
  const rawUrl = req.originalUrl || req.url;
  if (rawUrl.startsWith("/%20/") || rawUrl.startsWith("/ ")) {
    return res.sendStatus(403);
  }
  next();
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientBuildPath = path.resolve(__dirname, "../dist");
const clientIndexFile = path.join(clientBuildPath, "index.html");

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildSocialHeadMarkup(seo: SpaSocialMeta, ogImageAbs: string): string {
  return [
    `<link rel="canonical" href="${escapeHtml(seo.canonicalUrl)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(seo.canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeHtml(ogImageAbs)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(ogImageAbs)}" />`,
  ].join("\n    ");
}

function originTrialToken(): string {
  return config.HTML_IN_CANVAS_ORIGIN_TRIAL.trim();
}

function originTrialMetaMarkup(): string {
  const token = originTrialToken();
  if (!token) return "";
  return `<meta http-equiv="origin-trial" content="${escapeHtml(token)}" />`;
}

function buildRuntimeHeadMarkup(_nonce: string, pageTitle: string): string {
  const runtimeConfig = {
    CLIENT_URL: config.CLIENT_URL,
    PUBLIC_ORIGIN: config.CLIENT_URL,
  };

  const headParts = [
    originTrialMetaMarkup(),
    `<script>document.title = ${JSON.stringify(pageTitle)};</script>`,
    `<script>window.__APP_RUNTIME_CONFIG__ = ${JSON.stringify(runtimeConfig)};</script>`,
  ].filter(Boolean);

  return headParts.join("");
}

let cachedClientIndexTemplate = "";
let cachedClientIndexMtimeMs = -1;

function getClientIndexTemplate(): string {
  const stats: Stats = fs.statSync(clientIndexFile);
  if (cachedClientIndexTemplate && cachedClientIndexMtimeMs === stats.mtimeMs) {
    return cachedClientIndexTemplate;
  }

  cachedClientIndexTemplate = fs.readFileSync(clientIndexFile, "utf8");
  cachedClientIndexMtimeMs = stats.mtimeMs;
  return cachedClientIndexTemplate;
}

async function renderClientIndexHtml(
  req: Request,
  nonce: string,
): Promise<string> {
  const seo = await resolveSpaSocialMeta(req);
  const origin = resolvePublicOrigin(req);
  const ogImageAbs = seo.imageUrl || defaultOgImageUrl(origin);

  let html = getClientIndexTemplate();
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`,
  );
  html = html.replace(
    "<!-- APP_SOCIAL_HEAD -->",
    `    ${buildSocialHeadMarkup(seo, ogImageAbs)}`,
  );
  html = html.replace(
    "<!-- APP_RUNTIME_HEAD -->",
    buildRuntimeHeadMarkup(nonce, seo.title),
  );
  return addNonceToInlineScripts(html, nonce);
}

// Security middleware - use enhanced Helmet configuration with nonce-based CSP
app.use(requireHttpsMiddleware);
app.use(createSecurityMiddleware());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      console.warn("[Security] CORS rejected origin", { origin });
      // Do not raise an internal server error for rejected origins.
      // Returning false cleanly omits CORS allow headers.
      callback(null, false);
    },
    credentials: true,
  }),
);

// Body parsing
app.use(cookieParser());
app.use(express.json({
  verify: (req, _res, buf) => {
    // Raw bytes are needed for HMAC webhook signature verification — never
    // re-serialize the parsed JSON when recomputing the signature.
    if (
      req.url?.includes('/api/platform/github/webhook') ||
      req.url?.includes('/api/payments/payram/webhook')
    ) {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    }
  },
}));
app.use(express.urlencoded({ extended: true }));
app.use("/api", csrfProtection);

// Fraud source-block gate — runs on EVERY request (API + SPA) BEFORE rate
// limiting. Enforces FraudLabsPro trusted/blocked IP decisions.
// No FraudLabsPro HTTP call on the hot path. Allowlisted: health, /blocked,
// assets (login is NOT exempt — use a trusted IP for recovery). See fraudGate.ts.
app.use(fraudGate);

// API key authentication (sets req.user + req.apiKeyId if X-API-Key / Bearer
// sk_live_* provided) — runs BEFORE rate limiting so smartRateLimit's key
// generator can bucket by api key / resolve the caller's organization
// instead of silently falling back to anonymous-by-IP for every API-key
// request (see api/middleware/rateLimiting.ts generateRateLimitKey).
app.use("/api", authenticateApiKey);
app.use("/api", enforceApiKeyRoutePermissions);
// Linode-backed compute (VPS + App Platform servers, volumes, disks, firewalls,
// reserved IPs) is dashboard-only: every non-GET under /api/vps, /api/platform,
// /api/reserved-ips, /api/firewalls is denied for API-key callers. Cookie/JWT
// dashboard sessions and read-only API access pass through.
app.use("/api", rejectApiKeyComputeMutations);

// Rate limiting (API routes only)
app.use("/api", addRateLimitHeaders);
app.use("/api", smartRateLimit);

// Initialize metrics (console summary only). Persistence + billing reminders
// are registered as automation catalog tasks from api/server.ts.
if (config.STARTUP_SIDE_EFFECTS_ENABLED) {
  initializeMetricsCollection();
} else {
  console.log(
    "Startup side effects disabled; skipping metrics collection.",
  );
}

// Routes
app.use("/api/site-status", siteStatusRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/admin", adminRoutes);
app.get("/api/vps/status", async (_req: Request, res: Response) => {
  try {
    const enabled = await LinodeToggleService.isEffectivelyEnabled();
    res.json({ enabled });
  } catch (error) {
    console.error("Failed to get VPS product status:", error);
    res.status(500).json({ error: "Failed to get VPS status" });
  }
});
app.get("/api/vps/:id/ssh", (_req: Request, res: Response) => {
  res
    .status(426)
    .set("Upgrade", "websocket")
    .json({
      error: "WebSocket upgrade required",
      message: "Open this endpoint with a WebSocket client.",
    });
});
app.use("/api/vps", sshHttpRoutes);
app.use("/api/vps", vpsRoutes);
app.use("/api/support", supportChatRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/activity", activityRoutes);
app.use("/api/invoices", invoicesRouter);
app.use("/api/notifications", notificationsRouter);
app.use("/api/theme", themeRoutes);
app.use("/api/health", healthRoutes);
app.use("/api/contact", contactRouter);
app.use("/api/faq", faqRoutes);
app.use("/api/ssh-keys", sshKeysRoutes);
app.use("/api/organizations", organizationRoutes);
app.use("/api/activities", activitiesRoutes);
app.use("/api/pricing", pricingRoutes);
app.use("/api/reserved-ips", reservedIpsRoutes);
app.use("/api/firewalls", firewallsRoutes);
app.use("/api/egress", egressRoutes);
app.use("/api/api-keys", apiKeysRoutes);
app.use("/api/documentation", documentationRoutes);
app.use("/api/announcements", announcementsRoutes);

// Hosting public status route MUST mount before notesRoutes (which has global authenticateToken)
app.use("/api/hosting", hostingPublicRoutes);
app.use("/api/platform", platformRoutes);

// Public blog routes MUST mount before notesRoutes (no auth required, accessible during maintenance)
app.use("/api/blog", blogPublicRoutes);

// Public changelog route MUST mount before notesRoutes (no auth required)
app.use("/api/changelog", changelogRoutes);

app.use("/api", notesRoutes);

// Hosting authenticated routes
app.use("/api/hosting", hostingAuthenticatedRoutes);
app.use("/api/hosting/web", hostingWebRoutes);
app.use("/api/hosting/apps", hostingAppsRoutes);
app.use("/api/hosting/node", hostingNodeRoutes);
app.use("/api/hosting/email", hostingEmailRoutes);
app.use("/api/hosting/dns", hostingDnsRoutes);
app.use("/api/hosting/wordpress", hostingWordpressRoutes);
app.use("/api/hosting/joomla", hostingJoomlaRoutes);
app.use("/api/hosting/openclaw", hostingOpenclawRoutes);
app.use("/api/hosting/mysql", hostingMysqlRoutes);
app.use("/api/hosting/postgresql", hostingPostgresqlRoutes);
app.use("/api/hosting/ftp", hostingFtpRoutes);
app.use("/api/hosting/ssl", hostingSslRoutes);
app.use("/api/hosting/backups", hostingBackupsRoutes);
app.use("/api/hosting/cron", hostingCronRoutes);
app.use("/api/hosting/ssh", hostingSshRoutes);
app.use("/api/hosting", hostingServiceRequestRoutes);

// Health check routes are now handled by the dedicated health router

/**
 * error handler middleware
 */
app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  // Log full error details server-side
  console.error("API error:", error);
  sendSafeErrorResponse(res, error, 500, {
    fallbackMessage: "Server internal error",
  });
});

/**
 * Serve the built frontend from /dist
 *
 * Serves whenever the dist/ directory exists (i.e. after `npm run build`),
 * regardless of NODE_ENV. In dev mode Vite runs on its own port (5173)
 * so this only affects requests hitting the Express server directly.
 */
const distExists = fs.existsSync(clientBuildPath);
if (distExists) {
  app.use(
    express.static(clientBuildPath, {
      index: false,
      setHeaders: (res, path) => {
        const normalizedPath = path.replace(/\\/g, "/");

        // Keep hashed build assets aggressively cached.
        if (/\/assets\/.+-[A-Za-z0-9_-]+\.(js|css)$/.test(normalizedPath)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          return;
        }

        // Always revalidate entry files so dynamic imports point at current chunks.
        if (normalizedPath.endsWith("/index.html")) {
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          res.setHeader("Vary", "Accept-Encoding");
          return;
        }

        res.setHeader("Cache-Control", "public, max-age=3600");
      },
    }),
  );

  app.get("*", async (req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith("/api/")) {
      return next();
    }

    // If a chunk/asset is missing, return 404 instead of falling back to index.html.
    // This prevents module-loader failures from masquerading as app shell responses.
    if (req.path.startsWith("/assets/")) {
      res.status(404).type("text/plain").send("Asset not found");
      return;
    }

    try {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      const trialToken = originTrialToken();
      if (trialToken) {
        res.setHeader("Origin-Trial", trialToken);
      }
      const html = await renderClientIndexHtml(req, res.locals.cspNonce ?? "");
      res.type("html").send(html);
    } catch (err) {
      next(err);
    }
  });
}

app.use((_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: "API not found",
  });
});

export default app;
