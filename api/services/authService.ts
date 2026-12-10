import bcrypt from 'bcryptjs';
import jwt, { type Secret, type SignOptions } from 'jsonwebtoken';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { query, transaction } from '../lib/database.js';
import { config } from '../config/index.js';
import { v4 as uuidv4 } from 'uuid';
import { generateUniqueOrgName } from '../lib/animalSuffix.js';
import {
  sendEmailVerificationEmail,
  sendPasswordResetEmail,
  sendWelcomeEmail
} from './emailService.js';
import { NEW_USER_NOTIFICATION_PREFERENCES } from './userNotificationPreferences.js';
import { logActivity } from './activityLogger.js';
import { setSignupIp, recordIpEvent } from './ipLedgerService.js';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import {
  assertEmailQuality,
  shouldSendAuthEmail,
} from '../lib/emailQuality.js';
import { encryptSecret, decryptSecret } from '../lib/crypto.js';

/**
 * otplib base32 alphabet (case-insensitive). Used only as a legacy dual-read
 * heuristic when `users.two_factor_secret` still holds a plaintext secret.
 * Typical secrets are 16–64 chars; allow a slightly wider band for safety.
 */
const LEGACY_TOTP_SECRET_RE = /^[A-Z2-7]+=*$/i;
const LEGACY_TOTP_SECRET_MIN_LEN = 16;
const LEGACY_TOTP_SECRET_MAX_LEN = 128;

/** Number of one-time backup codes issued on 2FA enroll / regenerate. */
const BACKUP_CODE_COUNT = 8;
/** Alphabet for `xxxx-xxxx` backup codes (lowercase alnum). */
const BACKUP_CODE_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Normalize a backup code for hashing / compare: lowercase, strip spaces and hyphens
 * so `abcd-efgh` and `abcdefgh` are equivalent.
 */
export function normalizeBackupCode(code: string): string {
  return code.trim().toLowerCase().replace(/[\s-]/g, '');
}

/** SHA-256 hex of a normalized backup code (plaintext never stored). */
export function hashBackupCode(code: string): string {
  return createHash('sha256').update(normalizeBackupCode(code)).digest('hex');
}

