/**
 * X-API-Key Authentication Middleware
 *
 * This middleware provides an alternative authentication method using API keys
 * via the X-API-Key header. It's designed for programmatic access to the API.
 *
 * USAGE:
 * Include the X-API-Key header in your requests:
 *   X-API-Key: sk_live_a1b2c3d4e5f6...
 *
 * The middleware will:
 * 1. Extract the API key from the X-API-Key header
 * 2. Hash the key using SHA-256
 * 3. Look up the hash in the user_api_keys table
 * 4. Set req.user and app.current_user_id for RLS
 * 5. Update last_used_at timestamp
 *
 * PRIORITY:
 * This middleware supports dual authentication:
 * - JWT via Authorization header takes precedence
 * - X-API-Key is used as fallback if no JWT present
 *
 * This allows both traditional users (JWT) and API clients (X-API-Key) to access
 * the same endpoints.
 *
 * ROW-LEVEL SECURITY (RLS):
 * Sets app.current_user_id to enable PostgreSQL RLS policies on the
 * user_api_keys table and any other RLS-protected tables.
 */

import { Request, Response, NextFunction } from 'express';
import { query } from '../../lib/database.js';
import { resolveOrganizationIdForUser } from '../../middleware/auth.js';
import { hashApiKey, validateApiKeyFormat } from '../../lib/secureRandom.js';

/**
 * Extended request interface for API key authentication
 */
export interface ApiKeyRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: string;
    name?: string;
    organizationId?: string;
    isApiKey?: boolean; // Flag to indicate API key auth
    twoFactorEnabled?: boolean;
  };
  userId?: string;
  organizationId?: string;
  apiKeyId?: string; // Track which API key was used
}

/**
 * Parse API key from various sources
 *
 * Checks in order:
 * 1. X-API-Key header (primary)
 * 2. Authorization: Bearer <api-key> (fallback)
 * Query-string API keys are intentionally not supported for security reasons.
 *
 * @returns The API key string or null
 */
function extractApiKey(req: Request): string | null {
  // Check X-API-Key header first (recommended)
  const xApiKey = req.headers['x-api-key'];
  if (xApiKey && typeof xApiKey === 'string') {
    return xApiKey.trim();
  }

  // Check Authorization header (Bearer token)
  const authHeader = req.headers['authorization'];
  if (authHeader) {
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      const token = parts[1];
      // Check if it looks like an API key (not a JWT)
      if (token.startsWith('sk_live_')) {
        return token;
      }
    }
  }

  return null;
}

/**
 * Validate API key and retrieve user information
 *
 * @param apiKey - The API key to validate
 * @returns User object with API key info, or null if invalid
 */
async function validateApiKey(apiKey: string): Promise<{
  userId: string;
  email: string;
  role: string;
  name: string | null;
  activeOrganizationId: string | null;
  apiKeyId: string;
  permissions: Record<string, string[]>;
  twoFactorEnabled: boolean;
} | null> {
  // Validate API key format
  if (!validateApiKeyFormat(apiKey)) {
    console.warn('Invalid API key format provided');
    return null;
  }

  // Hash the API key
  const keyHash = hashApiKey(apiKey);

  // Look up the API key in database
  const result = await query(
    `SELECT
      ak.id AS api_key_id,
      ak.user_id,
      ak.permissions,
      ak.expires_at,
      ak.active,
      u.email,
      u.role,
      u.name,
      u.active_organization_id,
      u.status AS user_status,
      u.email_verified,
      u.two_factor_enabled
     FROM user_api_keys ak
     JOIN users u ON ak.user_id = u.id
     WHERE ak.key_hash = $1`,
    [keyHash]
  );

  if (result.rows.length === 0) {
    console.warn('API key not found in database');
    return null;
  }

  const keyData = result.rows[0];

  // Check if key is active
  if (!keyData.active) {
    console.warn('API key is inactive', { apiKeyId: keyData.api_key_id });
    return null;
  }

  // Reject suspended / inactive owners (admins with suspended status still blocked
  // for API keys — interactive admin sessions are the only admin path).
  if (keyData.user_status && keyData.user_status !== 'active') {
    console.warn('API key owner account is not active', {
      apiKeyId: keyData.api_key_id,
      status: keyData.user_status,
    });
    return null;
  }

  // Unverified accounts must not authenticate via API key.
  if (keyData.email_verified === false) {
    console.warn('API key owner email is unverified', {
      apiKeyId: keyData.api_key_id,
    });
    return null;
  }

  // Check if key has expired
  if (keyData.expires_at) {
    const expiresAt = new Date(keyData.expires_at);
    if (expiresAt < new Date()) {
      console.warn('API key has expired', { apiKeyId: keyData.api_key_id });
      return null;
    }
  }

  return {
    userId: keyData.user_id,
    email: keyData.email,
    role: keyData.role,
    name: keyData.name,
    activeOrganizationId: keyData.active_organization_id ?? null,
    apiKeyId: keyData.api_key_id,
    permissions: keyData.permissions || {},
    twoFactorEnabled: Boolean(keyData.two_factor_enabled),
  };
}

