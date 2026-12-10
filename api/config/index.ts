/**
 * Configuration module for SkyPanelV2 API
 */

export interface RateLimitConfig {
  // Anonymous user limits
  anonymousWindowMs: number;
  anonymousMaxRequests: number;

  // Authenticated user limits
  authenticatedWindowMs: number;
  authenticatedMaxRequests: number;

  // Admin user limits
  adminWindowMs: number;
  adminMaxRequests: number;

  // Login rate limits
  loginSkipInDevelopment: boolean;

  // Password reset rate limits (stricter than general limits)
  passwordResetWindowMs: number;
  passwordResetMaxRequests: number;
  passwordResetSkipInDevelopment: boolean;

  // Email verification rate limits (signup verify + resend)
  emailVerifyWindowMs: number;
  emailVerifyMaxRequests: number;
  emailVerifySkipInDevelopment: boolean;
  emailVerificationResendWindowMs: number;
  emailVerificationResendMaxRequests: number;
  emailVerificationResendSkipInDevelopment: boolean;

  // Contact form rate limits (public /api/contact POST)
  contactFormWindowMs: number;
  contactFormMaxRequests: number;
  contactFormSkipInDevelopment: boolean;

  // Support AI chat rate limits (public POST /api/support/chat)
  supportChatWindowMs: number;
  supportChatMaxRequests: number;
  /** Daily per-IP budget window (default 24h). */
  supportChatDailyWindowMs: number;
  /** Max chat requests per IP per daily window. */
  supportChatDailyMaxRequests: number;
  supportChatSkipInDevelopment: boolean;

  // App Platform deploy webhook rate limits (public POST /api/platform/deploy/:appId)
  platformDeployWebhookWindowMs: number;
  platformDeployWebhookMaxRequests: number;

  // PayRam payment webhook rate limits (public POST /api/payments/payram/webhook)
  payramWebhookWindowMs: number;
  payramWebhookMaxRequests: number;

  // Registration rate limits (public /api/auth/register POST)
  registerWindowMs: number;
  registerMaxRequests: number;
  registerSkipInDevelopment: boolean;
  /** Per-email registration bucket (in addition to per-IP). */
  registerEmailMaxRequests: number;
  /** Per-email bucket for forgot-password + resend-verification. */
  authMailEmailMaxRequests: number;

  // Ticket attachment upload rate limits (authenticated POST /api/support/tickets/:id/attachments)
  ticketAttachmentWindowMs: number;
  ticketAttachmentMaxRequests: number;
  ticketAttachmentSkipInDevelopment: boolean;

  // Trust proxy configuration
  trustProxy: boolean | string | number;
}

export type EmailProvider = "resend" | "smtp";

export interface Config {
  PORT: number;
  NODE_ENV: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  DATABASE_URL: string;
  CLIENT_URL: string;
  /**
   * Chrome HTML-in-Canvas origin-trial token for the public homepage Particle Scroll
   * effect. Bound to CLIENT_URL. Empty = Chrome visitors fall back to plain HTML.
   */
  HTML_IN_CANVAS_ORIGIN_TRIAL: string;
  // Enhanced rate limiting configuration
  rateLimiting: RateLimitConfig;
  PAYRAM_BASE_URL: string;
  PAYRAM_API_KEY: string;
  /** Minimum crypto wallet top-up in USD (network fees make tiny amounts uneconomical). */
  PAYRAM_MIN_TOPUP_USD: number;
  /** Max wallet top-up amount in USD. */
  PAYRAM_MAX_TOPUP_USD: number;
  /** Cap for an org's first crypto top-up until one payment has cleared. 0 disables. */
  PAYRAM_FIRST_TOPUP_MAX_USD: number;
  RESEND_API_KEY?: string;
  EMAIL_PROVIDER_PRIORITY: EmailProvider[];
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_SECURE: boolean;
  SMTP_REQUIRE_TLS: boolean;
  SMTP_USERNAME?: string;
  SMTP_PASSWORD?: string;
  FROM_EMAIL?: string;
  FROM_NAME?: string;
  SSH_CRED_SECRET?: string;
  PROVIDER_TOKEN_SECRET?: string;
  WEBHOOK_URL_SECRET?: string;
  // Lish-via-SSH bootstrap (rescue mode). Both must be set for the platform
  // to auto-prepare Finnix (start sshd + set a known credential). Optional —
  // when missing, the rescue route returns 503 rescue.bootstrap_unavailable.
  LISH_SSH_USERNAME?: string;
  LISH_SSH_PRIVATE_KEY?: string;
  // LISH gateway SSH host key pinning. JSON array of {region, fingerprint,
  // keyType?}. When empty (default) host keys are not verified unless
  // LISH_HOST_KEYS_REQUIRED is true. See api/services/sshHostKeys.ts.
  LISH_HOST_KEYS?: import('../services/sshHostKeys.js').LishHostKeyEntry[];
  // When true, refuse LISH connections if LISH_HOST_KEYS is empty/unmatched
  // (fail closed). Default false so an operator can roll out pinning safely.
  LISH_HOST_KEYS_REQUIRED?: boolean;
  CONTACT_FORM_RECIPIENT?: string;
  COMPANY_BRAND_NAME: string;
  COMPANY_NAME: string;
  COMPANY_LOGO_URL?: string;
  RDNS_BASE_DOMAIN: string;
  VPS_TAG: string;
  APP_PLATFORM_TAG: string;
  corsOrigins: string[];
  // File uploads
  UPLOAD_PATH: string;
  MAX_FILE_SIZE: number;
  TICKET_ALLOWED_MIME_TYPES: string;
  TICKET_MAX_ATTACHMENTS_PER_TICKET: number;
  /** Block downloads of pending (still-scanning) ticket attachments until their hold elapses. */
  ATTACHMENT_BLOCK_DOWNLOAD_WHILE_PENDING: boolean;
  // Better Stack / Better Uptime integration
  BETTERUPTIME_API_KEY?: string;
  BETTERUPTIME_STATUS_PAGE_ID?: string;
  // Redis (optional, for token blacklist / brute force / rate limiting)
  REDIS_URL?: string;
  // Logging
  LOG_LEVEL?: string;
  // GitHub integration (optional, for update checking)
  GITHUB_TOKEN?: string;
  // GitHub App for App Platform git deploys
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  GITHUB_APP_WEBHOOK_SECRET?: string;
  GITHUB_APP_SLUG?: string;
  // OpenCode Zen — free OpenAI-compatible LLM gateway for changelog summaries
  OPENCODE_API_KEY?: string;
  OPENCODE_MODEL?: string;
  OPENCODE_BASE_URL: string;
  /** Changelog LLM batching — sequential calls to avoid OpenCode 429 storms */
  CHANGELOG_LLM_CONCURRENCY: number;
  CHANGELOG_LLM_DELAY_MS: number;
  CHANGELOG_LLM_MAX_PER_TICK: number;
  CHANGELOG_NEW_COMMIT_LIMIT: number;
  // Z.AI GLM — live support chat agent (general paas/v4 API)
  ZAI_API_KEY?: string;
  ZAI_API_URL: string;
  ZAI_MODEL?: string;
  // CSRF configuration
  CSRF_ENFORCE?: boolean;
  CSRF_SHADOW_MODE?: boolean;
  // Auto-create organizations for users without one (disabled in production)
  AUTO_CREATE_ORG: boolean;
  // Validation-only override for safe local production boot checks
  STARTUP_SIDE_EFFECTS_ENABLED: boolean;
  // Provisioning queue worker (durable provider jobs)
  PROVISIONING_WORKER_INTERVAL_MS: number;
  PROVISIONING_RETRY_BASE_MS: number;
  PROVISIONING_RETRY_MAX_MS: number;
  // Enhance Web Hosting integration
  ENHANCE_ENABLED: boolean;
  ENHANCE_API_URL: string;
  ENHANCE_MASTER_ORG_ID: string;
  ENHANCE_API_KEY: string;
  ENHANCE_DEFAULT_SERVER_GROUP_ID: string;
  // FraudLabsPro anti-fraud integration
  FRAUDLABSPRO_ENABLED: boolean;
  FRAUDLABSPRO_API_KEY: string;
  FRAUDLABSPRO_REJECT_SCORE: number;
  FRAUDLABSPRO_REJECT_VPN: boolean;
  FRAUDLABSPRO_REJECT_PROXY: boolean;
  FRAUDLABSPRO_REJECT_TOR: boolean;
  FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL: boolean;
  /** When true, fraudGate denies on missing IP / unexpected errors (default: production). */
  FRAUD_GATE_FAIL_CLOSED: boolean;
  // Maintenance mode admin bypass code
  MAINTENANCE_CODE?: string;
  /** Panel DB backup (B10). Disabled by default; never dumps remote DBs unless allow-remote is set. */
  PANEL_BACKUP_ENABLED: boolean;
  PANEL_BACKUP_DESTINATION: string;
  PANEL_BACKUP_COMMAND: string;
  PANEL_BACKUP_INTERVAL_MS: number;
  PANEL_BACKUP_ALLOW_REMOTE: boolean;
  /** Outbound email notification queue worker (B3). */
  NOTIFICATION_QUEUE_WORKER_INTERVAL_MS: number;
  NOTIFICATION_QUEUE_BATCH_SIZE: number;
  NOTIFICATION_QUEUE_STALE_MINUTES: number;
}

