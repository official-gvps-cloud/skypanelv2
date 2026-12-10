/**
 * Smart Rate Limiting Middleware
 *
 * Provides differentiated rate limiting based on user authentication status
 * with proper IP detection and comprehensive logging.
 *
 * SECURITY NOTE: Development mode bypasses rate limiting for certain endpoints.
 * Ensure NODE_ENV is set to 'production' in production deployments.
 */

import { Request, Response, NextFunction } from "express";
import rateLimit, {
  MemoryStore,
  type RateLimitRequestHandler,
  type Store,
  type Options as RateLimitOptions,
  type ClientRateLimitInfo,
} from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import jwt from "jsonwebtoken";
import Redis from "ioredis";
import { config } from "../config/index.js";
import { getClientIP } from "../lib/ipDetection.js";
import { query } from "../lib/database.js";
import { logRateLimitEvent } from "../services/activityLogger.js";
import { recordRateLimitEvent } from "../services/rateLimitMetrics.js";
import {
  getRateLimitOverrideForUser,
  type RateLimitOverride,
} from "../services/rateLimitOverrideService.js";
import { getRateLimitOverrideForApiKey } from "../services/apiKeyRateLimitOverrideService.js";
import {
  getRateLimitOverrideForOrganization,
  type OrganizationRateLimitOverride,
} from "../services/organizationRateLimitOverrideService.js";
import type { AuthenticatedRequest } from "./auth.js";
import { AUTH_COOKIE_NAME } from "../lib/authCookies.js";

export type UserType = "anonymous" | "authenticated" | "admin";

let redisClient: Redis | null = null;
let redisReady = false;
let redisStoreUnavailableLogged = false;
/** After a hard connect failure, briefly stop creating RedisStore (avoids SCRIPT LOAD storms). */
let redisCooldownUntil = 0;

function redisUrlHasEmbeddedPassword(redisUrl: string): boolean {
  try {
    // redis://:pass@host and rediss://user:pass@host
    const parsed = new URL(redisUrl);
    return Boolean(parsed.password);
  } catch {
    return /:\/\/[^/]*:[^@/]+@/.test(redisUrl);
  }
}

function logRedisFallback(reason: unknown): void {
  if (redisStoreUnavailableLogged) return;
  redisStoreUnavailableLogged = true;
  const message =
    reason instanceof Error ? reason.message : String(reason ?? "unknown");
  console.error(
    "[RateLimit] Redis store unavailable, using in-memory fallback:",
    message,
  );
}

function getRedisClient(): Redis | null {
  if (redisClient) {
    return redisClient;
  }

  const redisUrl = (process.env.REDIS_URL || process.env.REDIS_URI || "").trim();
  if (!redisUrl) {
    return null;
  }

  try {
    const options: {
      maxRetriesPerRequest: number;
      enableReadyCheck: boolean;
      lazyConnect: boolean;
      connectTimeout: number;
      commandTimeout: number;
      retryStrategy: (times: number) => number | null;
      password?: string;
    } = {
      // Keep low so a dead Redis cannot hang requests; we fall back to memory.
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
      connectTimeout: 5000,
      commandTimeout: 3000,
      retryStrategy: (times: number) => {
        if (times > 3) {
          redisReady = false;
          // Stop reconnect spam; next ensureRedisConnected may create a new attempt later.
          return null;
        }
        return Math.min(times * 200, 2000);
      },
    };

    // Prefer credentials in REDIS_URL only. Passing both URL auth and
    // `password` can confuse ioredis when the URL was already fixed for Docker.
    if (
      !redisUrlHasEmbeddedPassword(redisUrl) &&
      process.env.REDIS_PASSWORD
    ) {
      options.password = process.env.REDIS_PASSWORD;
    }

    redisClient = new Redis(redisUrl, options);
    redisClient.on("error", (error) => {
      redisReady = false;
      logRedisFallback(error);
    });
    redisClient.on("ready", () => {
      redisReady = true;
      redisStoreUnavailableLogged = false;
      redisCooldownUntil = 0;
    });
    redisClient.on("end", () => {
      redisReady = false;
    });
    return redisClient;
  } catch (error) {
    logRedisFallback(error);
    return null;
  }
}

async function ensureRedisConnected(): Promise<Redis | null> {
  if (Date.now() < redisCooldownUntil) {
    return null;
  }

  const client = getRedisClient();
  if (!client) {
    return null;
  }

  if (redisReady && client.status === "ready") {
    return client;
  }

  try {
    // ioredis status: wait | connecting | connect | ready | close | end | reconnecting
    if (client.status === "wait" || client.status === "end") {
      await client.connect();
    }
    await client.ping();
    redisReady = true;
    redisStoreUnavailableLogged = false;
    return client;
  } catch (error) {
    redisReady = false;
    redisCooldownUntil = Date.now() + 15_000;
    logRedisFallback(error);
    return null;
  }
}

/**
 * Rate-limit store that prefers Redis but never crashes the process when Redis
 * is down (Uncloud cold start, brief outages). RedisStore is only constructed
 * after a successful PING — its constructor fires SCRIPT LOAD promises that
 * become unhandled rejections if Redis is unreachable at module load.
 */
function createDistributedStore(prefix: string): Store | undefined {
  const redisUrl = (process.env.REDIS_URL || process.env.REDIS_URI || "").trim();
  if (!redisUrl) {
    return undefined;
  }

  const memory = new MemoryStore();
  let redisStore: RedisStore | null = null;
  let windowMs = 60_000;

  const dropRedisStore = (): void => {
    redisStore = null;
    redisReady = false;
  };

  const getRedisBackedStore = async (): Promise<RedisStore | null> => {
    const client = await ensureRedisConnected();
    if (!client) {
      return null;
    }
    if (redisStore) {
      return redisStore;
    }
    try {
      redisStore = new RedisStore({
        prefix,
        sendCommand: (async (...args: string[]) => {
          const active = getRedisClient();
          if (!active || active.status !== "ready") {
            throw new Error("redis not ready");
          }
          const [command, ...rest] = args;
          return active.call(command, ...rest) as Promise<any>;
        }) as any,
      });
      redisStore.init({ windowMs } as RateLimitOptions);
      return redisStore;
    } catch (error) {
      dropRedisStore();
      logRedisFallback(error);
      return null;
    }
  };

  const store: Store = {
    init(options: RateLimitOptions) {
      windowMs = options.windowMs;
      memory.init(options);
    },
    async increment(key: string): Promise<ClientRateLimitInfo> {
      try {
        const remote = await getRedisBackedStore();
        if (remote) {
          return await remote.increment(key);
        }
      } catch (error) {
        dropRedisStore();
        redisCooldownUntil = Date.now() + 15_000;
        logRedisFallback(error);
      }
      return memory.increment(key);
    },
    async decrement(key: string): Promise<void> {
      try {
        const remote = await getRedisBackedStore();
        if (remote) {
          await remote.decrement(key);
          return;
        }
      } catch (error) {
        dropRedisStore();
        logRedisFallback(error);
      }
      await memory.decrement(key);
    },
    async resetKey(key: string): Promise<void> {
      try {
        const remote = await getRedisBackedStore();
        if (remote) {
          await remote.resetKey(key);
          return;
        }
      } catch (error) {
        dropRedisStore();
        logRedisFallback(error);
      }
      await memory.resetKey(key);
    },
  };

  return store;
}