/**
 * Update last_used_at timestamp for an API key
 *
 * @param apiKeyId - The ID of the API key to update
 */
async function updateLastUsedAt(apiKeyId: string): Promise<void> {
  try {
    // request_count_total is bumped in this SAME statement (no second query
    // round-trip) — a running lifetime total only, not time-bucketed
    // analytics (out of scope for this section).
    await query(
      `UPDATE user_api_keys
       SET last_used_at = NOW(),
           request_count_total = request_count_total + 1
       WHERE id = $1`,
      [apiKeyId]
    );
  } catch (error) {
    // Don't fail the request if we can't update last_used_at
    console.error('Failed to update API key last_used_at:', error);
  }
}

/**
 * API Key Authentication Middleware
 *
 * Authenticates requests using X-API-Key header.
 * Sets req.user and app.current_user_id for RLS.
 *
 * This middleware does NOT send responses directly.
 * It sets req.user on success or continues without authentication.
 * Use requireApiKey() middleware to enforce API key authentication.
 */
export const authenticateApiKey = async (
  req: ApiKeyRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    if (typeof req.query.apikey === "string" && req.query.apikey.length > 0) {
      return res.status(400).json({
        success: false,
        error: "Query-string API keys are not allowed. Use the X-API-Key header.",
      });
    }

    const apiKey = extractApiKey(req);

    if (!apiKey) {
      // No API key provided, continue without authentication
      // Other middleware (like authenticateToken) may handle it
      return next();
    }

    // Validate the API key
    const keyData = await validateApiKey(apiKey);

    if (!keyData) {
      return res.status(401).json({
        success: false,
        error: 'Invalid or expired API key',
      });
    }

    // Set app.current_user_id for PostgreSQL RLS
    await query('SELECT set_config($1, $2, true)', [
      'app.current_user_id',
      keyData.userId,
    ]);

    const headerOrgId = req.headers['x-organization-id'] as string | undefined;
    const resolvedOrgId = await resolveOrganizationIdForUser({
      userId: keyData.userId,
      email: keyData.email,
      role: keyData.role,
      activeOrganizationId: keyData.activeOrganizationId,
      headerOrgId,
    });

    // Set req.user for downstream middleware.
    // H9: platform-admin API keys are treated as non-admin for org scoping so
    // they cannot use id-only / cross-tenant bypasses on customer routes.
    // Interactive admin JWTs retain role=admin; /api/admin/* still denies API keys (S-01).
    const scopedRole = keyData.role === 'admin' ? 'user' : keyData.role;
    req.user = {
      id: keyData.userId,
      email: keyData.email,
      role: scopedRole,
      name: keyData.name || undefined,
      organizationId: resolvedOrgId,
      isApiKey: true, // Flag to indicate API key authentication
      twoFactorEnabled: keyData.twoFactorEnabled,
    };
    req.userId = keyData.userId;
    req.organizationId = resolvedOrgId;
    (req as any).apiKeyId = keyData.apiKeyId;
    (req as any).apiKeyPermissions = keyData.permissions || {};

    const { enforceSecurityParity } = await import('../../middleware/securityParity.js');
    const blocked = await enforceSecurityParity(req as any, res);
    if (blocked) return;

    // Update last_used_at timestamp asynchronously
    updateLastUsedAt(keyData.apiKeyId).catch((error) => {
      console.error('Failed to update API key last_used_at:', error);
    });

    next();
  } catch (error) {
    console.error('API key authentication error:', error);
    return res.status(500).json({
      success: false,
      error: 'Authentication failed',
    });
  }
};