/**
 * Parse trust proxy configuration from environment variable
 */
function parseTrustProxy(value?: string): boolean | string | number {
  // Default to false: do not trust any X-Forwarded-For chain unless the
  // operator explicitly opts in. The app-level trust-proxy function in
  // app.ts still trusts loopback, RFC1918, and link-local.
  if (!value) return false;

  // Handle boolean values
  if (value.toLowerCase() === "true") return true;
  if (value.toLowerCase() === "false") return false;

  // Handle numeric values (number of hops)
  const numValue = parseInt(value, 10);
  if (!isNaN(numValue)) return numValue;

  // Handle string values (subnet, loopback, etc.)
  return value;
}

/**
 * Validate and parse rate limiting configuration
 */
function parseBoolean(
  value: string | undefined,
  defaultValue: boolean,
): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["false", "0", "no", "off"].includes(normalized)) {
    return false;
  }
  return defaultValue;
}

function parseEmailProviderPriority(value?: string): EmailProvider[] {
  const defaultOrder: EmailProvider[] = ["resend", "smtp"];
  if (!value) {
    return defaultOrder;
  }

  const allowed = new Set<EmailProvider>(["resend", "smtp"]);
  const parsed = value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry): entry is EmailProvider =>
      allowed.has(entry as EmailProvider),
    );

  const deduped: EmailProvider[] = [];
  for (const provider of parsed) {
    if (!deduped.includes(provider)) {
      deduped.push(provider);
    }
  }

  return deduped.length > 0 ? deduped : defaultOrder;
}

function normalizeOrigin(url: string): string {
  // Strip trailing slashes so https://example.com/ matches the Origin header https://example.com
  return url.trim().replace(/\/+$/, "");
}

function parseCorsOrigins(
  corsOriginsValue?: string,
  clientUrlValue?: string,
): string[] {
  const localDevOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "https://localhost:5173",
    "https://127.0.0.1:5173",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
    "https://localhost:3001",
    "https://127.0.0.1:3001",
  ];

  // CORS_ORIGINS takes precedence; falls back to CLIENT_URL
  const rawOrigins = corsOriginsValue || clientUrlValue || localDevOrigins.join(",");

  const parsed = rawOrigins
    .split(",")
    .map((url) => normalizeOrigin(url))
    .filter((url) => url.length > 0);

  const deduped = new Set(parsed);

  // Always ensure CLIENT_URL itself is allowed even when CORS_ORIGINS is customized
  const normalizedClientUrl = clientUrlValue ? normalizeOrigin(clientUrlValue) : "";
  if (normalizedClientUrl) {
    deduped.add(normalizedClientUrl);
  }

  // In development, always include common local origins to prevent accidental lockouts
  // when CLIENT_URL is set to a remote/prod URL.
  if (process.env.NODE_ENV !== "production") {
    localDevOrigins.forEach((origin) => deduped.add(origin));
  }

  if (deduped.size === 0) {
    return localDevOrigins;
  }

  return Array.from(deduped);
}

