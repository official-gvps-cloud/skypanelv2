/**
 * Authentication API routes
 * Handle user registration, login, token management, etc.
 */
import { Router, type Request, type Response } from "express";
import { body, validationResult } from "express-validator";
import crypto from "crypto";
import { AuthService, EmailNotVerifiedError } from "../services/authService.js";
import { authenticateToken, optionalAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { logActivity } from "../services/activityLogger.js";
import { query } from "../lib/database.js";
import { mergeNotificationPreferences } from "../services/userNotificationPreferences.js";
import {
  DISPLAY_CURRENCY_CODES,
  isDisplayCurrency,
  normalizeDisplayCurrency,
} from "../services/currencyRateService.js";
import { bruteForceProtectionService } from "../services/bruteForceProtectionService.js";
import { tokenBlacklistService } from "../services/tokenBlacklistService.js";
import {
  createSession,
  listSessions,
  revokeSession,
  revokeAllOtherSessions,
  touchSession,
  SessionNotFoundError,
  CannotRevokeCurrentSessionError,
} from "../services/sessionService.js";
import { getClientIP } from "../lib/ipDetection.js";
import { recordIpEvent } from "../services/ipLedgerService.js";
import {
  apiKeyMutationRateLimiter,
  emailVerificationResendRateLimiter,
  emailVerifyRateLimiter,
  loginRateLimiter,
  loginEmailRateLimiter,
  passwordResetRateLimiter,
  registerRateLimiter,
  registerEmailRateLimiter,
  authMailEmailRateLimiter,
  passwordVerifyRateLimiter,
} from "../middleware/rateLimiting.js";
import { generateApiKey, hashApiKey } from "../lib/secureRandom.js";
import { toSafeErrorMessage, sendSafeErrorResponse } from "../lib/errorHandling.js";
import { config } from "../config/index.js";
import { FraudLabsProService } from "../services/fraudLabsProService.js";
import { riskCategoryFromResult } from "../services/fraudIpDecisionService.js";
import { getPlatformSetting } from "../services/platformSettingsService.js";
import {
  decorateUserWithSecurityParity,
  getSecurityParityFlags,
  getSecurityParitySettings,
  isTwoFactorRequiredForRole,
} from "../services/securityParityService.js";
import { EmailQualityError } from "../lib/emailQuality.js";
import {
  AUTH_COOKIE_NAME,
  LEGACY_AUTH_COOKIE_NAME,
  LEGACY_CSRF_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  getAuthCookieOptions,
  getAuthClearCookieOptions,
  getCsrfCookieOptions,
} from "../lib/authCookies.js";
import jwt from "jsonwebtoken";

const router = Router();

/** CLI / bearer clients opt in to receiving the JWT in JSON. Browsers omit this. */
function wantsBearerToken(req: Request): boolean {
  return req.get("X-Auth-Transport") === "bearer";
}

/**
 * Derive impersonation UI flags from a JWT without exposing the raw token.
 * Uses verify when possible; falls back to decode for already-authenticated paths.
 */
function impersonationFlagsFromToken(token: string | undefined): {
  impersonating: boolean;
  impersonationExpiresAt?: string;
} {
  if (!token) {
    return { impersonating: false };
  }

  try {
    let payload: jwt.JwtPayload | null = null;
    try {
      payload = jwt.verify(token, config.JWT_SECRET) as jwt.JwtPayload;
    } catch {
      const decoded = jwt.decode(token);
      payload =
        decoded && typeof decoded === "object"
          ? (decoded as jwt.JwtPayload)
          : null;
    }

    if (!payload) {
      return { impersonating: false };
    }

    const impersonating = Boolean(
      payload.isImpersonating && payload.originalAdminId,
    );
    if (!impersonating) {
      return { impersonating: false };
    }

    if (typeof payload.exp === "number") {
      return {
        impersonating: true,
        impersonationExpiresAt: new Date(payload.exp * 1000).toISOString(),
      };
    }

    return { impersonating: true };
  } catch {
    return { impersonating: false };
  }
}

/** Cookie is always set by the caller; JSON includes `token` only for bearer clients. */
function sessionAuthBody(
  req: Request,
  token: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const flags = impersonationFlagsFromToken(token);
  const body: Record<string, unknown> = {
    ...extra,
    impersonating: flags.impersonating,
  };
  if (flags.impersonating && flags.impersonationExpiresAt) {
    body.impersonationExpiresAt = flags.impersonationExpiresAt;
  }
  if (wantsBearerToken(req)) {
    body.token = token;
  }
  return body;
}

function constantTimeCompare(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, "utf8");
    const bufB = Buffer.from(b, "utf8");
    if (bufA.length !== bufB.length) {
      // Prevent timing attack on length: still do a comparison against a dummy
      crypto.timingSafeEqual(bufA, bufA);
      return false;
    }
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * User Registration
 * POST /api/auth/register
 */
router.post(
  "/register",
  registerRateLimiter,
  registerEmailRateLimiter,
  [
    body("email").isEmail().normalizeEmail({ gmail_remove_dots: false }),
    body("password")
      .isLength({ min: 8 })
      .withMessage("Password must be at least 8 characters")
      .matches(/[A-Z]/)
      .withMessage("Password must contain at least one uppercase letter")
      .matches(/[a-z]/)
      .withMessage("Password must contain at least one lowercase letter")
      .matches(/[0-9]/)
      .withMessage("Password must contain at least one digit")
      .matches(/[^a-zA-Z0-9]/)
      .withMessage("Password must contain at least one special character"),
    body("firstName")
      .trim()
      .isLength({ min: 1 })
      .withMessage("First name is required"),
    body("lastName")
      .trim()
      .isLength({ min: 1 })
      .withMessage("Last name is required"),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { email, password, firstName, lastName } = req.body;

      // Check if registrations are disabled
      const regSetting = await getPlatformSetting("registration_disabled");
      if (regSetting?.enabled === true) {
        res.status(400).json({ error: "Registration is currently disabled." });
        return;
      }

      // FraudLabsPro screening on registration
      const clientIP = getClientIP(req);
      const fraudResult = await FraudLabsProService.screenRegistration(clientIP.ip, email);
      if (fraudResult.action === 'blocked') {
        void logActivity({
          userId: null,
          eventType: 'fraud.blocked',
          entityType: 'security',
          entityId: clientIP.ip || undefined,
          message: `Registration fraud-blocked: ${fraudResult.reason || 'security concern'} (IP ${clientIP.ip || 'unknown'})`,
          status: 'warning',
          metadata: {
            ip: clientIP.ip || null,
            email,
            reason: fraudResult.reason || null,
            checkId: fraudResult.checkId || null,
            risk_category: riskCategoryFromResult(fraudResult, 'registration'),
          },
        }).catch((err) => {
          console.warn('Failed to log fraud.blocked activity event:', err);
        });

        res.status(403).json({
          error: 'Registration blocked',
          code: 'fraud_blocked',
          reason: fraudResult.reason || 'Your registration was blocked due to security concerns.',
          message: fraudResult.reason || 'Your registration was blocked due to security concerns.',
        });
        return;
      }

      const result = await AuthService.register({
        email,
        password,
        firstName,
        lastName,
        clientIp: clientIP.ip,
        userAgent: req.headers['user-agent'] || null,
      });

      // No auth cookie is set here: the account is pending email verification.
      // The /verify-email endpoint sets the cookie once the 8-digit code is
      // confirmed. This blocks fake-email signups from ever getting a session.
      res.status(201).json(result);
    } catch (error: any) {
      console.error("Registration error:", error);
      if (error instanceof EmailQualityError) {
        res.status(400).json({ error: error.message, code: error.code });
        return;
      }
      res.status(400).json({ error: toSafeErrorMessage(error, "Registration failed") });
    }
  },
);