/**
 * In-memory request counter for tracking actual request counts per key
 * This enables accurate utilization metrics in the rate limiting dashboard
 */
interface RequestCountEntry {
  count: number;
  windowStart: number;
  windowMs: number;
}

class RequestCounter {
  private counts: Map<string, RequestCountEntry> = new Map();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    // Clean up expired entries every minute
    this.cleanupInterval = setInterval(() => this.cleanup(), 60 * 1000);
    // unref() so the cleanup timer never holds the event loop open on its
    // own — graceful shutdown must not be blocked by this interval.
    this.cleanupInterval.unref();
  }

  /**
   * Increment and get the current count for a key
   */
  increment(key: string, windowMs: number): number {
    const now = Date.now();
    const entry = this.counts.get(key);

    if (!entry || now - entry.windowStart >= entry.windowMs) {
      // Start a new window
      this.counts.set(key, { count: 1, windowStart: now, windowMs });
      return 1;
    }

    // Increment existing window
    entry.count++;
    return entry.count;
  }

  /**
   * Get the current count for a key without incrementing
   */
  getCount(key: string): number {
    const now = Date.now();
    const entry = this.counts.get(key);

    if (!entry || now - entry.windowStart >= entry.windowMs) {
      return 0;
    }

    return entry.count;
  }

  /**
   * Clean up expired entries
   */
  private cleanup(): void {
    const now = Date.now();
    for (const [key, entry] of this.counts.entries()) {
      if (now - entry.windowStart >= entry.windowMs) {
        this.counts.delete(key);
      }
    }
  }

  /**
   * Stop the cleanup interval (for graceful shutdown)
   */
  destroy(): void {
    clearInterval(this.cleanupInterval);
  }
}

// Global request counter instance
const requestCounter = new RequestCounter();

export interface RateLimitResponse {
  error: string;
  retryAfter: number; // Seconds until reset
  limit: number; // Current limit
  remaining: number; // Requests remaining
  resetTime: number; // Unix timestamp
  userType: string; // User classification
  message?: string; // Additional guidance
}

/**
 * Determines user type based on JWT token and user role
 */
interface TokenPayload {
  userId?: string;
  role?: string;
  [key: string]: unknown;
}

function getTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers["authorization"];
  if (typeof authHeader === "string" && authHeader.length > 0) {
    const [scheme, token] = authHeader.split(" ");
    if (scheme?.toLowerCase() === "bearer" && token) {
      return token;
    }
  }

  const cookieToken = (req as Request & { cookies?: Record<string, string> }).cookies?.[AUTH_COOKIE_NAME];
  if (typeof cookieToken === "string" && cookieToken.length > 0) {
    return cookieToken;
  }

  const queryToken = req.query?.token;
  if (typeof queryToken === "string" && queryToken.length > 0) {
    return queryToken;
  }

  if (
    Array.isArray(queryToken) &&
    typeof queryToken[0] === "string" &&
    queryToken[0].length > 0
  ) {
    return queryToken[0];
  }

  return null;
}