function parseRateLimitConfig(): RateLimitConfig {
  const config: RateLimitConfig = {
    // Anonymous user limits (default: 1000 requests per 15 minutes)
    anonymousWindowMs: parseInt(
      process.env.RATE_LIMIT_ANONYMOUS_WINDOW_MS || "900000",
      10,
    ),
    anonymousMaxRequests: parseInt(
      process.env.RATE_LIMIT_ANONYMOUS_MAX || "1000",
      10,
    ),

    // Authenticated user limits (default: 5000 requests per 15 minutes)
    authenticatedWindowMs: parseInt(
      process.env.RATE_LIMIT_AUTHENTICATED_WINDOW_MS || "900000",
      10,
    ),
    authenticatedMaxRequests: parseInt(
      process.env.RATE_LIMIT_AUTHENTICATED_MAX || "5000",
      10,
    ),

    // Admin user limits (default: 10000 requests per 15 minutes)
    adminWindowMs: parseInt(
      process.env.RATE_LIMIT_ADMIN_WINDOW_MS || "900000",
      10,
    ),
    adminMaxRequests: parseInt(process.env.RATE_LIMIT_ADMIN_MAX || "10000", 10),

    // Login rate limits
    loginSkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_LOGIN_SKIP_IN_DEV,
      true, // Default: skip login rate limiting in development
    ),

    // Password reset rate limits (default: 3 attempts per 1 hour)
    passwordResetWindowMs: parseInt(
      process.env.RATE_LIMIT_PASSWORD_RESET_WINDOW_MS || "3600000",
      10,
    ),
    passwordResetMaxRequests: parseInt(
      process.env.RATE_LIMIT_PASSWORD_RESET_MAX || "3",
      10,
    ),
    passwordResetSkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_PASSWORD_RESET_SKIP_IN_DEV,
      false,
    ),

    // Email verification rate limits
    // Verify endpoint (entering the 8-digit code): default 5 attempts / 15 min per IP,
    // matching the login limiter's per-IP budget so brute-forcing the 10^8 codespace
    // is infeasible within the 1-hour code lifetime.
    emailVerifyWindowMs: parseInt(
      process.env.RATE_LIMIT_EMAIL_VERIFY_WINDOW_MS || "900000",
      10,
    ),
    emailVerifyMaxRequests: parseInt(
      process.env.RATE_LIMIT_EMAIL_VERIFY_MAX || "5",
      10,
    ),
    emailVerifySkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_EMAIL_VERIFY_SKIP_IN_DEV,
      false,
    ),

    // Resend endpoint (requesting a new code): default 3 / hour per IP,
    // matching the password-reset request limiter to prevent email flooding.
    emailVerificationResendWindowMs: parseInt(
      process.env.RATE_LIMIT_EMAIL_VERIFICATION_RESEND_WINDOW_MS || "3600000",
      10,
    ),
    emailVerificationResendMaxRequests: parseInt(
      process.env.RATE_LIMIT_EMAIL_VERIFICATION_RESEND_MAX || "3",
      10,
    ),
    emailVerificationResendSkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_EMAIL_VERIFICATION_RESEND_SKIP_IN_DEV,
      false,
    ),

    // Contact form rate limits (public /api/contact POST)
    contactFormWindowMs: parseInt(
      process.env.RATE_LIMIT_CONTACT_FORM_WINDOW_MS || "3600000",
      10,
    ),
    contactFormMaxRequests: parseInt(
      process.env.RATE_LIMIT_CONTACT_FORM_MAX || "5",
      10,
    ),
    contactFormSkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_CONTACT_FORM_SKIP_IN_DEV,
      false,
    ),

    // Support AI chat (public /api/support/chat POST) — multi-turn, hourly + daily budgets
    supportChatWindowMs: parseInt(
      process.env.RATE_LIMIT_SUPPORT_CHAT_WINDOW_MS || "3600000",
      10,
    ),
    supportChatMaxRequests: parseInt(
      process.env.RATE_LIMIT_SUPPORT_CHAT_MAX || "15",
      10,
    ),
    supportChatDailyWindowMs: parseInt(
      process.env.RATE_LIMIT_SUPPORT_CHAT_DAILY_WINDOW_MS || "86400000",
      10,
    ),
    supportChatDailyMaxRequests: parseInt(
      process.env.RATE_LIMIT_SUPPORT_CHAT_DAILY_MAX || "50",
      10,
    ),
    supportChatSkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_SUPPORT_CHAT_SKIP_IN_DEV,
      false,
    ),

    // App Platform deploy webhook (public POST /api/platform/deploy/:appId) —
    // token-authenticated, CI-friendly burst headroom per IP
    platformDeployWebhookWindowMs: parseInt(
      process.env.RATE_LIMIT_DEPLOY_WEBHOOK_WINDOW_MS || "60000",
      10,
    ),
    platformDeployWebhookMaxRequests: parseInt(
      process.env.RATE_LIMIT_DEPLOY_WEBHOOK_MAX || "20",
      10,
    ),

    // PayRam payment webhook (public POST /api/payments/payram/webhook) —
    // HMAC-authenticated; confirmation-progress deliveries are chatty while
    // deposits confirm, so generous per-IP headroom
    payramWebhookWindowMs: parseInt(
      process.env.RATE_LIMIT_PAYRAM_WEBHOOK_WINDOW_MS || "300000",
      10,
    ),
    payramWebhookMaxRequests: parseInt(
      process.env.RATE_LIMIT_PAYRAM_WEBHOOK_MAX || "120",
      10,
    ),

    // Registration rate limits (public /api/auth/register POST)
    registerWindowMs: parseInt(
      process.env.RATE_LIMIT_REGISTER_WINDOW_MS || "3600000",
      10,
    ),
    registerMaxRequests: parseInt(
      process.env.RATE_LIMIT_REGISTER_MAX || "5",
      10,
    ),
    registerSkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_REGISTER_SKIP_IN_DEV,
      false,
    ),
    registerEmailMaxRequests: parseInt(
      process.env.RATE_LIMIT_REGISTER_EMAIL_MAX || "3",
      10,
    ),
    authMailEmailMaxRequests: parseInt(
      process.env.RATE_LIMIT_AUTH_MAIL_EMAIL_MAX || "3",
      10,
    ),

    // Ticket attachment upload rate limits (authenticated POST /api/support/tickets/:id/attachments)
    // Stricter than the general mutation bucket to bound disk usage from a single account.
    ticketAttachmentWindowMs: parseInt(
      process.env.RATE_LIMIT_TICKET_ATTACHMENT_WINDOW_MS || "3600000",
      10,
    ),
    ticketAttachmentMaxRequests: parseInt(
      process.env.RATE_LIMIT_TICKET_ATTACHMENT_MAX || "20",
      10,
    ),
    ticketAttachmentSkipInDevelopment: parseBoolean(
      process.env.RATE_LIMIT_TICKET_ATTACHMENT_SKIP_IN_DEV,
      false,
    ),

    // Trust proxy configuration
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  };

  // Validate rate limiting configuration
  const validationErrors: string[] = [];

  if (config.anonymousWindowMs < 60000) {
    // Minimum 1 minute
    validationErrors.push(
      "RATE_LIMIT_ANONYMOUS_WINDOW_MS must be at least 60000 (1 minute)",
    );
  }

  if (config.authenticatedWindowMs < 60000) {
    validationErrors.push(
      "RATE_LIMIT_AUTHENTICATED_WINDOW_MS must be at least 60000 (1 minute)",
    );
  }

  if (config.adminWindowMs < 60000) {
    validationErrors.push(
      "RATE_LIMIT_ADMIN_WINDOW_MS must be at least 60000 (1 minute)",
    );
  }

  if (config.anonymousMaxRequests < 1) {
    validationErrors.push("RATE_LIMIT_ANONYMOUS_MAX must be at least 1");
  }

  if (config.authenticatedMaxRequests < 1) {
    validationErrors.push("RATE_LIMIT_AUTHENTICATED_MAX must be at least 1");
  }

  if (config.adminMaxRequests < 1) {
    validationErrors.push("RATE_LIMIT_ADMIN_MAX must be at least 1");
  }

  // Log validation errors but use defaults
  if (validationErrors.length > 0) {
    console.warn("Rate limiting configuration validation warnings:");
    validationErrors.forEach((error) => console.warn(`  - ${error}`));
    console.warn("Using default values for invalid configurations.");

    // Reset to defaults if invalid
    if (config.anonymousWindowMs < 60000) config.anonymousWindowMs = 900000;
    if (config.authenticatedWindowMs < 60000)
      config.authenticatedWindowMs = 900000;
    if (config.adminWindowMs < 60000) config.adminWindowMs = 900000;
    if (config.anonymousMaxRequests < 1) config.anonymousMaxRequests = 1000;
    if (config.authenticatedMaxRequests < 1)
      config.authenticatedMaxRequests = 5000;
    if (config.adminMaxRequests < 1) config.adminMaxRequests = 10000;
  }

  return config;
}