/**
 * User Login
 * POST /api/auth/login
 */
router.post(
  "/login",
  loginRateLimiter, // Per-IP login bucket
  loginEmailRateLimiter, // Per-email bucket (complements IP limiter)
  [
    body("email").isEmail().normalizeEmail({ gmail_remove_dots: false }),
    body("password").notEmpty().withMessage("Password is required"),
    body("code").optional().isString().trim(),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { email, password, code } = req.body;

      // Get client IP for brute force tracking
      const ipResult = getClientIP(req, {
        trustProxy: true, // Always trust proxy for security middleware
        enableLogging: false,
      });
      const clientIP = ipResult.ip;

      // Check if IP or email is locked out due to failed attempts
      const lockoutCheck = await bruteForceProtectionService.isLockedOut(clientIP, email);
      if (lockoutCheck.locked) {
        console.warn('Login blocked due to brute force lockout:', {
          ip: clientIP,
          email: email.toLowerCase(),
          reason: lockoutCheck.reason,
          retryAfter: lockoutCheck.retryAfter
        });

        res.status(429).json({
          error: 'Account temporarily locked',
          message: lockoutCheck.reason,
          retryAfter: lockoutCheck.retryAfter
        });
        return;
      }

      // NOTE: FraudLabsPro screening is NOT run on login. Users are screened
      // once at registration; if rejected, their IP is permanently source-blocked
      // and the fraudGate middleware rejects every subsequent request (including
      // this login) before it reaches route logic. So re-screening on login
      // would be redundant and would double-spend the FraudLabsPro API budget.
      // Payment screening runs separately in the /payments routes.

      try {
        const result = await AuthService.login({ email, password, code });

        if ("require2fa" in result && result.require2fa) {
          res.json({ require2fa: true });
          return;
        }

        // unexpected case or type narrowing
        if (!("user" in result) || !("token" in result)) {
          throw new Error("Unexpected login response");
        }

        const loginResult = result as { user: any; token: string; jti: string };

        // Check account status (admins are never suspended)
        if (loginResult.user?.role !== 'admin') {
          const statusResult = await query(
            'SELECT status FROM users WHERE id = $1',
            [loginResult.user.id]
          );
          const userStatus = statusResult.rows[0]?.status;
          if (userStatus && userStatus !== 'active') {
            res.status(403).json({
              error: 'Account suspended',
              message: 'Your account has been suspended. Please contact support.',
            });
            return;
          }
        }

        // Credentials verified — reset brute-force counters before maintenance gating
        // so valid users are not locked out by repeated maintenance/bypass 403s.
        await bruteForceProtectionService.resetAttempts(clientIP, email);

        // Check maintenance mode
        const maintenanceSetting = await getPlatformSetting("maintenance_mode");
        if (maintenanceSetting?.enabled === true) {
          const isAdmin = loginResult.user?.role === "admin";
          if (!isAdmin) {
            res.status(403).json({
              error: "Site is under maintenance. Admin access only.",
            });
            return;
          }

          // Admin requires bypass code during maintenance (only if one is configured).
          // A rotated code (platform_settings) takes precedence over the env var,
          // which only seeds the very first code before any admin rotates it.
          const providedCode = req.body.maintenanceCode;
          const bypassSetting = await getPlatformSetting("maintenance_bypass_code");
          const storedCode =
            typeof bypassSetting?.code === "string" ? bypassSetting.code : null;
          const expectedCode = storedCode || config.MAINTENANCE_CODE;
          if (expectedCode && (!providedCode || !constantTimeCompare(providedCode, expectedCode))) {
            res.status(403).json({
              error: "Admin bypass code required.",
            });
            return;
          }
        }

        const parityFlags = await getSecurityParityFlags({
          role: loginResult.user.role,
          twoFactorEnabled: loginResult.user.twoFactorEnabled,
          clientIp: clientIP,
        });
        if (parityFlags.adminIpDenied) {
          res.status(403).json({
            error: "Admin access is restricted to the configured IP allowlist.",
            code: "ADMIN_IP_DENIED",
            message: "Admin access is restricted to the configured IP allowlist.",
          });
          return;
        }

        // Log successful login
        try {
          await logActivity(
            {
              userId: loginResult.user.id,
              eventType: "auth.login",
              entityType: "user",
              entityId: loginResult.user.id,
              message: `User ${loginResult.user.email} logged in`,
              status: "success",
              metadata: {
                email,
                ip: clientIP
              },
            },
            req,
          );
        } catch (logError) {
          console.error('Failed to log login activity:', logError);
        }

        // Record this login as a remotely-revocable session (non-fatal on failure).
        await createSession({
          jti: loginResult.jti,
          userId: loginResult.user.id,
          ipAddress: clientIP,
          userAgent: req.headers['user-agent'] || null,
          token: loginResult.token,
        });
        await recordIpEvent({
          userId: loginResult.user.id,
          event: 'login',
          ip: clientIP,
          userAgent: req.headers['user-agent'] || null,
          source: 'auth',
        });

        const decoratedUser = {
          ...loginResult.user,
          twoFactorEnrollmentRequired: parityFlags.twoFactorEnrollmentRequired,
          twoFactorPolicyRequired: parityFlags.twoFactorPolicyRequired,
          adminIpDenied: false,
        };

        res.cookie(AUTH_COOKIE_NAME, loginResult.token, getAuthCookieOptions());
        res.json(
          sessionAuthBody(req, loginResult.token, {
            message: "Login successful",
            user: decoratedUser,
          }),
        );
      } catch (loginError: any) {
        // Email-not-verified is a distinct flow, not a credential failure:
        // redirect the user to the verification page. Do NOT track it as a
        // brute-force attempt (no password was checked).
        if (loginError instanceof EmailNotVerifiedError) {
          res.status(403).json({
            error: 'Email not verified',
            code: 'email_not_verified',
            email: loginError.email,
            message: 'Please verify your email address before logging in.',
          });
          return;
        }

        // Track failed attempt for brute force protection
        await bruteForceProtectionService.trackFailedAttempt(clientIP, email);

        // Don't reveal whether email exists (security best practice)
        const errorMessage = loginError.message.includes('Invalid email or password')
          ? 'Invalid email or password'
          : loginError.message;

        res.status(401).json({ error: errorMessage });
      }
    } catch (error: any) {
      console.error("Login error:", error);
      res.status(500).json({ error: "An unexpected error occurred during login" });
    }
  },
);