/** Generate one `xxxx-xxxx` backup code. */
export function generateBackupCode(): string {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += BACKUP_CODE_ALPHABET[bytes[i]! % BACKUP_CODE_ALPHABET.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

/** Issue a fresh plaintext set + matching hash list for DB storage. */
export function generateBackupCodeSet(count: number = BACKUP_CODE_COUNT): {
  plaintext: string[];
  hashes: string[];
} {
  const plaintext: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < count; i++) {
    const code = generateBackupCode();
    plaintext.push(code);
    hashes.push(hashBackupCode(code));
  }
  return { plaintext, hashes };
}

/** Count unused backup-code hashes stored on a user row. */
export function countBackupCodes(stored: unknown): number {
  if (!Array.isArray(stored)) return 0;
  return stored.filter((h) => typeof h === 'string' && h.length > 0).length;
}

/**
 * Resolve a stored two_factor_secret to the plaintext base32 secret used by
 * authenticator.verify. New enrollments are AES-GCM encrypted via encryptSecret
 * (type 'ssh'). Pre-encryption rows remain readable via dual-read:
 *   1. Try decryptSecret (handles encrypted payloads; also returns as-is when
 *      the value is non-payload legacy plaintext per crypto.js heuristics).
 *   2. On decrypt failure, if the raw value looks like a base32 TOTP secret,
 *      use it as-is (legacy plaintext enrollment).
 *   3. Otherwise rethrow — do not silently accept garbage.
 * Never log the secret value.
 */
function getTwoFactorSecret(stored: string): string {
  try {
    return decryptSecret(stored, 'ssh');
  } catch (err) {
    const candidate = stored.trim();
    if (
      candidate.length >= LEGACY_TOTP_SECRET_MIN_LEN &&
      candidate.length <= LEGACY_TOTP_SECRET_MAX_LEN &&
      LEGACY_TOTP_SECRET_RE.test(candidate)
    ) {
      return candidate;
    }
    throw err;
  }
}

export interface RegisterData {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  /** Registering client's IP/user-agent, for signup_ip + activity log + IP ledger. */
  clientIp?: string | null;
  userAgent?: string | null;
}

/**
 * Error thrown when a user attempts to log in before verifying their email.
 * Carries the email so the route layer can redirect to the verification page
 * without re-prompting for it. Only thrown after a successful password match
 * so unverified accounts are not enumerable without credentials.
 */
export class EmailNotVerifiedError extends Error {
  email: string;
  constructor(email: string) {
    super('Email not verified');
    this.name = 'EmailNotVerifiedError';
    this.email = email;
  }
}

export interface LoginData {
  email: string;
  password: string;
  code?: string; // 2FA code
}

interface RefreshTokenOptions {
  isImpersonating?: boolean;
  originalAdminId?: string;
  exp?: number;
  /**
   * Stable session id (JWT `jti`) to carry across rotations. Passed in by the
   * /me and /refresh routes so a refreshed token keeps the same session
   * identity, enabling per-session revocation. Also carried for impersonation
   * so force-end blacklisting keeps working after refresh.
   */
  jti?: string;
}

/**
 * Generates a cryptographically secure 8-digit password reset code.
 *
 * Entropy note: 8 decimal digits = 10^8 possibilities ≈ 26.5 bits of
 * entropy. This is below OWASP's 64-bit minimum for standalone secrets,
 * but brute force is infeasible because the /reset-password endpoint is
 * rate-limited via passwordResetRateLimiter (default 3 attempts per IP
 * per hour). 10^8 codes / 3 per hour ≈ thousands of years from one IP.
 * The rate limiter is the primary brute-force defense.
 *
 * Codes are stored as sha256(code + JWT_SECRET) so a DB dump alone is not
 * enough to redeem short numeric OTPs; the plaintext is only sent by email.
 */
function generatePasswordResetCode(): string {
  return randomInt(0, 10 ** 8).toString().padStart(8, "0");
}

/**
 * Generates a cryptographically secure 8-digit email verification code.
 * Mirrors generatePasswordResetCode so the same OTP UI component and copy
 * ("8-digit code, expires in one hour") applies to both flows.
 */
function generateEmailVerificationCode(): string {
  return randomInt(0, 10 ** 8).toString().padStart(8, "0");
}

/**
 * Hash an email-verification or password-reset code for DB storage.
 * Pepper is JWT_SECRET so stolen rows are not reusable without app secrets.
 */
function hashAuthCode(code: string): string {
  return createHash('sha256')
    .update(code + config.JWT_SECRET)
    .digest('hex');
}

/** Timing-safe equality for equal-length utf8 / hex strings. */
function timingSafeStringEqual(a: string, b: string): boolean {
  try {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) {
      // Keep work roughly constant when lengths differ.
      timingSafeEqual(bufA, bufA);
      return false;
    }
    return timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

/**
 * Dual-read compare for auth codes.
 * 1) Preferred: hash(submitted) === stored (new rows store sha256 hex).
 * 2) Legacy: stored cleartext 8-digit code or 32-char hex reset token.
 * In-flight codes issued before hashing keep working until expiry.
 */
function authCodeMatches(submitted: string, stored: string | null | undefined): boolean {
  if (!stored) {
    return false;
  }

  const submittedHash = hashAuthCode(submitted);
  if (timingSafeStringEqual(submittedHash, stored)) {
    return true;
  }

  // Legacy cleartext 8-digit OTP
  if (/^\d{8}$/.test(stored)) {
    return timingSafeStringEqual(submitted, stored);
  }

  // Legacy 32-char hex reset tokens (pre-numeric-code era)
  if (/^[a-f0-9]{32}$/i.test(stored)) {
    return timingSafeStringEqual(submitted.toLowerCase(), stored.toLowerCase());
  }

  return false;
}

/**
 * Validate password strength requirements
 *
 * Requirements:
 * - Minimum 8 characters
 * - At least one lowercase letter
 * - At least one uppercase letter
 * - At least one number
 * - At least one special character
 *
 * @param password - Password to validate
 * @throws Error if password doesn't meet requirements
 */
function validatePasswordStrength(password: string): void {
  if (!password || password.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }

  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^a-zA-Z0-9]/.test(password);

  if (!hasLowercase) {
    throw new Error('Password must contain at least one lowercase letter');
  }
  if (!hasUppercase) {
    throw new Error('Password must contain at least one uppercase letter');
  }
  if (!hasNumber) {
    throw new Error('Password must contain at least one number');
  }
  if (!hasSpecial) {
    throw new Error('Password must contain at least one special character');
  }
}

/**
 * Remove an unverified registration that failed after commit (e.g. SMTP
 * delivery error) so attackers cannot leave permanent junk accounts.
 */
async function cleanupFailedRegistration(
  userId: string,
  organizationId: string | null,
): Promise<void> {
  try {
    if (organizationId) {
      await query('DELETE FROM organizations WHERE id = $1 AND owner_id = $2', [
        organizationId,
        userId,
      ]);
    }
    await query(
      'DELETE FROM users WHERE id = $1 AND email_verified = false',
      [userId],
    );
  } catch (cleanupErr) {
    console.error('Failed to clean up orphaned registration:', cleanupErr);
  }
}

export class AuthService {
  static async register(data: RegisterData) {
    try {
      // Validate password strength
      validatePasswordStrength(data.password);

      // Local quality gate before any DB writes (denylist + MX).
      await assertEmailQuality(data.email, { requireMx: true });

      // Check if user already exists — return the same success shape as a
      // fresh signup so this endpoint cannot be used as an email oracle.
      const existingUserResult = await query(
        'SELECT id, email_verified FROM users WHERE LOWER(email) = LOWER($1)',
        [data.email]
      );

      if (existingUserResult.rows.length > 0) {
        return {
          message: 'Verification code sent',
          email: data.email,
          requiresVerification: true,
        };
      }

      // Hash password
      const saltRounds = 12;
      const hashedPassword = await bcrypt.hash(data.password, saltRounds);

      // Use transaction to ensure data consistency
      const result = await transaction(async (client) => {
        const userId = uuidv4();
        const now = new Date().toISOString();

        // Create user. email_verified=false: the account is pending until the
        // user enters the 8-digit code emailed to them (see verifyEmail). The
        // column defaults to true (migration 085) so only new registrations
        // are left unverified — we set it explicitly here for clarity.
        // Store only the hash of the code; plaintext is emailed to the user.
        const verificationToken = generateEmailVerificationCode();
        const verificationTokenHash = hashAuthCode(verificationToken);
        const verificationExpires = new Date(Date.now() + 1000 * 60 * 60); // 1 hour from now

        const userResult = await client.query(
          `INSERT INTO users (id, email, password_hash, name, role, email_verified, email_verification_token, email_verification_expires, preferences, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING *`,
          [
            userId,
            data.email,
            hashedPassword,
            `${data.firstName} ${data.lastName}`,
            'user',
            false,
            verificationTokenHash,
            verificationExpires.toISOString(),
            // Only the master "Email Notifications" toggle is on for new users;
            // billing/security/maintenance alerts are opt-in. Existing users are
            // unaffected (DEFAULT_NOTIFICATION_PREFERENCES stays the fallback).
            { notifications: NEW_USER_NOTIFICATION_PREFERENCES },
            now,
            now,
          ]
        );

        const user = userResult.rows[0];
        let organizationId = null;
        let finalOrgName = '';

        // Create organization with unique name (append suffix if name already exists)
        {
          const baseName = `${data.firstName}'s Workspace`;
          const { finalName } = await generateUniqueOrgName(baseName);
          finalOrgName = finalName;
          const orgId = uuidv4();
          const slug = finalName.toLowerCase().replace(/[^a-z0-9]/g, '-');

          const orgResult = await client.query(
            `INSERT INTO organizations (id, name, slug, owner_id, settings, created_at, updated_at) 
             VALUES ($1, $2, $3, $4, $5, $6, $7) 
             RETURNING *`,
            [orgId, finalName, slug, userId, '{}', now, now]
          );

          organizationId = orgResult.rows[0].id;

          // Add user to organization as owner (if organization_members table exists)
          try {
            // Query for the owner role_id from organization_roles
            const ownerRoleResult = await client.query(
              `SELECT id FROM organization_roles WHERE organization_id = $1 AND name = 'owner'`,
              [organizationId]
            );

            if (ownerRoleResult.rows.length === 0) {
              throw new Error('Owner role not found for organization');
            }

            const ownerRoleId = ownerRoleResult.rows[0].id;

            // Insert with both role_id (new) and role (legacy) columns
            await client.query(
              `INSERT INTO organization_members (organization_id, user_id, role, role_id, created_at) 
               VALUES ($1, $2, $3, $4, $5)`,
              [organizationId, userId, 'owner', ownerRoleId, now]
            );
          } catch (err) {
            // Table might not exist yet, continue without error
            console.warn('organization_members table not found, skipping member creation', err);
          }

          // Create wallet for organization
          try {
            await client.query(
              `INSERT INTO wallets (id, organization_id, balance, currency, created_at, updated_at) 
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [uuidv4(), organizationId, 0, 'USD', now, now]
            );
          } catch (err) {
            // Table might not exist yet, continue without error
            console.warn('wallets table not found, skipping wallet creation', err);
          }
        }

        return { user, organizationId, organizationName: finalOrgName, verificationToken };
      });

      const fullName = `${data.firstName} ${data.lastName}`.trim();

      // Send the 8-digit verification code. The welcome email is sent later,
      // inside verifyEmail, once the address is confirmed. A failure to send
      // the verification code is fatal — without it the user cannot complete
      // signup — so we roll back the orphaned rows and surface the error.
      try {
        await sendEmailVerificationEmail(
          result.user.email,
          result.verificationToken,
          fullName.length > 0 ? fullName : undefined
        );
      } catch (emailError) {
        await cleanupFailedRegistration(result.user.id, result.organizationId);
        throw emailError;
      }

      // Emit an activity event so Discord webhooks (and the activity feed) can
      // react to a new registration. Logged here rather than in the route because
      // the new user id is only in scope inside the service. auth.register is not
      // in EMAIL_ELIGIBLE_EVENTS, so this does not email the user.
      await logActivity({
        userId: result.user.id,
        organizationId: result.organizationId,
        eventType: 'auth.register',
        entityType: 'user',
        entityId: result.user.id,
        message: `New user registered: ${result.user.email}`,
        status: 'success',
        metadata: { organization_name: result.organizationName, ip: data.clientIp ?? null },
        ip: data.clientIp,
        userAgent: data.userAgent,
      });

      // Always record the signup IP/device, independent of FraudLabsPro —
      // fixes the gap where signup IPs were only captured when fraud
      // screening happened to run.
      await setSignupIp(result.user.id, data.clientIp, data.userAgent);
      await recordIpEvent({
        userId: result.user.id,
        event: 'register',
        ip: data.clientIp,
        userAgent: data.userAgent,
        source: 'auth',
      });

      // No JWT is issued here: the account is pending verification. The verify
      // endpoint issues the session once the code is confirmed.
      return {
        message: 'Verification code sent',
        email: result.user.email,
        requiresVerification: true,
      };
    } catch (error) {
      console.error('Registration error:', error);
      throw error;
    }
  }

  static async login(data: LoginData) {
    try {
      // Get user by email (case-insensitive to handle legacy mixed-case emails)
      const userResult = await query(
        'SELECT * FROM users WHERE LOWER(email) = LOWER($1)',
        [data.email]
      );

      if (userResult.rows.length === 0) {
        throw new Error('Invalid email or password');
      }

      const user = userResult.rows[0];

      // Verify password before revealing verification state so this endpoint
      // cannot enumerate unverified accounts without knowing the password.
      const isValidPassword = await bcrypt.compare(data.password, user.password_hash);
      if (!isValidPassword) {
        throw new Error('Invalid email or password');
      }

      // Block login for unverified accounts after password match. The route
      // maps this to 403 { code: 'email_not_verified', email }.
      if (user.email_verified === false) {
        throw new EmailNotVerifiedError(user.email);
      }

      // Check if 2FA is enabled (TOTP or a single-use backup code)
      if (user.two_factor_enabled) {
        // If 2FA is enabled but no code provided, tell client to ask for it
        if (!data.code) {
          return { require2fa: true };
        }

        await this.verifyTwoFactorCode(user.id, data.code);
      }

      // Get user's organization (if organization_members table exists)
      let orgMember = null;
      let activeOrgMember = null;
      try {
        const orgResult = await query(
          'SELECT organization_id, role FROM organization_members WHERE user_id = $1',
          [user.id]
        );
        
        // Get the first organization membership (fallback)
        orgMember = orgResult.rows[0] || null;
        
        // If user has an active_organization_id, find that specific membership
        if (user.active_organization_id) {
          activeOrgMember = orgResult.rows.find(
            (row: any) => row.organization_id === user.active_organization_id
          );
        }
      } catch (err) {
        // Table might not exist yet, continue without error
        console.warn('organization_members table not found, skipping organization lookup', err);
      }

      // Determine the active organization ID and role
      const activeOrgId = user.active_organization_id && activeOrgMember 
        ? user.active_organization_id 
        : orgMember?.organization_id;
      const activeOrgRole = user.active_organization_id && activeOrgMember
        ? activeOrgMember.role
        : orgMember?.role;

      // Generate JWT token (include role for rate limiting user type detection).
      // The jti (session id) lets this login be listed and remotely revoked
      // from /settings → Sessions; see api/services/sessionService.ts.
      const jti = uuidv4();
      const token = jwt.sign(
        { userId: user.id, email: user.email, role: user.role, jti },
        config.JWT_SECRET as Secret,
        { expiresIn: config.JWT_EXPIRES_IN } as SignOptions
      );

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.name ? user.name.split(' ')[0] || '' : '',
          lastName: user.name ? user.name.split(' ').slice(1).join(' ') || '' : '',
          phone: user.phone,
          timezone: user.timezone,
          role: user.role,
          emailVerified: user.email_verified !== false,
          organizationId: activeOrgId,
          organizationRole: activeOrgRole,
          preferences: user.preferences,
          twoFactorEnabled: user.two_factor_enabled || false,
          twoFactorBackupCodesRemaining: countBackupCodes(user.two_factor_backup_codes),
        },
        token,
        jti
      };
    } catch (error) {
      // Expected client-side auth failures are normal request flow (wrong
      // password, unknown email, bad 2FA code) — don't dump a full stack trace
      // for them. The route handler maps these to 401/403 and brute-force
      // tracking records the attempt. Only log truly unexpected errors so real
      // bugs still surface in the console.
      const isExpectedAuthFailure =
        error instanceof EmailNotVerifiedError ||
        (error instanceof Error &&
          (error.message === 'Invalid email or password' ||
            error.message === 'Invalid authentication code' ||
            error.message === 'Two-factor authentication code is required' ||
            error.message === '2FA configuration error'));

      if (!isExpectedAuthFailure) {
        console.error('Login error:', error);
      }
      throw error;
    }
  }

  static async verifyPassword(userId: string, password: string): Promise<boolean> {
    const result = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
    if (result.rows.length === 0) {
      throw new Error('User not found');
    }

    const hash = result.rows[0].password_hash as string;
    return bcrypt.compare(password, hash);
  }

  static async verifyEmail(email: string, token: string) {
    try {
      const normalizedToken = token.trim();
      const normalizedEmail = email.toLowerCase().trim();

      if (!/^\d{8}$/.test(normalizedToken)) {
        throw new Error('Invalid verification code format');
      }

      // Look up by email + unexpired pending token. Code is compared in-app
      // (hashed storage + dual-read for legacy cleartext rows) rather than in SQL.
      const userResult = await query(
        `SELECT id, email, name, role, email_verification_token
         FROM users
         WHERE email_verification_expires > NOW()
           AND LOWER(email) = $1
           AND email_verified = false
           AND email_verification_token IS NOT NULL`,
        [normalizedEmail]
      );

      const user = userResult.rows[0];
      if (!user || !authCodeMatches(normalizedToken, user.email_verification_token)) {
        throw new Error('Invalid or expired verification code');
      }

      // Mark verified and clear the token in one update.
      await query(
        'UPDATE users SET email_verified = true, email_verification_token = NULL, email_verification_expires = NULL, updated_at = $1 WHERE id = $2',
        [new Date().toISOString(), user.id]
      );

      // Now that the address is confirmed, send the welcome email. Failures
      // are logged but non-fatal — verification itself has already succeeded.
      const displayName = user.name || '';
      try {
        await sendWelcomeEmail(user.email, displayName.length > 0 ? displayName : undefined);
      } catch (emailError) {
        console.error('Welcome email send failed after verification:', emailError);
      }

      // Resolve the owner organization + role so the issued session matches the
      // shape returned by login(). Mirrors the login org-lookup block.
      let activeOrgId: string | null = null;
      let activeOrgRole: string | null = null;
      try {
        const orgResult = await query(
          'SELECT organization_id, role FROM organization_members WHERE user_id = $1',
          [user.id]
        );
        const orgMember = orgResult.rows[0] || null;
        activeOrgId = orgMember?.organization_id ?? null;
        activeOrgRole = orgMember?.role ?? null;
      } catch (err) {
        console.warn('organization_members table not found, skipping organization lookup', err);
      }

      // Issue the session — this is the moment signup completes. A verified
      // user can now log in normally on future sessions. The jti makes this
      // login remotely revocable from /settings → Sessions.
      const sessionJti = uuidv4();
      const sessionToken = jwt.sign(
        { userId: user.id, email: user.email, role: user.role, jti: sessionJti },
        config.JWT_SECRET as Secret,
        { expiresIn: config.JWT_EXPIRES_IN } as SignOptions
      );

      return {
        user: {
          id: user.id,
          email: user.email,
          firstName: user.name ? user.name.split(' ')[0] || '' : '',
          lastName: user.name ? user.name.split(' ').slice(1).join(' ') || '' : '',
          role: user.role,
          emailVerified: true,
          organizationId: activeOrgId,
          organizationRole: activeOrgRole ?? 'owner',
          preferences: {},
          twoFactorEnabled: false
        },
        token: sessionToken,
        jti: sessionJti
      };
    } catch (error) {
      console.error('Email verification error:', error);
      throw error;
    }
  }

  /**
   * Resend the 8-digit email verification code for an unverified account.
   * Returns a generic message regardless of whether the account exists or is
   * already verified, so the endpoint cannot be used for email enumeration
   * (mirrors requestPasswordReset's anti-enumeration behavior).
   */
  static async resendEmailVerification(email: string) {
    const genericMessage = 'If the account exists and is unverified, a new verification code has been sent.';

    try {
      // Soft quality gate: do not send (or reveal) for denied/unresolvable domains.
      if (!(await shouldSendAuthEmail(email))) {
        return { message: genericMessage };
      }

      const result = await query(
        'SELECT id, name FROM users WHERE LOWER(email) = LOWER($1) AND email_verified = false',
        [email]
      );

      if (result.rows.length === 0) {
        // Non-existent or already verified — return the generic message.
        return { message: genericMessage };
      }

      const user = result.rows[0];
      const verificationToken = generateEmailVerificationCode();
      const verificationTokenHash = hashAuthCode(verificationToken);
      const verificationExpires = new Date(Date.now() + 1000 * 60 * 60); // 1 hour

      await query(
        'UPDATE users SET email_verification_token = $1, email_verification_expires = $2, updated_at = $3 WHERE id = $4',
        [verificationTokenHash, verificationExpires.toISOString(), new Date().toISOString(), user.id]
      );

      try {
        await sendEmailVerificationEmail(
          email,
          verificationToken,
          user.name || undefined
        );
      } catch (emailError) {
        console.error('Verification resend email send failed:', emailError);
        // Still return the generic success message to avoid leaking state.
      }

      return { message: genericMessage };
    } catch (error) {
      console.error('Resend email verification error:', error);
      throw error;
    }
  }

  static async requestPasswordReset(email: string) {
    try {
      // Log password reset request for security monitoring
      console.info('Password reset requested for email:', {
        email: email.toLowerCase(),
        timestamp: new Date().toISOString()
      });

      const genericResetMessage = 'If the email exists, a reset link has been sent';

      // Soft quality gate: never burn SMTP on denied/unresolvable domains.
      if (!(await shouldSendAuthEmail(email))) {
        return { message: genericResetMessage };
      }

      const result = await query(
        'SELECT id, name FROM users WHERE LOWER(email) = LOWER($1)',
        [email]
      );

      if (result.rows.length === 0) {
        // Don't reveal if email exists (security best practice)
        console.info('Password reset requested for non-existent email:', {
          email: email.toLowerCase(),
          timestamp: new Date().toISOString()
        });
        return { message: genericResetMessage };
      }

      const user = result.rows[0];

      // Generate a fixed-length numeric code that matches the reset UI/email copy.
      // Persist only the hash; plaintext is emailed to the user.
      const resetToken = generatePasswordResetCode();
      const resetTokenHash = hashAuthCode(resetToken);
      const resetExpires = new Date(Date.now() + 1000 * 60 * 60); // 1 hour from now

      console.info('Generated password reset token for user:', {
        userId: user.id,
        codeLength: resetToken.length,
        expiresAt: resetExpires.toISOString(),
        timestamp: new Date().toISOString()
      });

      // Store hashed reset token in database
      await query(
        'UPDATE users SET reset_token = $1, reset_expires = $2 WHERE id = $3',
        [resetTokenHash, resetExpires.toISOString(), user.id]
      );

      try {
        await sendPasswordResetEmail(
          email,
          resetToken,
          user.name || undefined
        );
        console.info('Password reset email sent successfully:', {
          userId: user.id,
          email: email.toLowerCase(),
          timestamp: new Date().toISOString()
        });
      } catch (emailError) {
        console.error('Password reset email send failed:', {
          userId: user.id,
          email: email.toLowerCase(),
          error: emailError,
          timestamp: new Date().toISOString()
        });
        // Still return success to avoid leaking email existence
      }

      // Never return the token - user must check their email
      // This prevents security issues and ensures proper verification flow
      return {
        message: 'If the email exists, a reset link has been sent'
      };
    } catch (error) {
      console.error('Password reset request error:', {
        email: email.toLowerCase(),
        error: error instanceof Error ? error.message : String(error),
        timestamp: new Date().toISOString()
      });
      throw error;
    }
  }

  static async resetPassword(email: string, token: string, newPassword: string) {
    try {
      const normalizedToken = token.trim();
      const normalizedEmail = email.toLowerCase().trim();

      // Accept both current 8-digit numeric codes and legacy 32-char hex tokens.
      // This preserves backward compatibility for in-flight reset links/codes.
      const isNumericCode = /^\d{8}$/.test(normalizedToken);
      const isLegacyHexToken = /^[a-f0-9]{32}$/i.test(normalizedToken);
      if (!isNumericCode && !isLegacyHexToken) {
        throw new Error('Invalid reset token format');
      }

      // Log password reset attempt for security monitoring
      console.info('Password reset attempt:', {
        email: normalizedEmail,
        codeLength: normalizedToken.length,
        timestamp: new Date().toISOString()
      });

      // Look up by email + unexpired reset token. Code is compared in-app
      // (hashed storage + dual-read for legacy cleartext rows).
      const userResult = await query(
        `SELECT id, email, reset_token
         FROM users
         WHERE reset_expires > NOW()
           AND LOWER(email) = $1
           AND reset_token IS NOT NULL`,
        [normalizedEmail]
      );

      const user = userResult.rows[0];
      if (!user || !authCodeMatches(normalizedToken, user.reset_token)) {
        console.warn('Password reset failed: Invalid or expired token', {
          email: normalizedEmail,
          timestamp: new Date().toISOString()
        });
        throw new Error('Invalid or expired reset code, or email does not match');
      }

      // Hash the new password
      const saltRounds = 12;
      const hashedPassword = await bcrypt.hash(newPassword, saltRounds);

      // Update password and clear reset token
      await query(
        'UPDATE users SET password_hash = $1, reset_token = NULL, reset_expires = NULL, tokens_revoked_before = NOW(), updated_at = $2 WHERE id = $3',
        [hashedPassword, new Date().toISOString(), user.id]
      );

      // Invalidate every existing session + API key so stolen credentials cannot survive reset
      try {
        const { revokeUserCredentials } = await import('./userCredentialRevocation.js');
        const result = await revokeUserCredentials(user.id);
        console.info('Password reset revoked credentials:', {
          userId: user.id,
          sessionsRevoked: result.sessionsRevoked,
          apiKeysDeactivated: result.apiKeysDeactivated,
        });
      } catch (revokeError) {
        console.error('Password reset credential revoke failed:', revokeError);
        // Password was already changed; do not fail the reset for revoke errors
      }

      console.info('Password reset successful:', {
        userId: user.id,
        email: user.email,
        timestamp: new Date().toISOString()
      });

      return { message: 'Password reset successfully' };
    } catch (error) {
      console.error('Password reset error:', {
        email: email.toLowerCase(),
        error: error instanceof Error ? error.message : String(error),
        timestamp: new Date().toISOString()
      });
      throw error;
    }
  }

  static async refreshToken(userId: string, options: RefreshTokenOptions = {}) {
    try {
      const userResult = await query(
        'SELECT id, email, role, name, phone, timezone, preferences, two_factor_enabled, two_factor_backup_codes, active_organization_id FROM users WHERE id = $1',
        [userId]
      );

      if (userResult.rows.length === 0) {
        throw new Error('User not found');
      }

      const user = userResult.rows[0];

      // Get user's organization membership
      let orgMember = null;
      let activeOrgMember = null;
      try {
        const orgResult = await query(
          'SELECT organization_id, role FROM organization_members WHERE user_id = $1',
          [user.id]
        );
        
        // Get the first organization membership (fallback)
        orgMember = orgResult.rows[0] || null;
        
        // If user has an active_organization_id, find that specific membership
        if (user.active_organization_id) {
          activeOrgMember = orgResult.rows.find(
            (row: any) => row.organization_id === user.active_organization_id
          );
        }
      } catch (err) {
        console.warn('organization_members table not found, skipping organization lookup', err);
      }

      // Determine the active organization ID and role
      let activeOrgId = null;
      let activeOrgRole = null;
      
      if (user.active_organization_id && activeOrgMember) {
        // User has a valid active organization
        activeOrgId = user.active_organization_id;
        activeOrgRole = activeOrgMember.role;
      } else if (user.active_organization_id && !activeOrgMember) {
        // User has an active_organization_id but is no longer a member - clear it
        await query(
          'UPDATE users SET active_organization_id = NULL WHERE id = $1',
          [user.id]
        );
        // Fall back to first organization membership if available
        activeOrgId = orgMember?.organization_id;
        activeOrgRole = orgMember?.role;
      } else {
        // No active organization set, use first membership if available
        activeOrgId = orgMember?.organization_id;
        activeOrgRole = orgMember?.role;
      }

      const tokenPayload: Record<string, unknown> = {
        userId: user.id,
        email: user.email,
        role: user.role,
      };

      let signOptions: SignOptions | undefined = {
        expiresIn: config.JWT_EXPIRES_IN,
      } as SignOptions;

      if (options.isImpersonating && options.originalAdminId && options.exp) {
        tokenPayload.isImpersonating = true;
        tokenPayload.originalAdminId = options.originalAdminId;
        tokenPayload.exp = options.exp;
        signOptions = undefined;
      }

      // Carry the stable session jti across rotations (including impersonation)
      // so force-end / logout blacklisting keeps working after /me or /refresh.
      if (options.jti) {
        tokenPayload.jti = options.jti;
      }

      const token = jwt.sign(
        tokenPayload,
        config.JWT_SECRET as Secret,
        signOptions,
      );

      return {
        token,
        jti: options.jti,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.name ? user.name.split(' ')[0] || '' : '',
          lastName: user.name ? user.name.split(' ').slice(1).join(' ') || '' : '',
          phone: user.phone,
          timezone: user.timezone,
          role: user.role,
          emailVerified: user.email_verified !== false,
          organizationId: activeOrgId,
          organizationRole: activeOrgRole,
          preferences: user.preferences,
          twoFactorEnabled: user.two_factor_enabled || false,
          twoFactorBackupCodesRemaining: countBackupCodes(user.two_factor_backup_codes),
        }
      };
    } catch (error) {
      console.error('Token refresh error:', error);
      throw error;
    }
  }

  static async changePassword(userId: string, newPassword: string) {
    try {
      // Hash the new password
      const saltRounds = 12;
      const hashedPassword = await bcrypt.hash(newPassword, saltRounds);

      // Update password and stamp JWT revocation cutoff in one write
      const result = await query(
        'UPDATE users SET password_hash = $1, tokens_revoked_before = NOW(), updated_at = $2 WHERE id = $3',
        [hashedPassword, new Date().toISOString(), userId]
      );

      if (result.rowCount === 0) {
        throw new Error('User not found');
      }

      // Deactivate API keys (sessions are handled by the route — keep current jti)
      try {
        const { deactivateUserApiKeys } = await import('./userCredentialRevocation.js');
        const deactivated = await deactivateUserApiKeys(userId);
        console.info('Password change deactivated API keys:', {
          userId,
          deactivated,
        });
      } catch (apiKeyError) {
        console.error('Password change API key deactivation failed:', apiKeyError);
      }

      return { success: true };
    } catch (error) {
      console.error('Change password error:', error);
      throw error;
    }
  }

  /**
   * Re-authenticate for sensitive security mutations (password change, 2FA disable).
   * Requires the current password; when 2FA is enabled also requires a valid TOTP code.
   */
  static async requireStepUpAuth(
    userId: string,
    password: string,
    totpCode?: string,
  ): Promise<void> {
    const isValid = await this.verifyPassword(userId, password);
    if (!isValid) {
      throw new Error('Current password is incorrect');
    }

    const twoFa = await query(
      'SELECT two_factor_enabled FROM users WHERE id = $1',
      [userId],
    );
    if (twoFa.rows[0]?.two_factor_enabled) {
      await this.verifyTwoFactorCode(userId, totpCode || '');
    }
  }

  static async setup2FA(userId: string) {
    try {
      const userResult = await query('SELECT email FROM users WHERE id = $1', [userId]);
      if (userResult.rows.length === 0) throw new Error('User not found');

      const user = userResult.rows[0];
      const secret = authenticator.generateSecret();
      const otpauth = authenticator.keyuri(user.email, config.COMPANY_BRAND_NAME, secret);
      const qrCode = await QRCode.toDataURL(otpauth);

      // Encrypt at rest; plaintext is only returned to the client for QR / manual entry.
      const encryptedSecret = encryptSecret(secret, 'ssh');
      await query('UPDATE users SET two_factor_secret = $1 WHERE id = $2', [encryptedSecret, userId]);

      return { secret, qrCode };
    } catch (error) {
      console.error('Setup 2FA error:', error);
      throw error;
    }
  }

  static async verify2FASetup(userId: string, token: string) {
    try {
      const result = await query('SELECT two_factor_secret FROM users WHERE id = $1', [userId]);
      if (result.rows.length === 0) throw new Error('User not found');

      const stored = result.rows[0].two_factor_secret;
      if (!stored) throw new Error('2FA not initialized');

      const secret = getTwoFactorSecret(stored);
      const isValid = authenticator.verify({ token, secret });
      if (!isValid) throw new Error('Invalid OTP code');

      // Issue one-time backup codes; store only SHA-256 hashes.
      const { plaintext, hashes } = generateBackupCodeSet();
      await query(
        `UPDATE users
         SET two_factor_enabled = TRUE,
             two_factor_backup_codes = $1::jsonb
         WHERE id = $2`,
        [JSON.stringify(hashes), userId],
      );

      return {
        success: true,
        backupCodes: plaintext,
        backupCodesRemaining: plaintext.length,
      };
    } catch (error) {
      console.error('Verify 2FA setup error:', error);
      throw error;
    }
  }

  /**
   * Verify a TOTP code, or fall back to a single-use backup code.
   * Used by login, password change, 2FA disable, and other step-up callers.
   */
  static async verifyTwoFactorCode(userId: string, token: string) {
    try {
      const result = await query(
        "SELECT two_factor_enabled, two_factor_secret, two_factor_backup_codes FROM users WHERE id = $1",
        [userId],
      );

      if (result.rows.length === 0) {
        throw new Error("User not found");
      }

      const user = result.rows[0];

      if (!user.two_factor_enabled) {
        return { success: true, required: false };
      }

      if (!token?.trim()) {
        throw new Error("Two-factor authentication code is required");
      }

      if (!user.two_factor_secret) {
        throw new Error("2FA configuration error");
      }

      const trimmed = token.trim();
      let totpValid = false;
      try {
        totpValid = authenticator.verify({
          token: trimmed,
          secret: getTwoFactorSecret(user.two_factor_secret),
        });
      } catch {
        totpValid = false;
      }

      if (totpValid) {
        return { success: true, required: true };
      }

      const consumed = await this.consumeBackupCode(userId, trimmed);
      if (consumed) {
        return { success: true, required: true, usedBackupCode: true };
      }

      throw new Error("Invalid authentication code");
    } catch (error) {
      console.error("Verify 2FA code error:", error);
      throw error;
    }
  }

  /**
   * Atomically match + remove one unused backup-code hash.
   * Returns true when a code was consumed.
   */
  static async consumeBackupCode(userId: string, token: string): Promise<boolean> {
    const submittedHash = hashBackupCode(token);
    if (!normalizeBackupCode(token)) {
      return false;
    }

    return transaction(async (client) => {
      const result = await client.query(
        'SELECT two_factor_backup_codes FROM users WHERE id = $1 FOR UPDATE',
        [userId],
      );
      if (result.rows.length === 0) {
        return false;
      }

      const stored = result.rows[0].two_factor_backup_codes;
      const hashes: string[] = Array.isArray(stored)
        ? stored.filter((h: unknown): h is string => typeof h === 'string' && h.length > 0)
        : [];

      let matchIndex = -1;
      for (let i = 0; i < hashes.length; i++) {
        if (timingSafeStringEqual(hashes[i]!, submittedHash)) {
          matchIndex = i;
          break;
        }
      }
      if (matchIndex === -1) {
        return false;
      }

      const remaining = [...hashes.slice(0, matchIndex), ...hashes.slice(matchIndex + 1)];
      await client.query(
        'UPDATE users SET two_factor_backup_codes = $1::jsonb WHERE id = $2',
        [JSON.stringify(remaining), userId],
      );
      return true;
    });
  }

  /** Remaining unused backup codes (count only — never plaintext). */
  static async getBackupCodesRemaining(userId: string): Promise<number> {
    const result = await query(
      'SELECT two_factor_backup_codes FROM users WHERE id = $1',
      [userId],
    );
    if (result.rows.length === 0) {
      throw new Error('User not found');
    }
    return countBackupCodes(result.rows[0].two_factor_backup_codes);
  }

  /**
   * Replace all backup codes after step-up auth (caller must requireStepUpAuth first).
   * Returns plaintext once; only hashes are stored.
   */
  static async regenerateBackupCodes(userId: string) {
    const enabled = await query(
      'SELECT two_factor_enabled FROM users WHERE id = $1',
      [userId],
    );
    if (enabled.rows.length === 0) {
      throw new Error('User not found');
    }
    if (!enabled.rows[0].two_factor_enabled) {
      throw new Error('Two-factor authentication is not enabled');
    }

    const { plaintext, hashes } = generateBackupCodeSet();
    await query(
      'UPDATE users SET two_factor_backup_codes = $1::jsonb WHERE id = $2',
      [JSON.stringify(hashes), userId],
    );

    return {
      backupCodes: plaintext,
      backupCodesRemaining: plaintext.length,
    };
  }

  static async disable2FA(userId: string) {
    try {
      await query(
        `UPDATE users
         SET two_factor_enabled = FALSE,
             two_factor_secret = NULL,
             two_factor_backup_codes = '[]'::jsonb
         WHERE id = $1`,
        [userId]
      );
      return { success: true };
    } catch (error) {
      console.error('Disable 2FA error:', error);
      throw error;
    }
  }
}