function decodeToken(req: Request): TokenPayload | null {
  try {
    const token = getTokenFromRequest(req);
    if (!token) {
      return null;
    }
    return jwt.verify(token, config.JWT_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

export function getUserType(req: Request): UserType {
  const authenticatedUser = (req as AuthenticatedRequest).user;
  if (authenticatedUser?.id) {
    return authenticatedUser.role === "admin" ? "admin" : "authenticated";
  }

  const decoded = decodeToken(req);

  if (!decoded?.userId) {
    return "anonymous";
  }

  if (decoded.role === "admin") {
    return "admin";
  }

  return "authenticated";
}
/**
 * Determines if a request path is a dashboard endpoint that should receive higher rate limits
 * Dashboard endpoints support UI functionality and need high availability to prevent disruption
 *
 * @param path - The request path to check (e.g., '/api/auth/me')
 * @returns true if the path is a dashboard endpoint, false otherwise
 */
export function isDashboardEndpoint(path: string): boolean {
  const dashboardPatterns = [
    "/api/auth/me",
    "/api/auth/refresh",
    "/api/notifications/",
    "/api/health",
    "/api/admin/users/search",
    "/api/organizations",
    "/api/payments",
    "/api/vps",
    "/api/hosting",
    "/api/ssh-keys",
    "/api/support",
    "/api/billing",
    "/api/activities",
    "/api/admin",
    "/api/account",
    "/api/profile",
    "/api/settings",
    "/api/dashboard",
  ];

  return dashboardPatterns.some((pattern) => path.startsWith(pattern));
}

function getAuthenticatedUserId(req: Request): string | undefined {
  const authenticatedUser = (req as AuthenticatedRequest).user;
  if (authenticatedUser?.id) {
    return authenticatedUser.id;
  }

  const decoded = decodeToken(req);
  return decoded?.userId;
}

/**
 * Enhanced key generation using unified IP detection
 */
export function generateRateLimitKey(req: Request, userType: UserType): string {
  const ipResult = getClientIP(req, {
    trustProxy: Boolean(config.rateLimiting.trustProxy),
    enableLogging: false,
  });

  const clientIP = ipResult.ip;

  // For authenticated users, use only user ID (or api key ID) to prevent
  // IP-based fragmentation.
  if (userType !== "anonymous") {
    // API-key-authenticated requests get their own bucket per key, not one
    // shared bucket per user — otherwise every key on an account collapses
    // into the same rate-limit counter regardless of which key was used.
    // req.apiKeyId is set by authenticateApiKey, which now runs before this
    // middleware (see api/app.ts) so it is available here.
    const apiKeyId = (req as { apiKeyId?: string }).apiKeyId;
    if (apiKeyId) {
      return `${userType}:apikey:${apiKeyId}`;
    }

    const userId = getAuthenticatedUserId(req);
    if (userId) {
      return `${userType}:${userId}`; // Remove IP component for authenticated users
    }
  }

  // For anonymous users, use IP-based limiting
  return `${userType}:${clientIP}`;
}

interface LimitConfig {
  limit: number;
  windowMs: number;
}

function getBaseLimitConfig(userType: UserType): LimitConfig {
  const rateLimitConfig = config.rateLimiting;

  // Check if we're in development or test mode and apply MUCH higher limits.
  // Vitest shares this module-level in-memory state across many requests, so the
  // higher test limit keeps unrelated suites from tripping each other's counters.
  const isDevelopment =
    process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";

  // Admin users in development get completely unlimited access
  if (userType === "admin" && isDevelopment) {
    return {
      limit: 1000000, // Effectively unlimited - 1M requests per 15 minutes
      windowMs: 15 * 60 * 1000, // 15 minutes
    };
  }

  // Development mode multipliers - much more generous
  const developmentMultiplier = isDevelopment ? 100 : 1; // 100x higher limits in development

  switch (userType) {
    case "admin":
      return {
        limit: rateLimitConfig.adminMaxRequests * developmentMultiplier,
        windowMs: rateLimitConfig.adminWindowMs,
      };
    case "authenticated":
      return {
        limit: rateLimitConfig.authenticatedMaxRequests * developmentMultiplier,
        windowMs: rateLimitConfig.authenticatedWindowMs,
      };
    default:
      return {
        limit: rateLimitConfig.anonymousMaxRequests * developmentMultiplier,
        windowMs: rateLimitConfig.anonymousWindowMs,
      };
  }
}

interface OverrideLimiterEntry {
  limiter: RateLimitRequestHandler;
  limit: number;
  windowMs: number;
  reason: string | null;
}

const overrideLimiterCache = new Map<string, OverrideLimiterEntry>();

function buildOverrideLimiter(
  userType: UserType,
  override: RateLimitOverride,
  userId: string,
  endpointType: "dashboard" | "api" = "api",
): RateLimitRequestHandler {
  const handler = createCustomHandler(userType, {
    limit: override.maxRequests,
    windowMs: override.windowMs,
    reason: override.reason ?? null,
    overrideUserId: userId,
  });

  return rateLimit({
    windowMs: override.windowMs,
    max: override.maxRequests,
    keyGenerator: (req: Request) => {
      const baseKey = generateRateLimitKey(req, userType);
      return `${endpointType}:${baseKey}`;
    },
    handler,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
    skip: (req: Request) => req.method === "OPTIONS",
    store: createDistributedStore("rl:override:"),
  });
}

function getOverrideLimiter(
  userType: UserType,
  override: RateLimitOverride,
  userId: string,
  endpointType: "dashboard" | "api" = "api",
  // Distinguishes the cached limiter instance when the bucket is actually
  // keyed by API key (different keys on the same account can carry
  // different overrides, so they must not share a cached max/windowMs).
  // Defaults to userId for the plain user-override path.
  cacheKeyId: string = userId,
): RateLimitRequestHandler {
  const cacheKey = `${endpointType}:${userType}:${cacheKeyId}`;
  const cached = overrideLimiterCache.get(cacheKey);

  if (
    cached &&
    cached.limit === override.maxRequests &&
    cached.windowMs === override.windowMs &&
    cached.reason === (override.reason ?? null)
  ) {
    return cached.limiter;
  }

  const limiter = buildOverrideLimiter(
    userType,
    override,
    userId,
    endpointType,
  );
  overrideLimiterCache.set(cacheKey, {
    limiter,
    limit: override.maxRequests,
    windowMs: override.windowMs,
    reason: override.reason ?? null,
  });

  return limiter;
}

interface OrgOverrideLimiterEntry {
  limiter: RateLimitRequestHandler;
  limit: number;
  windowMs: number;
}

const orgOverrideLimiterCache = new Map<string, OrgOverrideLimiterEntry>();

/**
 * Org-level rate limit ceiling. Sibling of buildOverrideLimiter/getOverrideLimiter,
 * but keyed purely by organizationId (not per-user/per-key) — it throttles the
 * organization as a single unit, run as an *additional* check after the
 * user/key-level limiter already passed (see smartRateLimit below).
 */
function buildOrgOverrideLimiter(
  organizationId: string,
  override: OrganizationRateLimitOverride,
  endpointType: "dashboard" | "api" = "api",
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: override.windowMs,
    max: override.maxRequests,
    keyGenerator: () => `${endpointType}:org:${organizationId}`,
    handler: createCustomHandler("authenticated", {
      limit: override.maxRequests,
      windowMs: override.windowMs,
      reason: override.reason ? `Organization limit: ${override.reason}` : "Organization rate limit reached",
    }),
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
    skip: (req: Request) => req.method === "OPTIONS",
    store: createDistributedStore("rl:org-override:"),
  });
}

function getOrgOverrideLimiter(
  organizationId: string,
  override: OrganizationRateLimitOverride,
  endpointType: "dashboard" | "api" = "api",
): RateLimitRequestHandler {
  const cacheKey = `${endpointType}:${organizationId}`;
  const cached = orgOverrideLimiterCache.get(cacheKey);

  if (cached && cached.limit === override.maxRequests && cached.windowMs === override.windowMs) {
    return cached.limiter;
  }

  const limiter = buildOrgOverrideLimiter(organizationId, override, endpointType);
  orgOverrideLimiterCache.set(cacheKey, {
    limiter,
    limit: override.maxRequests,
    windowMs: override.windowMs,
  });
  return limiter;
}

// --- Organization resolution + ban gate ------------------------------------
//
// smartRateLimit needs the request's organization for two things: the
// org-level rate-limit ceiling above, and the org-ban early-exit check below.
// Resolving it costs one query per user (cached 30s) — cheap next to the
// per-user override lookup that already happens on this same path.

interface OrgLookupCacheEntry {
  organizationId: string | null;
  expiresAt: number;
}
const orgLookupCache = new Map<string, OrgLookupCacheEntry>();
const ORG_LOOKUP_CACHE_TTL_MS = 30 * 1000;
const ORG_LOOKUP_FAILURE_CACHE_TTL_MS = 3 * 1000;

/**
 * Resolve "the" organization for rate-limiting purposes. Prefers whatever is
 * already resolved on the request (free — set by authenticateApiKey, which
 * runs before this middleware; see api/app.ts) and only falls back to a
 * cached DB lookup for plain JWT/cookie sessions, where nothing upstream of
 * this middleware has resolved an organization yet.
 *
 * ponytail: picks the user's active org, else their single earliest
 * membership — a coarse "primary org" pick for defense-in-depth throttling/
 * ban enforcement, not the full header-org-aware resolution auth.ts uses for
 * billing-critical paths (resolveOrganizationIdForUser). A user who belongs
 * to multiple orgs may occasionally get evaluated against the "wrong" one of
 * their several orgs here — acceptable for this coarse gate; revisit if
 * multi-org customers become common enough for that to matter.
 */
async function resolveOrganizationIdForRateLimit(
  req: Request,
  userId: string | undefined,
): Promise<string | null> {
  const authReq = req as AuthenticatedRequest;
  const alreadyResolved = authReq.user?.organizationId ?? (req as { organizationId?: string }).organizationId;
  if (alreadyResolved) return alreadyResolved;

  if (!userId) return null;

  const cached = orgLookupCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.organizationId;
  }

  try {
    const { rows } = await query(
      `SELECT om.organization_id
       FROM organization_members om
       JOIN users u ON u.id = om.user_id
       WHERE om.user_id = $1
       ORDER BY (om.organization_id = u.active_organization_id) DESC, om.created_at ASC
       LIMIT 1`,
      [userId],
    );
    const organizationId: string | null = rows[0]?.organization_id ?? null;
    orgLookupCache.set(userId, { organizationId, expiresAt: Date.now() + ORG_LOOKUP_CACHE_TTL_MS });
    return organizationId;
  } catch (error) {
    console.error("Failed to resolve organization for rate limiting:", error);
    orgLookupCache.set(userId, { organizationId: null, expiresAt: Date.now() + ORG_LOOKUP_FAILURE_CACHE_TTL_MS });
    return null;
  }
}