router.post(
  "/verify-password",
  authenticateToken,
  passwordVerifyRateLimiter,
  [body("password").isString().notEmpty().withMessage("Password is required")],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }

      const { password, totpCode, twoFactorCode } = req.body as {
        password: string;
        totpCode?: string;
        twoFactorCode?: string;
      };
      const isValid = await AuthService.verifyPassword(req.user.id, password);

      if (!isValid) {
        res.status(401).json({ error: "Incorrect password" });
        return;
      }

      try {
        await AuthService.verifyTwoFactorCode(
          req.user.id,
          totpCode ?? twoFactorCode ?? "",
        );
      } catch (totpError: unknown) {
        const message =
          totpError instanceof Error
            ? totpError.message
            : "Two-factor authentication verification failed";
        res.status(401).json({ error: message });
        return;
      }

      res.json({ success: true });
    } catch (error: unknown) {
      console.error("Password verification error:", error);
      res.status(500).json({ error: "Failed to verify password" });
    }
  },
);

/**
 * User Logout
 * POST /api/auth/logout
 */
router.post(
  "/logout",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (req.user) {
        // Extract token from Authorization header or cookie
        let token: string | null = null;

        const authHeader = req.headers['authorization'];
        if (authHeader) {
          const parts = authHeader.split(' ');
          if (parts.length === 2 && parts[0] === 'Bearer') {
            token = parts[1];
          }
        }

        // Fallback to cookie
        if (!token && req.cookies && req.cookies[AUTH_COOKIE_NAME]) {
          token = req.cookies[AUTH_COOKIE_NAME];
        }

        // Blacklist the token to prevent reuse. If blacklisting fails, do NOT
        // clear the cookie or claim success — otherwise the JWT remains usable.
        if (token) {
          await tokenBlacklistService.add(token, req.user.id);
          console.log('Token blacklisted on logout:', {
            userId: req.user.id,
            email: req.user.email
          });
        }

        // Log logout activity
        try {
          await logActivity(
            {
              userId: req.user.id,
              eventType: "auth.logout",
              entityType: "user",
              entityId: req.user.id,
              message: `User ${req.user.email} logged out`,
              status: "success",
            },
            req as any,
          );
        } catch (logError) {
          console.error('Failed to log logout activity:', logError);
        }
      }
      const clearOpts = getAuthClearCookieOptions();
      res.clearCookie(AUTH_COOKIE_NAME, clearOpts);
      // Drop pre-rename cookies if still present (localhost jar / old sessions).
      res.clearCookie(LEGACY_AUTH_COOKIE_NAME, clearOpts);
      // CSRF cookies are non-HttpOnly; clear both names with matching path/sameSite.
      const csrfClear = { ...getCsrfCookieOptions(0), maxAge: undefined };
      res.clearCookie(CSRF_COOKIE_NAME, csrfClear);
      res.clearCookie(LEGACY_CSRF_COOKIE_NAME, csrfClear);
      res.json({ message: "Logout successful" });
    } catch (error: any) {
      console.error("Logout error:", error);
      res.status(500).json({ error: "Logout failed" });
    }
  },
);

/**
 * Verify Email
 * POST /api/auth/verify-email
 */
router.post(
  "/verify-email",
  emailVerifyRateLimiter,
  [
    body("email").isEmail().normalizeEmail({ gmail_remove_dots: false }).withMessage("Valid email is required"),
    body("token").trim().matches(/^\d{8}$/).withMessage("Verification code must be exactly 8 digits"),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { email, token } = req.body;
      const result = await AuthService.verifyEmail(email, token);

      // Verification completes signup — record this login as a revocable
      // session (non-fatal on failure).
      const verifyIp = getClientIP(req, { trustProxy: true, enableLogging: false }).ip;
      await createSession({
        jti: result.jti,
        userId: result.user.id,
        ipAddress: verifyIp,
        userAgent: req.headers['user-agent'] || null,
        token: result.token,
      });
      await recordIpEvent({
        userId: result.user.id,
        event: 'verify_email',
        ip: verifyIp,
        userAgent: req.headers['user-agent'] || null,
        source: 'auth',
      });

      // Verification completes signup — issue the session now.
      const decoratedUser = await decorateUserWithSecurityParity(result.user, req);
      res.cookie(AUTH_COOKIE_NAME, result.token, getAuthCookieOptions());
      res.json(
        sessionAuthBody(req, result.token, {
          message: "Email verified successfully",
          user: decoratedUser,
        }),
      );
    } catch (error: any) {
      console.error("Email verification error:", error);
      res.status(400).json({ error: toSafeErrorMessage(error, "Email verification failed") });
    }
  },
);