/**
 * Require API Key Authentication Middleware
 *
 * Enforces that the request is authenticated via API key.
 * Rejects requests without a valid X-API-Key header.
 *
 * Use this on endpoints that should ONLY accept API key authentication,
 * not JWT authentication.
 */
export const requireApiKey = async (
  req: ApiKeyRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.user?.isApiKey) {
    return res.status(401).json({
      success: false,
      error: 'API key authentication required',
    });
  }
  next();
};

/**
 * Require API Key Permissions Middleware
 *
 * When the request is authenticated via API key with a non-empty permissions
 * object, enforces that the key grants the listed resource actions.
 * JWT / cookie sessions pass through. Empty/`{}` permissions keep full
 * customer access (legacy keys).
 *
 * @param resource - The resource to check (e.g., 'vps', 'billing')
 * @param actions - Array of required actions (e.g., ['read', 'create'])
 *
 * @example
 * router.get('/api/vps', requireApiKeyPermission('vps', ['read']), handler);
 */
export const requireApiKeyPermission = (
  resource: string,
  actions: string[]
) => {
  return async (req: ApiKeyRequest, res: Response, next: NextFunction) => {
    // Interactive sessions are authorized by role / org membership, not key perms.
    if (!req.user?.isApiKey) {
      return next();
    }

    const permissions =
      ((req as any).apiKeyPermissions as Record<string, string[]> | undefined) ||
      {};

    // Legacy keys with empty permissions retain full customer access.
    if (!permissions || Object.keys(permissions).length === 0) {
      return next();
    }

    const resourcePermissions = permissions[resource] || [];
    const hasPermission = actions.every((action) =>
      resourcePermissions.includes(action)
    );

    if (!hasPermission) {
      return res.status(403).json({
        success: false,
        error: `Insufficient permissions. Required: ${resource}:${actions.join(', ')}`,
        code: 'API_KEY_PERMISSION_DENIED',
      });
    }

    next();
  };
};

/**
 * Map an /api path + HTTP method to a resource/action pair for API-key
 * permission enforcement. Returns null for unmapped public/auth paths
 * (those either require no auth or are gated elsewhere).
 */
export function resolveApiKeyPermissionRequirement(
  method: string,
  path: string,
): { resource: string; actions: string[] } | null {
  const normalized = path.split('?')[0] || path;
  const verb = method.toUpperCase();
  const action =
    verb === 'GET' || verb === 'HEAD'
      ? 'read'
      : verb === 'POST'
        ? 'create'
        : verb === 'DELETE'
          ? 'delete'
          : 'update';

  const rules: Array<{ prefix: string; resource: string }> = [
    { prefix: '/api/vps', resource: 'vps' },
    { prefix: '/api/payments', resource: 'billing' },
    { prefix: '/api/invoices', resource: 'billing' },
    { prefix: '/api/egress', resource: 'billing' },
    { prefix: '/api/hosting', resource: 'hosting' },
    { prefix: '/api/ssh-keys', resource: 'ssh_keys' },
    { prefix: '/api/support', resource: 'support' },
    { prefix: '/api/organizations', resource: 'organizations' },
    { prefix: '/api/api-keys', resource: 'api_keys' },
    { prefix: '/api/activity', resource: 'activity' },
    { prefix: '/api/activities', resource: 'activity' },
    { prefix: '/api/notifications', resource: 'notifications' },
    { prefix: '/api/notes', resource: 'notes' },
  ];

  for (const rule of rules) {
    if (
      normalized === rule.prefix ||
      normalized.startsWith(`${rule.prefix}/`)
    ) {
      if (
        (normalized === '/api/vps/status' ||
          normalized === '/api/hosting/status') &&
        action === 'read'
      ) {
        return null;
      }
      return { resource: rule.resource, actions: [action] };
    }
  }

  return null;
}

/**
 * Global middleware: when an API key has a non-empty permissions object,
 * enforce path→resource mapping. Mount after authenticateApiKey.
 */