interface OrgBanCacheEntry {
  banned: boolean;
  reason: string | null;
  expiresAt: number;
}
const orgBanCache = new Map<string, OrgBanCacheEntry>();
const ORG_BAN_CACHE_TTL_MS = 30 * 1000;
const ORG_BAN_FAILURE_CACHE_TTL_MS = 3 * 1000;

/**
 * Checks organizations.status = 'banned' (added by the Section 2 migration).
 * Fails open (not banned) on any DB error — including "column does not
 * exist" if that migration hasn't landed yet — so this never turns into a
 * hard 500 on every request.
 */
async function getOrganizationBanStatus(organizationId: string): Promise<{ banned: boolean; reason: string | null }> {
  const cached = orgBanCache.get(organizationId);
  if (cached && cached.expiresAt > Date.now()) {
    return { banned: cached.banned, reason: cached.reason };
  }

  try {
    const { rows } = await query(`SELECT status, status_reason FROM organizations WHERE id = $1`, [organizationId]);
    const banned = rows[0]?.status === "banned";
    const reason = rows[0]?.status_reason ?? null;
    orgBanCache.set(organizationId, { banned, reason, expiresAt: Date.now() + ORG_BAN_CACHE_TTL_MS });
    return { banned, reason };
  } catch (error) {
    console.error("Failed to resolve organization ban status:", error);
    orgBanCache.set(organizationId, { banned: false, reason: null, expiresAt: Date.now() + ORG_BAN_FAILURE_CACHE_TTL_MS });
    return { banned: false, reason: null };
  }
}

/**
 * Custom response handler with detailed headers and error messages
 */
interface HandlerOptions {
  limit?: number;
  windowMs?: number;
  reason?: string | null;
  overrideUserId?: string;
}

export function createCustomHandler(
  userType: UserType,
  options: HandlerOptions = {},
) {
  return async (req: Request, res: Response): Promise<void> => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    const baseConfig = getBaseLimitConfig(userType);
    const limit = options.limit ?? baseConfig.limit;
    const windowMs = options.windowMs ?? baseConfig.windowMs;
    const overrideReason = options.reason ?? null;

    const resetTime = Date.now() + windowMs;
    const retryAfter = Math.ceil(windowMs / 1000);
    const currentCount = limit + 1; // Exceeded, so at least limit + 1

    // Create detailed response with enhanced guidance
    const guidanceMessage =
      userType === "anonymous"
        ? "Consider creating an account for higher rate limits and better service access."
        : userType === "authenticated"
          ? "You have reached your request limit. Please wait before making additional requests."
          : "Admin rate limit reached. If this is unexpected, please check for automated processes.";

    const overrideSuffix = overrideReason
      ? ` Override granted: ${overrideReason}.`
      : options.overrideUserId
        ? " Override granted for this account."
        : "";

    const response: RateLimitResponse = {
      error: "Rate limit exceeded",
      retryAfter,
      limit,
      remaining: 0,
      resetTime,
      userType,
      message: `Too many requests. ${guidanceMessage}${overrideSuffix}`,
    };

    // Set standard rate limit headers
    res.set({
      "X-RateLimit-Limit": limit.toString(),
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": Math.ceil(resetTime / 1000).toString(),
      "Retry-After": retryAfter.toString(),
      "X-RateLimit-Policy": `${limit} requests per ${Math.ceil(windowMs / 60000)} minutes for ${userType} users`,
    });

    // Get user ID for logging
    let userId: string | undefined;
    let userEmail: string | undefined;
    let userName: string | undefined;
    try {
      const authReq = req as AuthenticatedRequest;
      userId = authReq.user?.id ?? getAuthenticatedUserId(req);
      userEmail = authReq.user?.email;
      userName = authReq.user?.name;
    } catch {
      userId = getAuthenticatedUserId(req);
    }

    if (!userId && options.overrideUserId) {
      userId = options.overrideUserId;
    }

    // Determine endpoint type for metrics
    const requestPath = req.originalUrl.split("?")[0];
    const isDashboard = isDashboardEndpoint(requestPath);
    const endpointType = isDashboard ? "dashboard" : "api";

    // Record metrics event for monitoring and analysis
    recordRateLimitEvent(
      req,
      userType,
      limit,
      currentCount,
      windowMs,
      resetTime,
      userId,
      endpointType,
      userEmail,
      userName,
    );

    // Log rate limit violation for monitoring using enhanced rate limit logging
    try {
      await logRateLimitEvent(
        {
          userId: userId ?? options.overrideUserId,
          organizationId: (req as AuthenticatedRequest).user?.organizationId,
          endpoint: req.path,
          userType,
          limit,
          windowMs,
          currentCount,
          resetTime,
          clientIP: ipResult.ip,
          userAgent: req.headers["user-agent"] as string,
        },
        req,
      );
    } catch (error) {
      console.error("Failed to log rate limit violation:", error);
    }

    res.status(429).json(response);
  };
}

/**
 * Creates a rate limiter for a specific user type and endpoint type
 * @param userType - The user type (anonymous, authenticated, admin)
 * @param endpointType - The endpoint type (dashboard or api) for separate rate limit buckets
 */
export function createRateLimiter(
  userType: UserType,
  endpointType: "dashboard" | "api" = "api",
): RateLimitRequestHandler {
  const { windowMs, limit } = getBaseLimitConfig(userType);

  // Apply 50x multiplier for dashboard endpoints
  const effectiveLimit = endpointType === "dashboard" ? limit * 50 : limit;

  return rateLimit({
    windowMs,
    max: effectiveLimit,
    keyGenerator: (req: Request) => {
      const baseKey = generateRateLimitKey(req, userType);
      return `${endpointType}:${baseKey}`;
    },
    handler: createCustomHandler(userType, { limit: effectiveLimit, windowMs }),
    standardHeaders: true,
    legacyHeaders: false,
    // Add current limit info to successful responses
    // Rate limit reached logging is handled in the custom handler
    // Never skip - we want to track all requests
    // Add rate limit headers to all responses
    skipSuccessfulRequests: false,
    skipFailedRequests: false,
    skip: (req: Request) => req.method === "OPTIONS",
    store: createDistributedStore(`rl:${endpointType}:${userType}:`),
  });
}

// Pre-create rate limiters for API endpoints (external API)
const anonymousLimiter = createRateLimiter("anonymous", "api");
const authenticatedLimiter = createRateLimiter("authenticated", "api");
const adminLimiter = createRateLimiter("admin", "api");

// Pre-create rate limiters for dashboard endpoints
const anonymousDashboardLimiter = createRateLimiter("anonymous", "dashboard");
const authenticatedDashboardLimiter = createRateLimiter(
  "authenticated",
  "dashboard",
);
const adminDashboardLimiter = createRateLimiter("admin", "dashboard");

/**
 * Smart rate limiting middleware that dynamically selects limits based on user type
 */