/**
 * Resend Email Verification Code
 * POST /api/auth/resend-verification
 */
router.post(
  "/resend-verification",
  emailVerificationResendRateLimiter,
  authMailEmailRateLimiter,
  [body("email").isEmail().normalizeEmail({ gmail_remove_dots: false })],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { email } = req.body;
      const result = await AuthService.resendEmailVerification(email);

      res.json(result);
    } catch (error: any) {
      console.error("Resend verification error:", error);
      // Return a generic message to avoid leaking account state.
      res.json({
        message: "If the account exists and is unverified, a new verification code has been sent.",
      });
    }
  },
);

/**
 * Request Password Reset
 * POST /api/auth/forgot-password
 */
router.post(
  "/forgot-password",
  passwordResetRateLimiter, // Apply stricter rate limiting
  authMailEmailRateLimiter,
  [body("email").isEmail().normalizeEmail({ gmail_remove_dots: false })],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { email } = req.body;

      // Get client IP for security logging
      const ipResult = getClientIP(req, {
        trustProxy: true,
        enableLogging: false,
      });
      const clientIP = ipResult.ip;

      // Log password reset request for security monitoring
      console.info('Password reset requested:', {
        email: email.toLowerCase(),
        ip: clientIP,
        userAgent: req.headers['user-agent'],
        timestamp: new Date().toISOString()
      });

      await AuthService.requestPasswordReset(email);

      // Always return the same message regardless of whether email exists
      // This prevents email enumeration attacks
      res.json({
        message: "If an account exists with this email address, a password reset link has been sent."
      });
    } catch (error: any) {
      console.error("Password reset request error:", error);
      // Don't reveal specific errors to prevent enumeration
      res.status(500).json({
        error: "Failed to process password reset request",
        message: "An error occurred while processing your request. Please try again later."
      });
    }
  },
);

/**
 * Reset Password
 * POST /api/auth/reset-password
 */
router.post(
  "/reset-password",
  passwordResetRateLimiter, // Apply stricter rate limiting (3/IP/hour by default)
  [
    body("email")
      .isEmail()
      .normalizeEmail({ gmail_remove_dots: false })
      .withMessage("Valid email is required"),
    body("token")
      .trim()
      .matches(/^\d{8}$/)
      .withMessage("Reset code must be exactly 8 digits"),
    body("password")
      .isLength({ min: 8 })
      .withMessage("Password must be at least 8 characters")
      .matches(/[A-Z]/)
      .withMessage("Password must contain at least one uppercase letter")
      .matches(/[a-z]/)
      .withMessage("Password must contain at least one lowercase letter")
      .matches(/[0-9]/)
      .withMessage("Password must contain at least one digit")
      .matches(/[^a-zA-Z0-9]/)
      .withMessage("Password must contain at least one special character"),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      const { email, token, password } = req.body;
      const result = await AuthService.resetPassword(email, token, password);

      res.json(result);
    } catch (error: any) {
      console.error("Password reset error:", error);
      res.status(400).json({ error: toSafeErrorMessage(error, "Password reset failed") });
    }
  },
);

/**
 * Refresh Token
 * POST /api/auth/refresh
 */
router.post(
  "/refresh",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const refreshOptions = req.auth?.isImpersonating
        ? {
            isImpersonating: true,
            originalAdminId: req.auth.originalAdminId,
            exp: req.auth.exp,
            jti: req.auth?.jti,
          }
        : { jti: req.auth?.jti };
      const result = await AuthService.refreshToken(req.user.id, refreshOptions);
      await touchSession(result.jti);
      const decoratedUser = await decorateUserWithSecurityParity(result.user, req);
      res.cookie(AUTH_COOKIE_NAME, result.token, getAuthCookieOptions());
      res.json(
        sessionAuthBody(req, result.token, {
          user: decoratedUser,
          jti: result.jti,
        }),
      );
    } catch (error: any) {
      console.error("Token refresh error:", error);
      res.status(401).json({ error: toSafeErrorMessage(error, "Token refresh failed") });
    }
  },
);

/**
 * Get Current User
 * GET /api/auth/me
 *
 * Uses optionalAuth so anonymous visitors get a clean 200 { user: null } response
 * instead of a 401 (which browsers log to the console as a network error on
 * every cold page load). Authenticated users (cookie, Bearer, or X-API-Key)
 * still receive their full user object and a refreshed token.
 */
router.get(
  "/me",
  optionalAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(200).json({ user: null });
        return;
      }

      // Rotate the session cookie. Bearer clients that send X-Auth-Transport
      // also receive the JWT in JSON; browsers rely on the HttpOnly cookie only.
      const refreshOptions = req.auth?.isImpersonating
        ? {
            isImpersonating: true,
            originalAdminId: req.auth.originalAdminId,
            exp: req.auth.exp,
            jti: req.auth?.jti,
          }
        : { jti: req.auth?.jti };
      const result = await AuthService.refreshToken(req.user.id, refreshOptions);
      await touchSession(result.jti);
      const decoratedUser = await decorateUserWithSecurityParity(result.user, req);
      res.cookie(AUTH_COOKIE_NAME, result.token, getAuthCookieOptions());
      res.json(sessionAuthBody(req, result.token, { user: decoratedUser }));
    } catch (error: any) {
      console.error("Get user error:", error);
      res.status(500).json({ error: "Failed to get user information" });
    }
  },
);

/**
 * List active sessions (devices) for the current user
 * GET /api/auth/sessions
 *
 * Each session is marked `isCurrent` when its id matches the caller's JWT jti.
 */
router.get(
  "/sessions",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }
      const sessions = await listSessions(req.user.id);
      res.json({
        sessions: sessions.map((s) => ({
          ...s,
          isCurrent: Boolean(req.auth?.jti) && s.id === req.auth?.jti,
        })),
      });
    } catch (error: any) {
      console.error("List sessions error:", error);
      res.status(500).json({ error: "Failed to list sessions" });
    }
  },
);

/**
 * Revoke a single session (log out one other device)
 * DELETE /api/auth/sessions/:id
 *
 * The current session cannot be revoked here (use /logout) — returns 400.
 */