export const enforceApiKeyRoutePermissions = (
  req: ApiKeyRequest,
  res: Response,
  next: NextFunction,
) => {
  if (!req.user?.isApiKey) {
    return next();
  }

  const permissions =
    ((req as any).apiKeyPermissions as Record<string, string[]> | undefined) ||
    {};

  if (!permissions || Object.keys(permissions).length === 0) {
    return next();
  }

  const rawPath = (req.originalUrl || req.url || req.path || '').split('?')[0];
  const fullPath = rawPath.startsWith('/api') ? rawPath : `/api${rawPath}`;

  const requirement = resolveApiKeyPermissionRequirement(req.method, fullPath);

  if (!requirement) {
    if (
      fullPath === '/api/auth/me' ||
      fullPath === '/api/auth/refresh' ||
      fullPath.startsWith('/api/theme') ||
      fullPath.startsWith('/api/health') ||
      fullPath.startsWith('/api/site-status')
    ) {
      return next();
    }
    return res.status(403).json({
      success: false,
      error: 'API key does not grant access to this endpoint',
      code: 'API_KEY_PERMISSION_DENIED',
    });
  }

  const resourcePermissions = permissions[requirement.resource] || [];
  const hasPermission = requirement.actions.every((action) =>
    resourcePermissions.includes(action)
  );

  if (!hasPermission) {
    return res.status(403).json({
      success: false,
      error: `Insufficient permissions. Required: ${requirement.resource}:${requirement.actions.join(', ')}`,
      code: 'API_KEY_PERMISSION_DENIED',
    });
  }

  next();
};

/**
 * Linode-backed compute prefixes. Every non-GET request under these prefixes
 * is dashboard-only for API keys. Mirror this list in
 * scripts/lib/api-docs-surface.mjs (x-dashboard-only / dashboardOnly / client).
 */
const COMPUTE_RESOURCE_PREFIXES = [
  '/api/vps',
  '/api/platform',
  '/api/reserved-ips',
  '/api/firewalls',
];

/**
 * Global middleware: API keys are read-only for Linode-backed compute.
 *
 * GVPS does not permit reselling its Linode integration, so programmatic
 * creation/modification of compute resources (VPS and App Platform servers,
 * volumes, disks, firewalls, reserved IPs) via sk_live_* API keys is denied.
 * Interactive dashboard sessions (JWT/cookie) pass through untouched, and
 * GET/HEAD/OPTIONS stay scriptable for monitoring. Applies unconditionally
 * to every API key — the per-key permissions system cannot be used here
 * because legacy keys with an empty permissions object bypass it.
 * Mount after authenticateApiKey (e.g. in api/app.ts, next to
 * enforceApiKeyRoutePermissions).
 */
export const rejectApiKeyComputeMutations = (
  req: ApiKeyRequest,
  res: Response,
  next: NextFunction,
) => {
  if (!req.user?.isApiKey) {
    return next();
  }

  const verb = req.method.toUpperCase();
  if (verb === 'GET' || verb === 'HEAD' || verb === 'OPTIONS') {
    return next();
  }

  const rawPath = (req.originalUrl || req.url || req.path || '').split('?')[0];
  const fullPath = rawPath.startsWith('/api') ? rawPath : `/api${rawPath}`;

  const isCompute = COMPUTE_RESOURCE_PREFIXES.some(
    (prefix) => fullPath === prefix || fullPath.startsWith(`${prefix}/`),
  );

  if (!isCompute) {
    return next();
  }

  return res.status(403).json({
    success: false,
    error:
      'API keys cannot create or modify compute resources (servers, volumes, disks, firewalls, reserved IPs). Manage these from the dashboard. API keys remain available for hosting, billing, and read-only access.',
    code: 'API_KEY_COMPUTE_MUTATION_DENIED',
  });
};

/**
 * Dual Authentication Middleware
 *
 * Accepts either JWT (Authorization header) or API key (X-API-Key header).
 * Sets req.user and app.current_user_id for RLS.
 *
 * This is the recommended middleware for most endpoints.
 */
export const authenticateDual = async (
  req: ApiKeyRequest,
  res: Response,
  next: NextFunction
) => {
  // Check if already authenticated by JWT (authenticateToken middleware)
  if (req.user && !req.user.isApiKey) {
    return next();
  }

  // Try API key authentication
  return authenticateApiKey(req, res, next);
};

export default authenticateApiKey;