// Use getter functions to read env vars at runtime, not at import time
function getConfig(): Config {
  const rateLimitingConfig = parseRateLimitConfig();

  const smtpPort = process.env.SMTP_PORT
    ? parseInt(process.env.SMTP_PORT, 10)
    : undefined;
  const smtpSecure = parseBoolean(process.env.SMTP_SECURE, false);
  const smtpRequireTls = parseBoolean(process.env.SMTP_REQUIRE_TLS, true);
  const emailProviderPriority = parseEmailProviderPriority(
    process.env.EMAIL_PROVIDER_PRIORITY,
  );

  const config = {
    PORT: parseInt(process.env.PORT || "3001", 10),

    NODE_ENV: process.env.NODE_ENV || "development",
    // JWT_SECRET: No hardcoded fallback - validation will catch missing/placeholder values
    JWT_SECRET: process.env.JWT_SECRET || "",
    // Sliding session TTL: /me and /refresh re-sign with this full lifetime.
    // Cookie maxAge (authCookies) and blacklist revokeByJti TTL derive from this.
    // Production recommendation: 24h or 12h (see git-docs/SECURITY.md).
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "24h",
    DATABASE_URL: process.env.DATABASE_URL || "",
    CLIENT_URL: process.env.CLIENT_URL || "http://localhost:5173",
    HTML_IN_CANVAS_ORIGIN_TRIAL: process.env.HTML_IN_CANVAS_ORIGIN_TRIAL?.trim() || "",
    // Enhanced rate limiting configuration
    rateLimiting: rateLimitingConfig,
    PAYRAM_BASE_URL: process.env.PAYRAM_BASE_URL?.trim().replace(/\/$/, "") || "",
    PAYRAM_API_KEY: process.env.PAYRAM_API_KEY?.trim() || "",
    // Default $20 — below this, network fees eat an unreasonable share; also
    // clears the card on-ramp's $12 provider minimum with headroom.
    PAYRAM_MIN_TOPUP_USD: (() => {
      const parsed = parseFloat(process.env.PAYRAM_MIN_TOPUP_USD || "20");
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 20;
    })(),
    // Default $500 — conservative ceiling while the crypto rail beds in.
    PAYRAM_MAX_TOPUP_USD: (() => {
      const parsed = parseFloat(process.env.PAYRAM_MAX_TOPUP_USD || "500");
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 500;
    })(),
    // Conservative first crypto top-up cap (crypto is irreversible; cap exposure
    // until an org has one cleared payment). 0 disables the first-topup cap.
    PAYRAM_FIRST_TOPUP_MAX_USD: (() => {
      const parsed = parseFloat(process.env.PAYRAM_FIRST_TOPUP_MAX_USD || "250");
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 250;
    })(),
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_PROVIDER_PRIORITY: emailProviderPriority,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: smtpPort,
    SMTP_SECURE: smtpSecure,
    SMTP_REQUIRE_TLS: smtpRequireTls,
    SMTP_USERNAME: process.env.SMTP_USERNAME,
    SMTP_PASSWORD: process.env.SMTP_PASSWORD,
    FROM_EMAIL: process.env.FROM_EMAIL,
    FROM_NAME: process.env.FROM_NAME,

    SSH_CRED_SECRET: process.env.SSH_CRED_SECRET,
    PROVIDER_TOKEN_SECRET: process.env.PROVIDER_TOKEN_SECRET,
    WEBHOOK_URL_SECRET: process.env.WEBHOOK_URL_SECRET,
    LISH_SSH_USERNAME: process.env.LISH_SSH_USERNAME?.trim() || undefined,
    LISH_SSH_PRIVATE_KEY: process.env.LISH_SSH_PRIVATE_KEY || undefined,
    LISH_HOST_KEYS: (() => {
      const raw = process.env.LISH_HOST_KEYS;
      if (!raw) return undefined;
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : undefined;
      } catch (err) {
        console.warn('[config] LISH_HOST_KEYS env var is not valid JSON; ignoring.', err);
        return undefined;
      }
    })(),
    LISH_HOST_KEYS_REQUIRED: parseBoolean(process.env.LISH_HOST_KEYS_REQUIRED, false),
    CONTACT_FORM_RECIPIENT: process.env.CONTACT_FORM_RECIPIENT,
    COMPANY_BRAND_NAME:
      process.env.VITE_COMPANY_NAME?.trim() ||
      process.env.COMPANY_NAME?.trim() ||
      process.env.COMPANY_BRAND_NAME?.trim() ||
      "SkyPanelV2",
    COMPANY_NAME:
      process.env["COMPANY-NAME"]?.trim() ||
      process.env.COMPANY_NAME?.trim() ||
      process.env.VITE_COMPANY_NAME?.trim() ||
      "SkyPanelV2",
    COMPANY_LOGO_URL: process.env.COMPANY_LOGO_URL?.trim() || undefined,
    RDNS_BASE_DOMAIN:
      process.env.RDNS_BASE_DOMAIN?.trim() || "ip.rev.example.com",
    VPS_TAG: process.env.VPS_TAG?.trim() || "skypanelv2",
    APP_PLATFORM_TAG:
      process.env.APP_PLATFORM_TAG?.trim() || "skypanel-app-platform",
    corsOrigins: parseCorsOrigins(
      process.env.CORS_ORIGINS,
      process.env.CLIENT_URL,
    ),
    UPLOAD_PATH: process.env.UPLOAD_PATH?.trim() || "./uploads",
    MAX_FILE_SIZE: parseInt(process.env.MAX_FILE_SIZE || "10485760", 10),
    TICKET_ALLOWED_MIME_TYPES: process.env.TICKET_ALLOWED_MIME_TYPES?.trim() || "",
    TICKET_MAX_ATTACHMENTS_PER_TICKET: Math.max(
      1,
      parseInt(process.env.TICKET_MAX_ATTACHMENTS_PER_TICKET || "25", 10),
    ),
    ATTACHMENT_BLOCK_DOWNLOAD_WHILE_PENDING: parseBoolean(
      process.env.ATTACHMENT_BLOCK_DOWNLOAD_WHILE_PENDING,
      true,
    ),
    // Better Stack / Better Uptime (optional)
    BETTERUPTIME_API_KEY: process.env.BETTERUPTIME_API_KEY?.trim() || undefined,
    BETTERUPTIME_STATUS_PAGE_ID:
      process.env.BETTERUPTIME_STATUS_PAGE_ID?.trim() || undefined,
    REDIS_URL:
      process.env.REDIS_URL?.trim() ||
      process.env.REDIS_URI?.trim() ||
      undefined,
    LOG_LEVEL: process.env.LOG_LEVEL?.trim() || undefined,
    GITHUB_TOKEN: process.env.GITHUB_TOKEN?.trim() || undefined,
    GITHUB_APP_ID: process.env.GITHUB_APP_ID?.trim() || undefined,
    GITHUB_APP_PRIVATE_KEY: process.env.GITHUB_APP_PRIVATE_KEY?.trim()?.replace(/\\n/g, '\n') || undefined,
    GITHUB_APP_WEBHOOK_SECRET: process.env.GITHUB_APP_WEBHOOK_SECRET?.trim() || undefined,
    GITHUB_APP_SLUG: process.env.GITHUB_APP_SLUG?.trim() || undefined,
    // OpenCode Zen LLM gateway (free models) — powers /changelog AI summaries
    OPENCODE_API_KEY: process.env.OPENCODE_API_KEY?.trim() || undefined,
    OPENCODE_MODEL: process.env.OPENCODE_MODEL?.trim() || undefined,
    OPENCODE_BASE_URL:
      process.env.OPENCODE_BASE_URL?.trim()?.replace(/\/+$/, '') ||
      'https://opencode.ai/zen',
    CHANGELOG_LLM_CONCURRENCY: parseInt(process.env.CHANGELOG_LLM_CONCURRENCY || '1', 10),
    CHANGELOG_LLM_DELAY_MS: parseInt(process.env.CHANGELOG_LLM_DELAY_MS || '750', 10),
    CHANGELOG_LLM_MAX_PER_TICK: parseInt(process.env.CHANGELOG_LLM_MAX_PER_TICK || '3', 10),
    CHANGELOG_NEW_COMMIT_LIMIT: parseInt(process.env.CHANGELOG_NEW_COMMIT_LIMIT || '5', 10),
    // Z.AI general API (not Coding Plan endpoint) for support chat
    ZAI_API_KEY: process.env.ZAI_API_KEY?.trim() || undefined,
    ZAI_API_URL:
      process.env.ZAI_API_URL?.trim()?.replace(/\/+$/, '') ||
      'https://api.z.ai/api/paas/v4',
    ZAI_MODEL: process.env.ZAI_MODEL?.trim() || undefined,
    CSRF_ENFORCE: parseBoolean(process.env.CSRF_ENFORCE, true),
    CSRF_SHADOW_MODE: parseBoolean(process.env.CSRF_SHADOW_MODE, false),
    AUTO_CREATE_ORG: parseBoolean(process.env.AUTO_CREATE_ORG, process.env.NODE_ENV !== 'production'),
    STARTUP_SIDE_EFFECTS_ENABLED: parseBoolean(
      process.env.STARTUP_SIDE_EFFECTS_ENABLED,
      true,
    ),
    PROVISIONING_WORKER_INTERVAL_MS: Math.max(
      1000,
      parseInt(process.env.PROVISIONING_WORKER_INTERVAL_MS || "15000", 10),
    ),
    PROVISIONING_RETRY_BASE_MS: Math.max(
      1000,
      parseInt(process.env.PROVISIONING_RETRY_BASE_MS || "30000", 10),
    ),
    PROVISIONING_RETRY_MAX_MS: Math.max(
      10000,
      parseInt(process.env.PROVISIONING_RETRY_MAX_MS || "1800000", 10),
    ),
    // Enhance Web Hosting integration
    ENHANCE_ENABLED: parseBoolean(process.env.ENHANCE_ENABLED, false),
    ENHANCE_API_URL: process.env.ENHANCE_API_URL || "",
    ENHANCE_MASTER_ORG_ID: process.env.ENHANCE_MASTER_ORG_ID || "",
    ENHANCE_API_KEY: process.env.ENHANCE_API_KEY || "",
    ENHANCE_DEFAULT_SERVER_GROUP_ID: process.env.ENHANCE_DEFAULT_SERVER_GROUP_ID || "",
    // FraudLabsPro anti-fraud integration
    FRAUDLABSPRO_ENABLED: parseBoolean(process.env.FRAUDLABSPRO_ENABLED, false),
    FRAUDLABSPRO_API_KEY: process.env.FRAUDLABSPRO_API_KEY || "",
    FRAUDLABSPRO_REJECT_SCORE: parseInt(process.env.FRAUDLABSPRO_REJECT_SCORE || "80", 10),
    FRAUDLABSPRO_REJECT_VPN: parseBoolean(process.env.FRAUDLABSPRO_REJECT_VPN, true),
    FRAUDLABSPRO_REJECT_PROXY: parseBoolean(process.env.FRAUDLABSPRO_REJECT_PROXY, true),
    FRAUDLABSPRO_REJECT_TOR: parseBoolean(process.env.FRAUDLABSPRO_REJECT_TOR, true),
    FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL: parseBoolean(process.env.FRAUDLABSPRO_REJECT_DISPOSABLE_EMAIL, true),
    // Default fail-closed in production; fail-open elsewhere for local/dev convenience.
    FRAUD_GATE_FAIL_CLOSED: parseBoolean(
      process.env.FRAUD_GATE_FAIL_CLOSED,
      process.env.NODE_ENV === 'production',
    ),
    MAINTENANCE_CODE: process.env.MAINTENANCE_CODE?.trim() || undefined,
    PANEL_BACKUP_ENABLED: parseBoolean(process.env.PANEL_BACKUP_ENABLED, false),
    PANEL_BACKUP_DESTINATION: process.env.PANEL_BACKUP_DESTINATION?.trim() || "",
    PANEL_BACKUP_COMMAND: process.env.PANEL_BACKUP_COMMAND?.trim() || "",
    PANEL_BACKUP_INTERVAL_MS: Math.max(
      60_000,
      parseInt(process.env.PANEL_BACKUP_INTERVAL_MS || "86400000", 10),
    ),
    PANEL_BACKUP_ALLOW_REMOTE: parseBoolean(
      process.env.PANEL_BACKUP_ALLOW_REMOTE,
      false,
    ),
    NOTIFICATION_QUEUE_WORKER_INTERVAL_MS: Math.max(
      5_000,
      parseInt(process.env.NOTIFICATION_QUEUE_WORKER_INTERVAL_MS || "30000", 10) ||
        30_000,
    ),
    NOTIFICATION_QUEUE_BATCH_SIZE: Math.max(
      1,
      Math.min(
        100,
        parseInt(process.env.NOTIFICATION_QUEUE_BATCH_SIZE || "25", 10) || 25,
      ),
    ),
    NOTIFICATION_QUEUE_STALE_MINUTES: Math.max(
      1,
      parseInt(process.env.NOTIFICATION_QUEUE_STALE_MINUTES || "15", 10) || 15,
    ),
  };

  return config;
}