router.delete(
  "/sessions/:id",
  authenticateToken,
  apiKeyMutationRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }
      await revokeSession(req.user.id, req.params.id, req.auth?.jti);
      try {
        await logActivity(
          {
            userId: req.user.id,
            eventType: "auth.session_revoked",
            entityType: "user",
            entityId: req.user.id,
            message: `User ${req.user.email} revoked a session`,
            status: "success",
          },
          req,
        );
      } catch (logError) {
        console.error("Failed to log session_revoked activity:", logError);
      }
      res.json({ message: "Session revoked" });
    } catch (error: any) {
      if (error instanceof CannotRevokeCurrentSessionError) {
        res.status(400).json({ error: error.message, code: "cannot_revoke_current" });
        return;
      }
      if (error instanceof SessionNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      console.error("Revoke session error:", error);
      res.status(500).json({ error: "Failed to revoke session" });
    }
  },
);

/**
 * Revoke all other sessions (log out every other device)
 * DELETE /api/auth/sessions
 */
router.delete(
  "/sessions",
  authenticateToken,
  apiKeyMutationRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }
      const revokedCount = await revokeAllOtherSessions(req.user.id, req.auth?.jti);
      try {
        await logActivity(
          {
            userId: req.user.id,
            eventType: "auth.session_revoked",
            entityType: "user",
            entityId: req.user.id,
            message: `User ${req.user.email} revoked ${revokedCount} session(s)`,
            status: "success",
            metadata: { revokedCount, bulk: true },
          },
          req,
        );
      } catch (logError) {
        console.error("Failed to log session_revoked activity:", logError);
      }
      res.json({ message: "Other sessions revoked", revokedCount });
    } catch (error: any) {
      console.error("Revoke all sessions error:", error);
      res.status(500).json({ error: "Failed to revoke sessions" });
    }
  },
);

/**
 * Update Current User Profile (extended)
 * PUT /api/auth/profile
 */
router.put(
  "/profile",
  authenticateToken,
  [
    body("firstName").optional().isString().trim().isLength({ min: 1 }),
    body("lastName").optional().isString().trim().isLength({ min: 1 }),
    body("phone").optional().isString().trim(),
    body("timezone").optional().isString().trim(),
  ],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { firstName, lastName, phone, timezone } = req.body as {
        firstName?: string;
        lastName?: string;
        phone?: string;
        timezone?: string;
      };

      // Fetch current user to derive existing name parts
      const currentResult = await query(
        "SELECT id, email, role, name, phone, timezone FROM users WHERE id = $1",
        [req.user.id],
      );

      if (currentResult.rows.length === 0) {
        console.error("Profile update - User lookup failed:", {
          userId: req.user.id,
          userExists: false,
        });
        res.status(404).json({
          error: "User not found",
          details: "User does not exist in database",
        });
        return;
      }

      const current = currentResult.rows[0];
      const existingFirst = (current.name || "").split(" ")[0] || "";
      const existingLast = (current.name || "").split(" ").slice(1).join(" ");
      const newFirst =
        typeof firstName !== "undefined" ? firstName : existingFirst;
      const newLast = typeof lastName !== "undefined" ? lastName : existingLast;
      const newName = `${newFirst} ${newLast}`.trim();

      // Build update query dynamically
      const updateFields = ["name = $2", "updated_at = $3"];
      const updateValues = [req.user.id, newName, new Date().toISOString()];
      let paramIndex = 4;

      if (typeof phone !== "undefined") {
        updateFields.push(`phone = $${paramIndex}`);
        updateValues.push(phone);
        paramIndex++;
      }
      if (typeof timezone !== "undefined") {
        updateFields.push(`timezone = $${paramIndex}`);
        updateValues.push(timezone);
        paramIndex++;
      }

      const updateQuery = `
        UPDATE users
        SET ${updateFields.join(", ")}
        WHERE id = $1
        RETURNING id, email, role, name, phone, timezone, preferences, two_factor_enabled
      `;

      const updateResult = await query(updateQuery, updateValues);

      if (updateResult.rows.length === 0) {
        res.status(500).json({ error: "Failed to update profile" });
        return;
      }

      const updated = updateResult.rows[0];

      res.json({
        user: {
          id: updated.id,
          email: updated.email,
          firstName: newFirst,
          lastName: newLast,
          phone: updated.phone,
          timezone: updated.timezone,
          role: updated.role,
          emailVerified: true,
          preferences: updated.preferences,
          twoFactorEnabled: updated.two_factor_enabled,
        },
      });
    } catch (error: any) {
      console.error("Profile update error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update profile" });
    }
  },
);

/**
 * Change Password
 * PUT /api/auth/password
 */
router.put(
  "/password",
  authenticateToken,
  passwordVerifyRateLimiter,
  [
    body("currentPassword")
      .notEmpty()
      .withMessage("Current password is required"),
    body("newPassword")
      .isLength({ min: 8 })
      .withMessage("New password must be at least 8 characters")
      .matches(/[A-Z]/)
      .withMessage("New password must contain at least one uppercase letter")
      .matches(/[a-z]/)
      .withMessage("New password must contain at least one lowercase letter")
      .matches(/[0-9]/)
      .withMessage("New password must contain at least one digit")
      .matches(/[^a-zA-Z0-9]/)
      .withMessage("New password must contain at least one special character"),
    body("totpCode")
      .optional({ nullable: true })
      .isString()
      .withMessage("TOTP code must be a string"),
  ],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { currentPassword, newPassword, totpCode } = req.body as {
        currentPassword: string;
        newPassword: string;
        totpCode?: string;
      };

      // Step-up: current password + TOTP when 2FA is enabled (do not use login(),
      // which returns { require2fa: true } without throwing and would skip checks)
      try {
        await AuthService.requireStepUpAuth(
          req.user.id,
          currentPassword,
          totpCode,
        );
      } catch (stepUpError: any) {
        res.status(400).json({
          error: stepUpError?.message || "Current password is incorrect",
        });
        return;
      }

      // Update password (also stamps tokens_revoked_before + deactivates API keys)
      await AuthService.changePassword(req.user.id, newPassword);

      // Kill every other session; keep the device that just changed the password.
      // tokens_revoked_before invalidates the current JWT iat, so re-issue below.
      try {
        await revokeAllOtherSessions(req.user.id, req.auth?.jti);
      } catch (revokeError) {
        console.error("Password change session revoke failed:", revokeError);
      }

      // Re-issue JWT (new iat) so the current session survives the revocation cutoff.
      const refreshed = await AuthService.refreshToken(req.user.id, {
        jti: req.auth?.jti,
      });
      res.cookie(AUTH_COOKIE_NAME, refreshed.token, getAuthCookieOptions());

      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "auth.password_change",
            entityType: "user",
            entityId: req.user.id,
            message: "Your account password was changed successfully.",
            status: "warning",
          },
          req as any,
        );
      } catch {}

      res.json(
        sessionAuthBody(req, refreshed.token, {
          message: "Password changed successfully",
        }),
      );
    } catch (error: any) {
      console.error("Password change error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to change password" });
    }
  },
);