export async function smartRateLimit(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (req.method === "OPTIONS") {
      return next();
    }

    const requestPath = req.originalUrl.split("?")[0];

    // Liveness must never depend on Redis/DB. Docker HEALTHCHECK and Uncloud
    // readiness hit GET /api/health; skip rate limiting entirely for that path
    // in every environment (not only development).
    if (
      req.method === "GET" &&
      (requestPath === "/api/health" || requestPath === "/api/health/")
    ) {
      return next();
    }

    const userType = getUserType(req);

    (req as any).rateLimitUserType = userType;

    const authReq = req as AuthenticatedRequest;
    const authenticatedUserId = authReq.user?.id ?? getAuthenticatedUserId(req);
    const userEmail = authReq.user?.email;
    const userName = authReq.user?.name;
    const baseConfig = getBaseLimitConfig(userType);

    const isDashboard = isDashboardEndpoint(requestPath);
    const endpointType = isDashboard ? "dashboard" : "api";
    let effectiveLimit = isDashboard ? baseConfig.limit * 50 : baseConfig.limit;
    let effectiveWindowMs = baseConfig.windowMs;
    let limiter: RateLimitRequestHandler;

    // In development mode, bypass rate limiting for critical endpoints.
    // This check MUST run before the per-user override DB lookup below so that
    // a broken pg pool doesn't turn exempt endpoints (notably the SSE
    // /notifications/stream reconnect loop) into a per-request DB storm.
    // SECURITY: Only bypass if NODE_ENV is explicitly set to development
    const isDevelopment = process.env.NODE_ENV === "development";
    const exemptEndpoints = [
      "/api/notifications/",
      "/api/admin/users/search",
      "/api/health",
      "/api/auth/me",
    ];

    const isExemptEndpoint = exemptEndpoints.some((endpoint) =>
      requestPath.startsWith(endpoint),
    );

    // Determine endpoint type and generate rate limit key with prefix
    // This ensures dashboard and external API requests use separate rate limit buckets
    const baseKey = generateRateLimitKey(req, userType);
    const rateLimitKey = `${endpointType}:${baseKey}`;

    if (isDevelopment && isExemptEndpoint) {
      // SECURITY WARNING: Rate limiting bypassed in development
      // Log at warn level to make this visible in development logs
      console.warn(
        `[RateLimit:BYPASS:DEV] Endpoint ${requestPath} bypassed rate limiting in development mode. ` +
          `User: ${authenticatedUserId || "anonymous"}, Path: ${requestPath}`,
      );
      // Skip rate limiting entirely for critical endpoints in development
      // Still track the request for metrics visibility
      const currentCount = requestCounter.increment(
        rateLimitKey,
        15 * 60 * 1000,
      );
      recordRateLimitEvent(
        req,
        userType,
        999999, // Very high limit for tracking
        currentCount,
        15 * 60 * 1000,
        Date.now() + 15 * 60 * 1000,
        authenticatedUserId,
        endpointType,
        userEmail,
        userName,
      );
      return next();
    }

    // Resolved once and reused for both the org-ban early exit and the
    // org-level rate-limit ceiling below.
    const organizationId =
      authenticatedUserId && userType !== "anonymous"
        ? await resolveOrganizationIdForRateLimit(req, authenticatedUserId)
        : null;

    // Org-level ban: single early-exit check, before any rate-limit math.
    // organizations.status is added by the Section 2 migration — this fails
    // open (not banned) if that column doesn't exist yet.
    if (organizationId) {
      const banStatus = await getOrganizationBanStatus(organizationId);
      if (banStatus.banned) {
        res.status(403).json({
          error: "Organization suspended",
          code: "org_banned",
          reason: banStatus.reason,
          message: banStatus.reason
            ? `This organization has been suspended: ${banStatus.reason}`
            : "This organization has been suspended.",
        });
        return;
      }
    }

    // API-key requests check their own override first, falling back to the
    // user-level override when the key has none of its own.
    const apiKeyId = (req as { apiKeyId?: string }).apiKeyId;

    let override: RateLimitOverride | null = null;
    if (apiKeyId) {
      override = await getRateLimitOverrideForApiKey(apiKeyId);
      if (!override && authenticatedUserId) {
        override = await getRateLimitOverrideForUser(authenticatedUserId);
      }
    } else if (authenticatedUserId && userType !== "anonymous") {
      override = await getRateLimitOverrideForUser(authenticatedUserId);
    }

    if (override) {
      effectiveLimit = override.maxRequests;
      effectiveWindowMs = override.windowMs;
      limiter = getOverrideLimiter(
        userType,
        override,
        authenticatedUserId!,
        endpointType,
        apiKeyId ? `apikey:${apiKeyId}` : authenticatedUserId!,
      );
    } else {
      // Select the appropriate limiter based on endpoint type and user type
      if (isDashboard) {
        switch (userType) {
          case "admin":
            limiter = adminDashboardLimiter;
            break;
          case "authenticated":
            limiter = authenticatedDashboardLimiter;
            break;
          default:
            limiter = anonymousDashboardLimiter;
        }
      } else {
        switch (userType) {
          case "admin":
            limiter = adminLimiter;
            break;
          case "authenticated":
            limiter = authenticatedLimiter;
            break;
          default:
            limiter = anonymousLimiter;
        }
      }
    }

    // Increment and get actual request count for this key
    const currentCount = requestCounter.increment(
      rateLimitKey,
      effectiveWindowMs,
    );

    recordRateLimitEvent(
      req,
      userType,
      effectiveLimit,
      currentCount,
      effectiveWindowMs,
      Date.now() + effectiveWindowMs,
      authenticatedUserId,
      endpointType,
      userEmail,
      userName,
    );

    // Org-level override is an *additional* ceiling, not a replacement for
    // the user/key-level limiter above — both must allow the request. Only
    // resolved+applied when an admin has actually set one (no automatic
    // org-wide cap formula).
    const orgOverride = organizationId ? await getRateLimitOverrideForOrganization(organizationId) : null;

    if (orgOverride) {
      const orgLimiter = getOrgOverrideLimiter(organizationId!, orgOverride, endpointType);
      const chainToOrgLimiter: NextFunction = ((err?: any) => {
        if (err) {
          next(err);
          return;
        }
        orgLimiter(req, res, next);
      }) as NextFunction;
      limiter(req, res, chainToOrgLimiter);
      return;
    }

    // Fail open on store/limiter errors: rate limiting must not take down the
    // process (Docker/Uncloud health) or turn Redis blips into 500s.
    limiter(req, res, (err?: any) => {
      if (err) {
        console.error("Smart rate limiting store/handler failed:", err);
        return next();
      }
      return next();
    });
  } catch (error) {
    console.error("Smart rate limiting failed:", error);
    next();
  }
}

/**
 * Factory function for creating rate limiters with custom configuration
 */
export interface RateLimiterFactoryOptions {
  windowMs?: number;
  maxRequests?: number;
  userType?: UserType;
  skipSuccessfulRequests?: boolean;
  skipFailedRequests?: boolean;
}

export function createCustomRateLimiter(
  options: RateLimiterFactoryOptions = {},
): RateLimitRequestHandler {
  const {
    windowMs = config.rateLimiting.authenticatedWindowMs,
    maxRequests = config.rateLimiting.authenticatedMaxRequests,
    userType = "authenticated",
    skipSuccessfulRequests = false,
    skipFailedRequests = false,
  } = options;

  return rateLimit({
    windowMs,
    max: maxRequests,
    keyGenerator: (req: Request) => generateRateLimitKey(req, userType),
    handler: createCustomHandler(userType, { limit: maxRequests, windowMs }),
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    skipFailedRequests,
    skip: (req: Request) => req.method === "OPTIONS",
    store: createDistributedStore(`rl:custom:${userType}:`),
    // Rate limit reached logging is handled in the custom handler
  });
}