// Export a proxy that reads config values dynamically
export const config = new Proxy({} as Config, {
  get(_target, prop: keyof Config) {
    return getConfig()[prop];
  },
});

/**
 * Validate rate limiting configuration values
 */
export function validateRateLimitConfig(rateLimitConfig: RateLimitConfig): {
  isValid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  // Validate window times (minimum 1 minute, maximum 24 hours)
  const minWindow = 60000; // 1 minute
  const maxWindow = 86400000; // 24 hours

  if (
    rateLimitConfig.anonymousWindowMs < minWindow ||
    rateLimitConfig.anonymousWindowMs > maxWindow
  ) {
    errors.push(
      `Anonymous window must be between ${minWindow} and ${maxWindow} ms`,
    );
  }

  if (
    rateLimitConfig.authenticatedWindowMs < minWindow ||
    rateLimitConfig.authenticatedWindowMs > maxWindow
  ) {
    errors.push(
      `Authenticated window must be between ${minWindow} and ${maxWindow} ms`,
    );
  }

  if (
    rateLimitConfig.adminWindowMs < minWindow ||
    rateLimitConfig.adminWindowMs > maxWindow
  ) {
    errors.push(
      `Admin window must be between ${minWindow} and ${maxWindow} ms`,
    );
  }

  // Validate request limits (minimum 1, maximum 10000)
  const minRequests = 1;
  const maxRequests = 10000;

  if (
    rateLimitConfig.anonymousMaxRequests < minRequests ||
    rateLimitConfig.anonymousMaxRequests > maxRequests
  ) {
    errors.push(
      `Anonymous max requests must be between ${minRequests} and ${maxRequests}`,
    );
  }

  if (
    rateLimitConfig.authenticatedMaxRequests < minRequests ||
    rateLimitConfig.authenticatedMaxRequests > maxRequests
  ) {
    errors.push(
      `Authenticated max requests must be between ${minRequests} and ${maxRequests}`,
    );
  }

  if (
    rateLimitConfig.adminMaxRequests < minRequests ||
    rateLimitConfig.adminMaxRequests > maxRequests
  ) {
    errors.push(
      `Admin max requests must be between ${minRequests} and ${maxRequests}`,
    );
  }

  // Validate logical hierarchy (admin >= authenticated >= anonymous)
  if (
    rateLimitConfig.authenticatedMaxRequests <
    rateLimitConfig.anonymousMaxRequests
  ) {
    errors.push(
      "Authenticated user limits should be higher than or equal to anonymous user limits",
    );
  }

  if (
    rateLimitConfig.adminMaxRequests < rateLimitConfig.authenticatedMaxRequests
  ) {
    errors.push(
      "Admin user limits should be higher than or equal to authenticated user limits",
    );
  }

  // Validate password reset limits
  if (
    rateLimitConfig.passwordResetWindowMs < minWindow ||
    rateLimitConfig.passwordResetWindowMs > maxWindow
  ) {
    errors.push(
      `Password reset window must be between ${minWindow} and ${maxWindow} ms`,
    );
  }

  if (
    rateLimitConfig.passwordResetMaxRequests < minRequests ||
    rateLimitConfig.passwordResetMaxRequests > maxRequests
  ) {
    errors.push(
      `Password reset max requests must be between ${minRequests} and ${maxRequests}`,
    );
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Validate secret key length
 *
 * @param secretName - Name of the secret for error messages
 * @param secret - The secret value to validate
 * @param minLength - Minimum required length (default: 32)
 * @returns Object with isValid flag and error message if invalid
 */
function validateSecretLength(
  secretName: string,
  secret: string | undefined,
  minLength: number = 32,
): { isValid: boolean; error?: string } {
  if (!secret) {
    return {
      isValid: false,
      error: `${secretName} is not set`,
    };
  }

  if (secret.length < minLength) {
    return {
      isValid: false,
      error: `${secretName} must be at least ${minLength} characters (current: ${secret.length})`,
    };
  }

  // Check for obvious placeholder values
  const placeholders = [
    "your-super-secret-jwt-key",
    "your-32-character-encryption-key",
    "change-in-production",
    "your-linode-api-token",
    "your-payram-api-key",
    // Catch the .env.docker.example template defaults so unreplaced values
    // fail loudly at boot instead of silently breaking at runtime.
    "replace-with",
    "a-random-",
    "example.com",
  ];

  for (const placeholder of placeholders) {
    if (secret.toLowerCase().includes(placeholder)) {
      return {
        isValid: false,
        error: `${secretName} appears to be a placeholder value. Set a strong, unique secret.`,
      };
    }
  }

  return { isValid: true };
}

/**
 * Detect placeholder/.example values in non-secret env vars (URLs, IDs, keys
 * that bypass `validateSecretLength`). Mirrors the placeholder list above so
 * DATABASE_URL / REDIS_URL / CLIENT_URL / PAYRAM_API_KEY / ENCRYPTION_KEY
 * fail loudly at boot if an operator forgets to replace the template default.
 */
function looksLikePlaceholder(value: string | undefined): boolean {
  if (!value) return false;
  const lower = value.toLowerCase();
  return [
    "replace-with",
    "a-random-",
    "example.com",
    "your-super-secret-jwt-key",
    "your-32-character-encryption-key",
    "change-in-production",
    "your-linode-api-token",
    "your-payram-api-key",
  ].some((p) => lower.includes(p));
}

export function validateConfig(): void {
  const errors: string[] = [];
  const warnings: string[] = [];

  const isProduction = process.env.NODE_ENV === "production";
  const isDevelopment = process.env.NODE_ENV === "development";

  // ========== CRITICAL SECRETS (Required always) ==========
  const jwtValidation = validateSecretLength(
    "JWT_SECRET",
    process.env.JWT_SECRET,
    32,
  );
  if (!jwtValidation.isValid) {
    errors.push(jwtValidation.error!);
  }

  // ========== CRITICAL SECRETS (Required in Production) ==========
  // The Linode API token is intentionally absent: it lives encrypted in the
  // service_providers table, managed at /admin/compute/providers.
  const productionSecrets = [
    { name: "DATABASE_URL", value: process.env.DATABASE_URL, minLength: 10 },
    {
      name: "SSH_CRED_SECRET",
      value: process.env.SSH_CRED_SECRET,
      minLength: 32,
    },
    {
      name: "PAYRAM_API_KEY",
      value: process.env.PAYRAM_API_KEY,
      minLength: 16,
    },
  ];

  for (const secret of productionSecrets) {
    if (isProduction) {
      const validation = validateSecretLength(
        secret.name,
        secret.value,
        secret.minLength,
      );
      if (!validation.isValid) {
        errors.push(validation.error!);
      }
    } else {
      // In development, just warn if missing
      if (!secret.value) {
        warnings.push(
          `${secret.name} is not set (recommended for development)`,
        );
      }
    }
  }

  // Validate NODE_ENV consistency
  if (isProduction && process.env.NODE_ENV !== "production") {
    errors.push(
      "NODE_ENV is set to production but configuration validation failed",
    );
  }

  if (isDevelopment && process.env.NODE_ENV === "production") {
    errors.push(
      "NODE_ENV=production but environment appears to be development. Check your configuration.",
    );
  }

  // Validate PayRam (crypto payments) in production
  if (isProduction) {
    const payramBaseUrl = process.env.PAYRAM_BASE_URL?.trim() || "";
    if (!payramBaseUrl || !payramBaseUrl.startsWith("https://")) {
      errors.push(
        "PAYRAM_BASE_URL must be set to the PayRam instance HTTPS URL in production (e.g. https://pay.example.com)",
      );
    }
    const payramApiKey = process.env.PAYRAM_API_KEY?.trim() || "";
    if (!payramApiKey || payramApiKey.length < 16) {
      errors.push("PAYRAM_API_KEY must be set and valid in production");
    } else if (looksLikePlaceholder(payramApiKey)) {
      errors.push(
        "PAYRAM_API_KEY appears to be a placeholder value. Set the real PayRam project API key.",
      );
    }
  }

  // CLIENT_URL is the only trusted base for billing return URLs, CORS, and
  // email links. Production must set a real value — never rely on the
  // localhost default or client-controlled Origin / X-Forwarded-Host.
  if (isProduction) {
    const clientUrl = process.env.CLIENT_URL?.trim() || "";
    if (!clientUrl || clientUrl.length < 10) {
      errors.push(
        "CLIENT_URL must be set and valid in production (min 10 characters, e.g. https://panel.example.com)",
      );
    } else if (looksLikePlaceholder(clientUrl)) {
      errors.push(
        "CLIENT_URL appears to be a placeholder value. Set the real public HTTPS origin Uncloud serves (e.g. https://app.xxxxx.uncld.dev or https://panel.yourdomain.com).",
      );
    }
  }

  // ENCRYPTION_KEY is required by scripts/verify-env.js but had no runtime
  // guard. Fail loudly in production if missing or a placeholder so the
  // container exits at boot instead of silently misbehaving.
  if (isProduction) {
    const encryptionKey = process.env.ENCRYPTION_KEY?.trim() || "";
    if (!encryptionKey || encryptionKey.length < 32) {
      errors.push(
        "ENCRYPTION_KEY must be set in production (min 32 characters). Generate with: openssl rand -hex 32",
      );
    } else if (looksLikePlaceholder(encryptionKey)) {
      errors.push(
        "ENCRYPTION_KEY appears to be a placeholder value. Generate a real 32+ char key.",
      );
    }
  }

  // Validate PROVIDER_TOKEN_SECRET if set (should be at least 32 chars)
  const providerTokenSecret = process.env.PROVIDER_TOKEN_SECRET;
  if (providerTokenSecret && providerTokenSecret.length < 32) {
    warnings.push(
      "PROVIDER_TOKEN_SECRET should be at least 32 characters for security",
    );
  }

  // WEBHOOK_URL_SECRET encrypts stored Discord webhook URLs. Optional — falls
  // back to SSH_CRED_SECRET — but if set it should be at least 32 chars.
  const webhookUrlSecret = process.env.WEBHOOK_URL_SECRET;
  if (webhookUrlSecret && webhookUrlSecret.length < 32) {
    warnings.push(
      "WEBHOOK_URL_SECRET should be at least 32 characters for security",
    );
  }

  // Lish SSH bootstrap is a feature flag, not a hard requirement. Warn when
  // missing so deployments notice rescue mode is degraded but the server can
  // still boot.
  const lishUser = process.env.LISH_SSH_USERNAME;
  const lishKey = process.env.LISH_SSH_PRIVATE_KEY;
  if (!lishUser || !lishKey) {
    warnings.push(
      "LISH_SSH_USERNAME / LISH_SSH_PRIVATE_KEY are not set — rescue mode will return rescue.bootstrap_unavailable (the in-house SSH console will not work during rescue)",
    );
  } else if (lishKey.length < 100) {
    warnings.push(
      "LISH_SSH_PRIVATE_KEY looks too short — expected an OpenSSH/PEM private key blob (>= 100 chars).",
    );
  }

  // Check for legacy JWT secret placeholder
  if (config.JWT_SECRET === "your-super-secret-jwt-key-change-in-production") {
    errors.push(
      "JWT_SECRET must be changed from the default placeholder value",
    );
  }

  // ========== CSRF ENFORCEMENT VALIDATION ==========
  // CSRF is a critical defense against cross-site request forgery for
  // cookie-authenticated clients. Refuse to start in production with
  // CSRF_ENFORCE=false — that setting must be a transient development
  // convenience only.
  if (isProduction && config.CSRF_ENFORCE === false) {
    errors.push(
      "CSRF_ENFORCE=false is not permitted in production. Remove the env var or set it to true.",
    );
  }

  // Token blacklist + multi-instance rate limits require Redis in production.
  // Without REDIS_URL, logout/session revoke only hits in-memory storage and
  // does not survive process restarts or multi-worker PM2 deploys.
  if (isProduction) {
    const redisUrl = (process.env.REDIS_URL || process.env.REDIS_URI || "").trim();
    if (!redisUrl || redisUrl.length < 8) {
      errors.push(
        "REDIS_URL must be set in production (token revocation and distributed rate limits).",
      );
    } else if (looksLikePlaceholder(redisUrl)) {
      errors.push(
        "REDIS_URL appears to be a placeholder value. Set the real remote Redis connection string.",
      );
    }
  }

  // ========== RATE LIMITING VALIDATION ==========
  const rateLimitValidation = validateRateLimitConfig(config.rateLimiting);
  if (!rateLimitValidation.isValid) {
    warnings.push("Rate limiting configuration issues detected:");
    rateLimitValidation.errors.forEach((error) =>
      warnings.push(`  - ${error}`),
    );
  }

  // ========== REPORT VALIDATION RESULTS ==========
  if (errors.length > 0) {
    console.error("========================================");
    console.error("CONFIGURATION VALIDATION FAILED");
    console.error("========================================");
    errors.forEach((error) => console.error(`✗ ${error}`));
    console.error("========================================");
    console.error("Please fix these errors before starting the server.");
    console.error("Check your .env file and environment variables.");
    console.error("========================================");

    // In production, exit on critical errors
    if (isProduction) {
      process.exit(1);
    }
  }

  if (warnings.length > 0) {
    console.warn("========================================");
    console.warn("Configuration Warnings");
    console.warn("========================================");
    warnings.forEach((warning) => console.warn(`⚠ ${warning}`));
    console.warn("========================================");
    console.warn(
      "These warnings should be addressed for optimal security and functionality.",
    );
    console.warn("========================================");
  }

  if (errors.length === 0 && warnings.length === 0) {
    console.log("✓ Configuration validated successfully");
  }
}