/**
 * Update user preferences (notification toggles, security flags, displayCurrency).
 * PUT /api/auth/preferences
 *
 * displayCurrency is account-level presentation only. Ledger/wallets/PayRam stay USD.
 */
router.put(
  "/preferences",
  authenticateToken,
  [
    body("notifications").optional().isObject(),
    body("security").optional().isObject(),
    body("displayCurrency")
      .optional()
      .customSanitizer((value) =>
        typeof value === "string" ? value.toUpperCase() : value,
      )
      .isIn([...DISPLAY_CURRENCY_CODES])
      .withMessage("Display currency is not supported"),
  ],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { notifications, security, displayCurrency } = req.body;

      // Get current preferences from PostgreSQL
      const currentRes = await query(
        "SELECT preferences FROM users WHERE id = $1",
        [req.user.id],
      );
      const currentPrefs = currentRes.rows[0]?.preferences || {};
      const updatedPrefs = mergeNotificationPreferences(
        currentPrefs,
        notifications,
      );

      if (
        security &&
        typeof security === "object" &&
        !Array.isArray(security)
      ) {
        updatedPrefs.security = {
          ...(currentPrefs.security || {}),
          ...(security as Record<string, unknown>),
        };
      }

      if (isDisplayCurrency(displayCurrency)) {
        updatedPrefs.displayCurrency = normalizeDisplayCurrency(displayCurrency);
      }

      const prefUpdate = await query(
        "UPDATE users SET preferences = $1, updated_at = $2 WHERE id = $3 RETURNING id",
        [updatedPrefs, new Date().toISOString(), req.user.id],
      );
      if (prefUpdate.rowCount === 0) {
        res.status(500).json({ error: "Failed to update preferences" });
        return;
      }

      res.json({
        message: "Preferences updated successfully",
        preferences: updatedPrefs,
      });
    } catch (error: any) {
      console.error("Preferences update error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to update preferences" });
    }
  },
);

/**
 * Get User API Keys
 * GET /api/auth/api-keys
 */
router.get(
  "/api-keys",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const apiKeysRes = await query(
        `SELECT id,
              key_name AS name,
              key_prefix AS key_preview,
              created_at,
              last_used_at,
              expires_at,
              active
       FROM user_api_keys
       WHERE user_id = $1 AND active = TRUE
       ORDER BY created_at DESC`,
        [req.user.id],
      );
      res.json({ apiKeys: apiKeysRes.rows || [] });
    } catch (error: any) {
      console.error("API keys fetch error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to fetch API keys" });
    }
  },
);

/**
 * Generate New API Key
 * POST /api/auth/api-keys
 */