/**
 * Middleware to add rate limit information to response headers for all requests
 */
export async function addRateLimitHeaders(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userType = getUserType(req);
    const baseConfig = getBaseLimitConfig(userType);

    let limit = baseConfig.limit;
    let windowMs = baseConfig.windowMs;

    const authReq = req as AuthenticatedRequest;
    const authenticatedUserId = authReq.user?.id ?? getAuthenticatedUserId(req);

    // Skip the per-user override DB lookup for endpoints that bypass rate
    // limiting in development. This prevents a broken pg pool from being
    // hammered on every exempt request (notably the /notifications/stream SSE
    // reconnect loop), and the exemption list mirrors smartRateLimit.
    const requestPath = req.originalUrl.split("?")[0];
    const isDevelopment = process.env.NODE_ENV === "development";
    const exemptEndpoints = [
      "/api/notifications/",
      "/api/admin/users/search",
      "/api/health",
      "/api/auth/me",
    ];
    const isExemptEndpoint = exemptEndpoints.some((endpoint) =>
      requestPath.startsWith(endpoint),
    );

    if (
      authenticatedUserId &&
      userType !== "anonymous" &&
      !(isDevelopment && isExemptEndpoint)
    ) {
      const override = await getRateLimitOverrideForUser(authenticatedUserId);
      if (override) {
        limit = override.maxRequests;
        windowMs = override.windowMs;
      }
    }

    res.set({
      "X-RateLimit-User-Type": userType,
      "X-RateLimit-Policy": `${limit} requests per ${Math.ceil(windowMs / 60000)} minutes`,
    });
  } catch (error) {
    console.error("Failed to attach rate limit headers:", error);
  } finally {
    next();
  }
}

/**
 * Utility function to check if a request would be rate limited without actually applying the limit
 */
export async function checkRateLimit(req: Request): Promise<{
  allowed: boolean;
  userType: UserType;
  limit: number;
  remaining: number;
  resetTime: number;
}> {
  const userType = getUserType(req);
  const baseConfig = getBaseLimitConfig(userType);

  let windowMs = baseConfig.windowMs;
  let max = baseConfig.limit;

  const authReq = req as AuthenticatedRequest;
  const authenticatedUserId = authReq.user?.id ?? getAuthenticatedUserId(req);

  if (authenticatedUserId && userType !== "anonymous") {
    const override = await getRateLimitOverrideForUser(authenticatedUserId);
    if (override) {
      windowMs = override.windowMs;
      max = override.maxRequests;
    }
  }

  // This is a simplified check - in a real implementation, you'd check the actual store
  // For now, we'll return optimistic values
  return {
    allowed: true,
    userType,
    limit: max,
    remaining: max - 1,
    resetTime: Date.now() + windowMs,
  };
}

/**
 * Strict rate limiter for authentication endpoints
 * Provides much stricter limits for login and password reset endpoints
 * to prevent brute force attacks and credential stuffing
 */

/**
 * Login endpoint rate limiter
 * Limits: 5 attempts per IP address per 15 minutes (500 in development)
 * This works in conjunction with the brute force protection service
 *
 * In development mode:
 * - Limits are automatically multiplied by 100x for easier testing
 * - Can be completely disabled using RATE_LIMIT_LOGIN_SKIP_IN_DEV=true (default in dev)
 */
/**
 * Rate limiter for authenticated password-confirmation endpoints
 * (/verify-password, password change, 2FA disable). Keys by user id when
 * available so a session cannot hammer bcrypt as a password oracle.
 */
export const passwordVerifyRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? 10 * 100
      : 10,
  message: {
    error: "Too many password verification attempts",
    message:
      "You have made too many password verification attempts. Please try again later.",
    retryAfter: 900,
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.loginSkipInDevelopment
    );
  },
  keyGenerator: (req: Request) => {
    const userId = (req as Request & { user?: { id?: string } }).user?.id;
    if (userId) {
      return `password-verify:user:${userId}`;
    }
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `password-verify:ip:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });
    console.warn("Password verify rate limit exceeded:", {
      ip: ipResult.ip,
      userId: (req as Request & { user?: { id?: string } }).user?.id,
      path: req.path,
      timestamp: new Date().toISOString(),
    });
    res.status(429).json({
      error: "Too many password verification attempts",
      message:
        "You have made too many password verification attempts. Please try again later.",
      retryAfter: 900,
    });
  },
});

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes

  // 100x multiplier in development/test for easier testing
  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? 5 * 100 // 500 attempts in development/test
      : 5, // 5 attempts in production

  message: {
    error: "Too many login attempts",
    message:
      "You have made too many login attempts. Please try again later or reset your password if you have forgotten it.",
    retryAfter: 900, // 15 minutes in seconds
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  // Skip the limiter entirely in development/test if configured (default: true)
  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.loginSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    // Use IP address as the key for login attempts
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `login:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Login rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many login attempts",
      message:
        "You have made too many login attempts. Please try again later or reset your password if you have forgotten it.",
      retryAfter: 900,
    });
  },
  store: createDistributedStore("rl:login:"),
});

/**
 * Per-normalized-email login limiter. Complements the IP bucket so rotating
 * IPs cannot infinitely brute-force one account.
 */
export const loginEmailRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes — match loginRateLimiter

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? 5 * 100
      : 5,

  message: {
    error: "Too many login attempts",
    message:
      "You have made too many login attempts for this email. Please try again later or reset your password if you have forgotten it.",
    retryAfter: 900,
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.loginSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "unknown";
    return `login:email:${email}`;
  },
  handler: async (req: Request, res: Response) => {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "unknown";
    console.warn("Login email rate limit exceeded:", {
      email,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many login attempts",
      message:
        "You have made too many login attempts for this email. Please try again later or reset your password if you have forgotten it.",
      retryAfter: 900,
    });
  },
  store: createDistributedStore("rl:login-email:"),
});

/**
 * Password reset rate limiter
 * Limits: Configurable via RATE_LIMIT_PASSWORD_RESET_* env variables
 * Defaults: 3 attempts per IP address per hour
 * This prevents email flooding and enumeration attacks
 *
 * In development mode:
 * - Limits are automatically multiplied by 100x for easier testing
 * - Can be completely disabled using RATE_LIMIT_PASSWORD_RESET_SKIP_IN_DEV=true
 */
export const passwordResetRateLimiter = rateLimit({
  // Calculate window based on config
  windowMs: config.rateLimiting.passwordResetWindowMs,

  // Calculate max requests based on config and development/test mode
  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.passwordResetMaxRequests * 100 // 100x multiplier in development/test
      : config.rateLimiting.passwordResetMaxRequests,

  message: {
    error: "Too many password reset attempts",
    message:
      "You have made too many password reset requests. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.passwordResetWindowMs / 1000), // Convert to seconds
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  // Skip the limiter entirely in development/test if configured
  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.passwordResetSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    // Use IP address as the key for password reset attempts
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `password-reset:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Password reset rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
      maxRequests:
        config.NODE_ENV === "development" || config.NODE_ENV === "test"
          ? config.rateLimiting.passwordResetMaxRequests * 100
          : config.rateLimiting.passwordResetMaxRequests,
      windowMs: config.rateLimiting.passwordResetWindowMs,
    });

    res.status(429).json({
      error: "Too many password reset attempts",
      message:
        "You have made too many password reset requests. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.passwordResetWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:password-reset:"),
});

/**
 * Email verification rate limiter (verify endpoint).
 * Limits: configurable via RATE_LIMIT_EMAIL_VERIFY_* env variables.
 * Defaults: 5 attempts per IP per 15 minutes — matches the login limiter's
 * per-IP budget, making brute-force of the 10^8 codespace infeasible within
 * the 1-hour code lifetime.
 *
 * In development/test mode: 100x multiplier, skippable via the skip flag.
 */
export const emailVerifyRateLimiter = rateLimit({
  windowMs: config.rateLimiting.emailVerifyWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.emailVerifyMaxRequests * 100
      : config.rateLimiting.emailVerifyMaxRequests,

  message: {
    error: "Too many verification attempts",
    message:
      "You have made too many email verification attempts. Please try again later or request a new code.",
    retryAfter: Math.ceil(config.rateLimiting.emailVerifyWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.emailVerifySkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `email-verify:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Email verification rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many verification attempts",
      message:
        "You have made too many email verification attempts. Please try again later or request a new code.",
      retryAfter: Math.ceil(config.rateLimiting.emailVerifyWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:email-verify:"),
});

/**
 * Email verification resend rate limiter.
 * Limits: configurable via RATE_LIMIT_EMAIL_VERIFICATION_RESEND_* env variables.
 * Defaults: 3 requests per IP per hour — matches the password-reset request
 * limiter, preventing email flooding.
 */
export const emailVerificationResendRateLimiter = rateLimit({
  windowMs: config.rateLimiting.emailVerificationResendWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.emailVerificationResendMaxRequests * 100
      : config.rateLimiting.emailVerificationResendMaxRequests,

  message: {
    error: "Too many verification code requests",
    message:
      "You have requested too many verification codes. Please try again later.",
    retryAfter: Math.ceil(
      config.rateLimiting.emailVerificationResendWindowMs / 1000,
    ),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.emailVerificationResendSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `email-verify-resend:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Email verification resend rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many verification code requests",
      message:
        "You have requested too many verification codes. Please try again later.",
      retryAfter: Math.ceil(
        config.rateLimiting.emailVerificationResendWindowMs / 1000,
      ),
    });
  },
  store: createDistributedStore("rl:email-verify-resend:"),
});

/**
 * Contact form rate limiter.
 * Limits: Configurable via RATE_LIMIT_CONTACT_FORM_* env variables.
 * Defaults: 5 submissions per IP per hour. Prevents spam/abuse of the public
 * contact form (anonymous endpoint).
 *
 * In development/test mode: 100x multiplier, skippable via the skip flag.
 */
export const contactFormRateLimiter = rateLimit({
  windowMs: config.rateLimiting.contactFormWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.contactFormMaxRequests * 100
      : config.rateLimiting.contactFormMaxRequests,

  message: {
    error: "Too many contact form submissions",
    message:
      "You have submitted the contact form too many times. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.contactFormWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.contactFormSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `contact-form:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Contact form rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many contact form submissions",
      message:
        "You have submitted the contact form too many times. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.contactFormWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:contact-form:"),
});

/**
 * App Platform deploy webhook rate limiter.
 * Limits: Configurable via RATE_LIMIT_DEPLOY_WEBHOOK_* env variables.
 * Defaults: 20 requests per IP per minute. Token-authenticated public endpoint
 * called by customer CI systems — burst headroom, but bounds brute-force
 * attempts against the per-app deploy token.
 */
export const platformDeployWebhookRateLimiter = rateLimit({
  windowMs: config.rateLimiting.platformDeployWebhookWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.platformDeployWebhookMaxRequests * 100
      : config.rateLimiting.platformDeployWebhookMaxRequests,

  message: {
    error: "Too many deploy webhook requests",
    message:
      "Deploy webhook rate limit exceeded for your IP. Please try again later.",
    retryAfter: Math.ceil(
      config.rateLimiting.platformDeployWebhookWindowMs / 1000,
    ),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `platform-deploy-webhook:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Deploy webhook rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many deploy webhook requests",
      message:
        "Deploy webhook rate limit exceeded for your IP. Please try again later.",
      retryAfter: Math.ceil(
        config.rateLimiting.platformDeployWebhookWindowMs / 1000,
      ),
    });
  },
  store: createDistributedStore("rl:platform-deploy-webhook:"),
});

/**
 * PayRam payment webhook rate limiter.
 * Limits: Configurable via RATE_LIMIT_PAYRAM_WEBHOOK_* env variables.
 * Defaults: 120 requests per IP per 5 minutes. HMAC-authenticated public
 * endpoint called by the merchant's own PayRam server — confirmation-progress
 * deliveries fire repeatedly while deposits confirm, so generous burst
 * headroom, still bounded against signature brute-force.
 */
export const payramWebhookRateLimiter = rateLimit({
  windowMs: config.rateLimiting.payramWebhookWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.payramWebhookMaxRequests * 100
      : config.rateLimiting.payramWebhookMaxRequests,

  message: {
    error: "Too many PayRam webhook requests",
    message:
      "PayRam webhook rate limit exceeded for your IP. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.payramWebhookWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `payram-webhook:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("PayRam webhook rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many PayRam webhook requests",
      message:
        "PayRam webhook rate limit exceeded for your IP. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.payramWebhookWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:payram-webhook:"),
});

/**
 * Support AI chat rate limiter (public POST /api/support/chat).
 * Defaults: 15 requests per IP per hour. Multi-turn conversations need more
 * headroom than the contact form; still bounds anonymous abuse of Z.AI quota.
 *
 * In development/test mode: 100x multiplier, skippable via the skip flag.
 */
export const supportChatRateLimiter = rateLimit({
  windowMs: config.rateLimiting.supportChatWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.supportChatMaxRequests * 100
      : config.rateLimiting.supportChatMaxRequests,

  message: {
    error: "Too many support chat requests",
    message:
      "You have sent too many support chat messages. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.supportChatWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.supportChatSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `support-chat:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Support chat rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many support chat requests",
      message:
        "You have sent too many support chat messages. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.supportChatWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:support-chat:"),
});

/**
 * Support AI chat daily budget (public POST /api/support/chat).
 * Defaults: 50 requests per IP per 24h — caps sustained anonymous abuse even
 * when the hourly bucket is paced carefully.
 */
export const supportChatDailyRateLimiter = rateLimit({
  windowMs: config.rateLimiting.supportChatDailyWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.supportChatDailyMaxRequests * 100
      : config.rateLimiting.supportChatDailyMaxRequests,

  message: {
    error: "Too many support chat requests",
    message:
      "You have reached today's support chat limit. Please try again tomorrow.",
    retryAfter: Math.ceil(config.rateLimiting.supportChatDailyWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.supportChatSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `support-chat-daily:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Support chat daily rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many support chat requests",
      message:
        "You have reached today's support chat limit. Please try again tomorrow.",
      retryAfter: Math.ceil(config.rateLimiting.supportChatDailyWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:support-chat-daily:"),
});

/**
 * Registration rate limiter.
 * Limits: Configurable via RATE_LIMIT_REGISTER_* env variables.
 * Defaults: 5 registration attempts per IP per hour. Bulk-registration
 * abuse + FLP-quota protection. Paired with registerEmailRateLimiter.
 *
 * In development/test mode: 100x multiplier, skippable via the skip flag
 * (mirrors the login limiter's RATE_LIMIT_LOGIN_SKIP_IN_DEV pattern).
 */
export const registerRateLimiter = rateLimit({
  windowMs: config.rateLimiting.registerWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.registerMaxRequests * 100
      : config.rateLimiting.registerMaxRequests,

  message: {
    error: "Too many registration attempts",
    message:
      "You have made too many registration attempts from this IP. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.registerWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.registerSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `register:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: true,
    });

    console.warn("Registration rate limit exceeded:", {
      ip: ipResult.ip,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many registration attempts",
      message:
        "You have made too many registration attempts from this IP. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.registerWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:register:"),
});

/**
 * Per-normalized-email registration limiter. Complements the IP bucket so
 * rotating IPs cannot infinitely pollute accounts for one address.
 */
export const registerEmailRateLimiter = rateLimit({
  windowMs: config.rateLimiting.registerWindowMs,
  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.registerEmailMaxRequests * 100
      : config.rateLimiting.registerEmailMaxRequests,
  message: {
    error: "Too many registration attempts",
    message:
      "Too many registration attempts for this email. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.registerWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.registerSkipInDevelopment
    );
  },
  keyGenerator: (req: Request) => {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "unknown";
    return `register:email:${email}`;
  },
  handler: async (_req: Request, res: Response) => {
    res.status(429).json({
      error: "Too many registration attempts",
      message:
        "Too many registration attempts for this email. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.registerWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:register-email:"),
});

/**
 * Per-normalized-email limiter for forgot-password and resend-verification.
 * Uses the password-reset window (1h) and a dedicated max.
 */
export const authMailEmailRateLimiter = rateLimit({
  windowMs: config.rateLimiting.passwordResetWindowMs,
  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.authMailEmailMaxRequests * 100
      : config.rateLimiting.authMailEmailMaxRequests,
  message: {
    error: "Too many requests",
    message: "Too many email requests for this address. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.passwordResetWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,
  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.passwordResetSkipInDevelopment
    );
  },
  keyGenerator: (req: Request) => {
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "unknown";
    return `auth-mail:email:${email}`;
  },
  handler: async (_req: Request, res: Response) => {
    res.status(429).json({
      error: "Too many requests",
      message:
        "Too many email requests for this address. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.passwordResetWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:auth-mail-email:"),
});

/**
 * Dedicated rate limiter for ticket attachment uploads (authenticated
 * POST /api/support/tickets/:id/attachments). Stricter than the shared
 * support mutation bucket to bound disk usage from a single account.
 * Keyed by authenticated user id, falling back to IP.
 */
export const ticketAttachmentUploadRateLimiter = rateLimit({
  windowMs: config.rateLimiting.ticketAttachmentWindowMs,

  max:
    config.NODE_ENV === "development" || config.NODE_ENV === "test"
      ? config.rateLimiting.ticketAttachmentMaxRequests * 100
      : config.rateLimiting.ticketAttachmentMaxRequests,

  message: {
    error: "Too many attachment uploads",
    message: "You have uploaded too many attachments recently. Please try again later.",
    retryAfter: Math.ceil(config.rateLimiting.ticketAttachmentWindowMs / 1000),
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false,

  skip: (_req: Request) => {
    return (
      (config.NODE_ENV === "development" || config.NODE_ENV === "test") &&
      config.rateLimiting.ticketAttachmentSkipInDevelopment
    );
  },

  keyGenerator: (req: Request) => {
    const authenticatedUserId = getAuthenticatedUserId(req);
    if (authenticatedUserId) {
      return `ticket-attach-upload:user:${authenticatedUserId}`;
    }
    const ipResult = getClientIP(req, {
      trustProxy: Boolean(config.rateLimiting.trustProxy),
      enableLogging: false,
    });
    return `ticket-attach-upload:ip:${ipResult.ip}`;
  },
  handler: async (req: Request, res: Response) => {
    const authenticatedUserId = getAuthenticatedUserId(req);
    console.warn("Ticket attachment upload rate limit exceeded:", {
      userId: authenticatedUserId,
      userAgent: req.headers["user-agent"],
      path: req.path,
      timestamp: new Date().toISOString(),
    });

    res.status(429).json({
      error: "Too many attachment uploads",
      message: "You have uploaded too many attachments recently. Please try again later.",
      retryAfter: Math.ceil(config.rateLimiting.ticketAttachmentWindowMs / 1000),
    });
  },
  store: createDistributedStore("rl:ticket-attach-upload:"),
});

export const apiKeyMutationRateLimiter = createCustomRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  userType: "authenticated",
});

export const billingMutationRateLimiter = createCustomRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  userType: "authenticated",
});

export const adminMutationRateLimiter = createCustomRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 120,
  userType: "admin",
});

/** Stricter limit for revealing MAINTENANCE_CODE (admin password re-auth). */
export const maintenanceBypassCodeRevealRateLimiter = createCustomRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  userType: "admin",
});