router.post(
  "/api-keys",
  authenticateToken,
  apiKeyMutationRateLimiter,
  [
    body("name")
      .isString()
      .trim()
      .isLength({ min: 1 })
      .withMessage("API key name is required"),
  ],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { name } = req.body;

      // Generate API key using cryptographically secure random generation
      const apiKey = generateApiKey();
      const keyPrefix = apiKey.substring(0, 12) + "...";

      // Hash the key for secure storage
      const keyHash = hashApiKey(apiKey);

      // Introspect schema to handle legacy 'name' column vs new 'key_name'
      const columnsCheck = await query(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_name = 'user_api_keys'
           AND column_name IN ('name', 'key_name')`,
      );
      const colNames: string[] = (columnsCheck.rows || []).map(
        (r: any) => r.column_name,
      );
      const hasLegacyName = colNames.includes("name");
      const hasKeyName = colNames.includes("key_name");

      const baseCols = [
        "user_id",
        "key_hash",
        "key_prefix",
        "created_at",
        "active",
      ];
      const baseVals = [
        req.user.id,
        keyHash,
        keyPrefix,
        new Date().toISOString(),
        true,
      ];
      let insertCols = [...baseCols];
      let insertVals = [...baseVals];

      if (hasLegacyName && hasKeyName) {
        insertCols = [
          "user_id",
          "name",
          "key_name",
          "key_hash",
          "key_prefix",
          "created_at",
          "active",
        ];
        insertVals = [
          req.user.id,
          name,
          name,
          keyHash,
          keyPrefix,
          new Date().toISOString(),
          true,
        ];
      } else if (hasLegacyName && !hasKeyName) {
        insertCols = [
          "user_id",
          "name",
          "key_hash",
          "key_prefix",
          "created_at",
          "active",
        ];
        insertVals = [
          req.user.id,
          name,
          keyHash,
          keyPrefix,
          new Date().toISOString(),
          true,
        ];
      } else {
        // Default to modern schema with key_name
        insertCols = [
          "user_id",
          "key_name",
          "key_hash",
          "key_prefix",
          "created_at",
          "active",
        ];
        insertVals = [
          req.user.id,
          name,
          keyHash,
          keyPrefix,
          new Date().toISOString(),
          true,
        ];
      }

      const placeholders = insertVals.map((_, i) => `$${i + 1}`).join(", ");
      const insertSQL = `INSERT INTO user_api_keys (${insertCols.join(", ")})
                         VALUES (${placeholders})
                         RETURNING id,
                                   key_name AS name,
                                   key_prefix AS key_preview,
                                   created_at`;

      const insertRes = await query(insertSQL, insertVals);
      if (insertRes.rows.length === 0) {
        res.status(500).json({ error: "Failed to create API key" });
        return;
      }

      const newKey = insertRes.rows[0];
      // Log API key creation
      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId,
            eventType: "api_key.create",
            entityType: "api_key",
            entityId: newKey.id,
            message: `Created API key '${newKey.name}'`,
            status: "success",
            metadata: { key_preview: newKey.key_preview },
          },
          req as any,
        );
      } catch {}
      res.status(201).json({
        message: "API key created successfully",
        apiKey: {
          ...newKey,
          key: apiKey,
        },
      });
    } catch (error: any) {
      console.error("API key creation error:", error);
      // Provide clearer errors for common schema issues
      const msg = (error?.message || "").toLowerCase();
      if (
        msg.includes("null value in column") &&
        msg.includes("violates not-null constraint")
      ) {
        res.status(500).json({
          error:
            "Database schema mismatch detected for user_api_keys. Please apply migrations or run scripts to update the table.",
        });
        return;
      }
      if (msg.includes("relation") && msg.includes("does not exist")) {
        res.status(500).json({
          error:
            "user_api_keys table is missing. Apply migrations or run fix-schema script.",
        });
        return;
      }
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to create API key" });
    }
  },
);

/**
 * Revoke API Key
 * DELETE /api/auth/api-keys/:id
 */
router.delete(
  "/api-keys/:id",
  authenticateToken,
  apiKeyMutationRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { id } = req.params;

      const revokeRes = await query(
        "UPDATE user_api_keys SET active = FALSE, updated_at = $1 WHERE id = $2 AND user_id = $3",
        [new Date().toISOString(), id, req.user.id],
      );
      if (revokeRes.rowCount === 0) {
        res.status(404).json({ error: "API key not found" });
        return;
      }
      // Log API key revocation
      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId,
            eventType: "api_key.revoke",
            entityType: "api_key",
            entityId: id,
            message: `Revoked API key '${id}'`,
            status: "success",
          },
          req as any,
        );
      } catch {}
      res.json({ message: "API key revoked successfully" });
    } catch (error: any) {
      console.error("API key revocation error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to revoke API key" });
    }
  },
);

/**
 * Rotate API Key
 * POST /api/auth/api-keys/:id/rotate
 *
 * Issues a fresh secret for an existing key row. The old secret is invalidated
 * immediately (its hash is overwritten). The new plaintext is returned exactly
 * once — same one-time-reveal semantics as POST create. The row id, name, and
 * metadata are preserved; only key_hash/key_prefix/updated_at change.
 */
router.post(
  "/api-keys/:id/rotate",
  authenticateToken,
  apiKeyMutationRateLimiter,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { id } = req.params;

      // Ownership check: must belong to the caller and currently be active.
      const existing = await query(
        "SELECT id, key_name AS name FROM user_api_keys WHERE id = $1 AND user_id = $2 AND active = TRUE",
        [id, req.user.id],
      );
      if (existing.rows.length === 0) {
        res.status(404).json({ error: "API key not found" });
        return;
      }

      const apiKey = generateApiKey();
      const keyPrefix = apiKey.substring(0, 12) + "...";
      const keyHash = hashApiKey(apiKey);

      const updateRes = await query(
        `UPDATE user_api_keys
         SET key_hash = $1, key_prefix = $2, updated_at = NOW()
         WHERE id = $3 AND user_id = $4 AND active = TRUE
         RETURNING id,
                   key_name AS name,
                   key_prefix AS key_preview,
                   created_at,
                   last_used_at,
                   expires_at`,
        [keyHash, keyPrefix, id, req.user.id],
      );
      if (updateRes.rows.length === 0) {
        res.status(404).json({ error: "API key not found" });
        return;
      }

      const rotated = updateRes.rows[0];
      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId,
            eventType: "api_key.rotate",
            entityType: "api_key",
            entityId: rotated.id,
            message: `Rotated API key '${rotated.name}'`,
            status: "success",
            metadata: { key_preview: rotated.key_preview },
          },
          req as any,
        );
      } catch {}

      res.json({
        message: "API key rotated successfully",
        apiKey: {
          ...rotated,
          key: apiKey,
        },
      });
    } catch (error: any) {
      console.error("API key rotation error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to rotate API key" });
    }
  },
);

/**
 * Setup 2FA
 * POST /api/auth/2fa/setup
 */
router.post(
  "/2fa/setup",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { secret, qrCode } = await AuthService.setup2FA(req.user.id);

      res.json({
        secret, // In a real app, maybe don't send secret if not needed, but needed for manual entry
        qrCode,
      });
    } catch (error: any) {
      console.error("2FA setup error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to setup 2FA" });
    }
  },
);

/**
 * Verify 2FA Setup
 * POST /api/auth/2fa/verify
 *
 * On success returns plaintext backup codes once; only hashes are stored.
 */
router.post(
  "/2fa/verify",
  authenticateToken,
  [body("token").isString().isLength({ min: 6 })],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { token } = req.body;
      const result = await AuthService.verify2FASetup(req.user.id, token);

      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "auth.2fa.enabled",
            entityType: "user",
            entityId: req.user.id,
            message: "Two-factor authentication was enabled for your account.",
            status: "warning",
          },
          req as any,
        );
      } catch {}

      res.json({
        message: "2FA enabled successfully",
        backupCodes: result.backupCodes,
        backupCodesRemaining: result.backupCodesRemaining,
      });
    } catch (error: any) {
      console.error("2FA verification error:", error);
      res.status(400).json({ error: toSafeErrorMessage(error, "Failed to verify 2FA") });
    }
  },
);

/**
 * 2FA status (enabled flag + unused backup code count; never plaintext)
 * GET /api/auth/2fa/status
 */
router.get(
  "/2fa/status",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const userResult = await query(
        `SELECT two_factor_enabled AS "twoFactorEnabled"
         FROM users WHERE id = $1`,
        [req.user.id],
      );
      if (userResult.rows.length === 0) {
        res.status(404).json({ error: "User not found" });
        return;
      }

      const backupCodesRemaining = await AuthService.getBackupCodesRemaining(req.user.id);
      res.json({
        twoFactorEnabled: Boolean(userResult.rows[0].twoFactorEnabled),
        backupCodesRemaining,
      });
    } catch (error: any) {
      console.error("2FA status error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to get 2FA status" });
    }
  },
);

/**
 * Regenerate 2FA backup codes
 * POST /api/auth/2fa/backup-codes/regenerate
 * Requires current password and a valid TOTP / unused backup code (step-up auth).
 * Returns a fresh plaintext set once; previous unused codes are invalidated.
 */
router.post(
  "/2fa/backup-codes/regenerate",
  authenticateToken,
  passwordVerifyRateLimiter,
  [
    body("password")
      .isString()
      .notEmpty()
      .withMessage("Password is required"),
    body("totpCode")
      .isString()
      .notEmpty()
      .withMessage("Authentication code is required"),
  ],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { password, totpCode } = req.body as {
        password: string;
        totpCode: string;
      };

      try {
        await AuthService.requireStepUpAuth(req.user.id, password, totpCode);
      } catch (stepUpError: any) {
        res.status(400).json({
          error: stepUpError?.message || "Invalid password or authentication code",
        });
        return;
      }

      const result = await AuthService.regenerateBackupCodes(req.user.id);

      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "auth.2fa.backup_codes_regenerated",
            entityType: "user",
            entityId: req.user.id,
            message: "Two-factor backup codes were regenerated.",
            status: "warning",
          },
          req as any,
        );
      } catch {}

      res.json({
        message: "Backup codes regenerated",
        backupCodes: result.backupCodes,
        backupCodesRemaining: result.backupCodesRemaining,
      });
    } catch (error: any) {
      console.error("2FA backup code regenerate error:", error);
      sendSafeErrorResponse(res, error, 500, {
        fallbackMessage: "Failed to regenerate backup codes",
      });
    }
  },
);

/**
 * Disable 2FA
 * POST /api/auth/2fa/disable
 * Requires current password and a valid TOTP code (step-up auth).
 */
router.post(
  "/2fa/disable",
  authenticateToken,
  passwordVerifyRateLimiter,
  [
    body("password")
      .isString()
      .notEmpty()
      .withMessage("Password is required"),
    body("totpCode")
      .isString()
      .notEmpty()
      .withMessage("Authentication code is required"),
  ],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { password, totpCode } = req.body as {
        password: string;
        totpCode: string;
      };

      const paritySettings = await getSecurityParitySettings();
      if (isTwoFactorRequiredForRole(req.user.role, paritySettings)) {
        res.status(403).json({
          error: "Two-factor authentication is required for your account and cannot be disabled.",
          code: "TWO_FACTOR_REQUIRED",
        });
        return;
      }

      try {
        await AuthService.requireStepUpAuth(req.user.id, password, totpCode);
      } catch (stepUpError: any) {
        res.status(400).json({
          error: stepUpError?.message || "Invalid password or authentication code",
        });
        return;
      }

      await AuthService.disable2FA(req.user.id);

      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: req.user.organizationId ?? null,
            eventType: "auth.2fa.disabled",
            entityType: "user",
            entityId: req.user.id,
            message: "Two-factor authentication was disabled for your account.",
            status: "warning",
          },
          req as any,
        );
      } catch {}

      res.json({ message: "2FA disabled successfully" });
    } catch (error: any) {
      console.error("2FA disable error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to disable 2FA" });
    }
  },
);

/**
 * Switch Organization Context
 * POST /api/auth/switch-organization
 */
router.post(
  "/switch-organization",
  authenticateToken,
  [
    body("organizationId")
      .isUUID()
      .withMessage("Valid organization ID is required"),
  ],
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ errors: errors.array() });
        return;
      }

      if (!req.user) {
        res.status(401).json({ error: "Authentication required" });
        return;
      }

      const { organizationId } = req.body;

      // Validate that the organization exists
      const orgResult = await query(
        "SELECT id FROM organizations WHERE id = $1",
        [organizationId]
      );

      if (orgResult.rows.length === 0) {
        res.status(404).json({ error: "Organization not found" });
        return;
      }

      // Validate that the user is a member of the organization
      const memberResult = await query(
        "SELECT organization_id FROM organization_members WHERE user_id = $1 AND organization_id = $2",
        [req.user.id, organizationId]
      );

      if (memberResult.rows.length === 0) {
        res.status(403).json({ 
          error: "You are not a member of this organization" 
        });
        return;
      }

      // Update the user's active_organization_id in the database
      const updateResult = await query(
        `UPDATE users 
         SET active_organization_id = $1, updated_at = $2 
         WHERE id = $3 
         RETURNING id, email, role, name, phone, timezone, preferences, two_factor_enabled AS "twoFactorEnabled", active_organization_id AS "activeOrganizationId"`,
        [organizationId, new Date().toISOString(), req.user.id]
      );

      if (updateResult.rows.length === 0) {
        res.status(500).json({ error: "Failed to update organization context" });
        return;
      }

      const updatedUser = updateResult.rows[0];

      // Get organization name for activity log
      const orgNameResult = await query(
        "SELECT name FROM organizations WHERE id = $1",
        [organizationId]
      );
      const orgName = orgNameResult.rows[0]?.name || "Unknown Organization";

      // Log the organization switch
      try {
        await logActivity(
          {
            userId: req.user.id,
            organizationId: organizationId,
            eventType: "organization.switch",
            entityType: "organization",
            entityId: organizationId,
            message: `Switched to ${orgName}`,
            status: "success",
          },
          req as any
        );
      } catch (logError) {
        console.error("Failed to log organization switch:", logError);
        // Continue even if logging fails
      }

      // Return updated user object with new organization context
      res.json({
        message: "Organization context switched successfully",
        user: {
          id: updatedUser.id,
          email: updatedUser.email,
          firstName: updatedUser.name ? updatedUser.name.split(' ')[0] || '' : '',
          lastName: updatedUser.name ? updatedUser.name.split(' ').slice(1).join(' ') || '' : '',
          role: updatedUser.role,
          phone: updatedUser.phone,
          timezone: updatedUser.timezone,
          organizationId: updatedUser.activeOrganizationId,
          preferences: updatedUser.preferences,
          twoFactorEnabled: updatedUser.twoFactorEnabled,
          emailVerified: true,
        },
      });
    } catch (error: any) {
      console.error("Switch organization error:", error);
      sendSafeErrorResponse(res, error, 500, { fallbackMessage: "Failed to switch organization context" });
    }
  }
);

export default router;