// Production rate limit warning
if (process.env.NODE_ENV === "production") {
  const totalLimit =
    (config.rateLimiting.anonymousMaxRequests || 0) +
    (config.rateLimiting.authenticatedMaxRequests || 0) +
    (config.rateLimiting.adminMaxRequests || 0);
  if (totalLimit > 100000) {
    console.warn(
      "[Security Warning] Rate limits are effectively disabled in production (>100k total). Please review your configuration.",
    );
  }
}

/**
 * Gracefully tear down rate-limiting infrastructure on process shutdown.
 *
 * - Stops the in-memory `RequestCounter` cleanup interval so the Node event
 *   loop is not held open by background timers.
 * - Quits the (optional) Redis client if one was lazily created — we don't
 *   await it because `quit()` can wait for in-flight commands and the
 *   process is already shutting down; a fire-and-forget close is enough.
 *
 * Safe to call multiple times. Errors are swallowed (best-effort cleanup).
 */
let shutdownCalled = false;
export async function shutdownRateLimitInfrastructure(): Promise<void> {
  if (shutdownCalled) return;
  shutdownCalled = true;

  try {
    requestCounter.destroy();
  } catch (error) {
    console.warn("[rate-limit] RequestCounter destroy failed:", (error as Error).message);
  }

  if (redisClient) {
    try {
      // Best-effort: don't await — quit() may wait for in-flight commands
      // and the process is already on a shutdown path.
      redisClient.quit().catch(() => {
        // ignore — connection may already be closed
      });
    } catch {
      // ignore — defensive only
    }
  }
}
