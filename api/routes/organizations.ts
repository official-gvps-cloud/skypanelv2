/**
 * Organization management routes.
 *
 * Handles CRUD operations for organizations, member management, invitations,
 * roles and permissions, and organization-level billing (wallet, egress credits).
 *
 * @module api/routes/organizations
 */

import express, { Response, NextFunction } from 'express';
import { authenticateToken, AuthenticatedRequest } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permissions.js';
import { query } from '../lib/database.js';
import { InvitationService } from '../services/invitations.js';
import { ActivityFeedService } from '../services/activityFeed.js';
import { EgressBillingService } from '../services/egressBillingService.js';
import { ALL_PERMISSIONS, PREDEFINED_ROLES, RoleService } from '../services/roles.js';
import {
  getEgressCreditBalanceDetails,
  getEgressCreditPurchaseHistory,
  getAvailableCreditPacks,
} from '../services/egressCreditService.js';
import { sendSafeErrorResponse } from '../lib/errorHandling.js';
import { logActivity } from '../services/activityLogger.js';
import { createCustomRateLimiter } from "../middleware/rateLimiting.js";
import { ACTIVE_TICKET_STATUSES } from "../lib/ticketFilters.js";

const router = express.Router();
const organizationMutationRateLimiter = createCustomRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxRequests: 80,
  userType: "authenticated",
});

/**
 * Builds a permission map object from an array of granted permissions.
 *
 * Creates an object with all possible permissions as keys, setting granted
 * permissions to true and others to false. Used for role editing UI.
 *
 * @param permissions - Array of permission strings the user has
 * @returns Object mapping each permission to its granted state
 */
const buildPermissionMap = (permissions: string[] = []) => {
  const permissionMap: Record<string, boolean> = {};
  ALL_PERMISSIONS.forEach((permission) => {
    permissionMap[permission] = false;
  });

  permissions.forEach((permission) => {
    if (permission in permissionMap) permissionMap[permission] = true;
  });

  return permissionMap;
};

/**
 * Middleware that checks if the user has admin/owner access to the organization.
 *
 * Validates the organization ID format, checks membership, and verifies the user
 * has either 'owner' role, 'admin' role, or 'members_manage' permission.
 * System admins (user.role === 'admin') bypass all checks.
 *
 * @param req - Authenticated request with user and params.id (organization ID)
 * @param res - Express response
 * @param next - Express next function
 * @returns 400 if invalid org ID, 401 if not authenticated, 403 if access denied
 */
const requireOrgAccess = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const { id } = req.params;
  const user = req.user;

  // Validate UUID format
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(id)) {
    return res.status(400).json({ error: 'Invalid organization ID format' });
  }

  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Check if user is member of the organization with sufficient role
  try {
    const result = await query(
      `SELECT om.role, r.permissions, r.name as role_name
       FROM organization_members om
       LEFT JOIN organization_roles r ON om.role_id = r.id
       WHERE om.organization_id = $1 AND om.user_id = $2`,
      [id, user.id]
    );

    if (result.rows.length === 0) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const member = result.rows[0];
    const roleName = member.role_name || member.role;
    
    // Check if user has admin or owner role
    if (roleName === 'owner' || roleName === 'admin') {
      return next();
    }

    // Check if user has custom role with members_manage permission
    if (member.permissions) {
      const permissions = RoleService.parsePermissions(member.permissions);
      
      if (permissions.includes('members_manage')) {
        return next();
      }
    }

    return res.status(403).json({ error: 'Insufficient permissions' });
  } catch (error) {
    console.error('Organization access check failed:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// ---------------------------------------------------------------------------
// Public invitation endpoints — token is the secret; must stay ABOVE
// router.use(authenticateToken) so invitees can open email links logged out.
// ---------------------------------------------------------------------------

// GET /invitations/:token - Validate invitation (public, no auth required)
router.get('/invitations/:token', async (req: AuthenticatedRequest, res: Response) => {
  const { token } = req.params;

  try {
    const invitation = await InvitationService.validateInvitation(token);
    res.json(invitation);
  } catch (error) {
    console.error('Failed to validate invitation:', error);
    const message = error instanceof Error ? error.message : 'Failed to validate invitation';
    res.status(400).json({ error: message });
  }
});

// POST /invitations/:token/decline - Decline invitation (public; token proves intent)
router.post('/invitations/:token/decline', async (req: AuthenticatedRequest, res: Response) => {
  const { token } = req.params;

  try {
    await InvitationService.declineInvitation(token);
    res.json({ message: 'Invitation declined successfully' });
  } catch (error) {
    console.error('Failed to decline invitation:', error);
    const message = error instanceof Error ? error.message : 'Failed to decline invitation';
    res.status(400).json({ error: message });
  }
});

// Middleware to check if user is a member of the organization
const checkOrganizationMembership = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const { id } = req.params;
  const user = req.user;

  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const result = await query(
      'SELECT id FROM organization_members WHERE organization_id = $1 AND user_id = $2',
      [id, user.id]
    );

    if (result.rows.length === 0) {
      return res.status(403).json({ error: 'Not a member of this organization' });
    }

    next();
  } catch (error) {
    console.error('Organization membership check failed:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

router.use(authenticateToken);
router.use((req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method.toUpperCase())) {
    organizationMutationRateLimiter(req, res, next);
    return;
  }
  next();
});

// GET /resources - List resources across all organizations
router.get('/resources', async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Authentication required' });

  try {
    let orgs = [];

    const result = await query(
      `SELECT o.id, o.name 
       FROM organizations o
       JOIN organization_members om ON o.id = om.organization_id
       WHERE om.user_id = $1
       ORDER BY o.name ASC`,
      [user.id]
    );
    orgs = result.rows;

    const orgIds = orgs.map((o: any) => o.id);

    const allMembers = new Map();
    const allVps = new Map();
    const allTickets = new Map();
    const allSshKeys = new Map();
    const allHostingSubscriptions = new Map();
    const allPlatformServers = new Map();

    if (orgIds.length > 0) {
      const [membersResult, vpsResult, ticketResult, sshKeyResult, hostingResult, platformResult] = await Promise.all([
        query(
          `SELECT om.organization_id, om.role_id, r.permissions, om.role as legacy_role
           FROM organization_members om
           LEFT JOIN organization_roles r ON om.role_id = r.id
           WHERE om.organization_id = ANY($1) AND om.user_id = $2`,
          [orgIds, user.id]
        ),
        query(
          `SELECT * FROM (
             SELECT v.organization_id, v.id, v.label, v.status, v.ip_address, v.plan_id, v.created_at, v.configuration,
                    p.name as plan_name,
                    ROW_NUMBER() OVER(PARTITION BY v.organization_id ORDER BY v.created_at DESC) as rn
             FROM vps_instances v
             LEFT JOIN LATERAL (
               SELECT name
               FROM vps_plans p
               WHERE p.id::text = v.plan_id OR p.provider_plan_id = v.plan_id
               ORDER BY (p.id::text = v.plan_id)::int DESC, p.created_at DESC
               LIMIT 1
             ) p ON true
             WHERE v.organization_id = ANY($1)
               AND v.status <> 'deleted'
               AND COALESCE(v.configuration->>'billingMode','') <> 'platform_included'
           ) t WHERE rn <= 5
           ORDER BY organization_id, rn ASC`,
          [orgIds]
        ),
        query(
          `SELECT * FROM (
             SELECT id, organization_id, subject, status, priority, category, created_at,
                    ROW_NUMBER() OVER(PARTITION BY organization_id ORDER BY created_at DESC) as rn
             FROM support_tickets
             WHERE organization_id = ANY($1)
           ) t WHERE rn <= 5
           ORDER BY organization_id, rn ASC`,
          [orgIds]
        ),
        query(
          `SELECT * FROM (
             SELECT id, organization_id, name, fingerprint, linode_key_id, created_at, updated_at,
                    ROW_NUMBER() OVER(PARTITION BY organization_id ORDER BY created_at DESC) as rn
             FROM user_ssh_keys
             WHERE organization_id = ANY($1)
           ) t WHERE rn <= 5
           ORDER BY organization_id, rn ASC`,
          [orgIds]
        ),
        query(
          `SELECT hs.id, hs.organization_id, hs.domain, hs.status, hs.next_billing_at,
                    hs.last_billed_at, hs.created_at, hp.name AS plan_name,
                    hp.price_monthly
             FROM hosting_subscriptions hs
             LEFT JOIN hosting_plans hp ON hp.id = hs.plan_id
             WHERE hs.organization_id = ANY($1)
             ORDER BY hs.organization_id, hs.created_at DESC`,
          [orgIds]
        ),
        query(
          `SELECT * FROM (
             SELECT s.organization_id, s.id, s.label, s.status, s.region, s.deploy_type, s.rdns_hostname,
                    s.ipv4, s.period_end, s.cancel_at_period_end, s.created_at, p.name AS plan_name,
                    p.price_monthly,
                    ROW_NUMBER() OVER(PARTITION BY s.organization_id ORDER BY s.created_at DESC) as rn
             FROM platform_servers s
             LEFT JOIN platform_plans p ON p.id = s.plan_id
             WHERE s.organization_id = ANY($1) AND s.status <> 'destroyed'
           ) t WHERE rn <= 5
           ORDER BY organization_id, rn ASC`,
          [orgIds]
        )
      ]);

      membersResult.rows.forEach(m => allMembers.set(m.organization_id, m));
      vpsResult.rows.forEach(v => {
        const arr = allVps.get(v.organization_id) || [];
        const { rn, organization_id, ...vpsData } = v;
        arr.push(vpsData);
        allVps.set(v.organization_id, arr);
      });
      ticketResult.rows.forEach(t => {
        const arr = allTickets.get(t.organization_id) || [];
        const { rn, organization_id, ...ticketData } = t;
        arr.push(ticketData);
        allTickets.set(t.organization_id, arr);
      });
      sshKeyResult.rows.forEach(s => {
        const arr = allSshKeys.get(s.organization_id) || [];
        const { rn, organization_id, ...sshData } = s;
        arr.push(sshData);
        allSshKeys.set(s.organization_id, arr);
      });
      hostingResult.rows.forEach(h => {
        const arr = allHostingSubscriptions.get(h.organization_id) || [];
        arr.push({
          id: h.id,
          domain: h.domain,
          status: h.status,
          next_billing_at: h.next_billing_at,
          last_billed_at: h.last_billed_at,
          created_at: h.created_at,
          plan_name: h.plan_name,
          price_monthly: h.price_monthly,
        });
        allHostingSubscriptions.set(h.organization_id, arr);
      });
      platformResult.rows.forEach((row: any) => {
        const arr = allPlatformServers.get(row.organization_id) || [];
        const { rn, organization_id, ...server } = row;
        arr.push(server);
        allPlatformServers.set(organization_id, arr);
      });
    }

    // Pre-fetch member role permissions for all orgs in one query
    const memberRolesResult = await query(
      `SELECT organization_id, permissions FROM organization_roles
       WHERE organization_id = ANY($1) AND name = 'member' AND is_custom = false`,
      [orgIds]
    );
    const memberRolePerms = new Map<string, string[]>();
    memberRolesResult.rows.forEach((row: any) => {
      const perms = Array.isArray(row.permissions)
        ? row.permissions
        : JSON.parse(row.permissions || '[]');
      memberRolePerms.set(row.organization_id, perms);
    });

    const resources = orgs.map((org: any) => {
      const permissions = buildPermissionMap();

      const member = allMembers.get(org.id);
      if (member) {
        const fallbackPerms = member.legacy_role === 'member'
          ? memberRolePerms.get(org.id) || PREDEFINED_ROLES.member
          : PREDEFINED_ROLES[member.legacy_role as keyof typeof PREDEFINED_ROLES] || [];
        const effectivePerms = member.role_id
          ? RoleService.parsePermissions(member.permissions)
          : fallbackPerms;

        effectivePerms.forEach((p: string) => {
          if (p in permissions) (permissions as any)[p] = true;
        });
      }

      return {
        organization_id: org.id,
        organization_name: org.name,
        permissions,
        vps_instances: permissions.vps_view ? (allVps.get(org.id) || []) : [],
        ssh_keys: permissions.ssh_keys_view ? (allSshKeys.get(org.id) || []) : [],
        tickets: permissions.tickets_view ? (allTickets.get(org.id) || []) : [],
        hosting_subscriptions: permissions.hosting_view ? (allHostingSubscriptions.get(org.id) || []) : [],
        platform_servers: permissions.platform_view ? (allPlatformServers.get(org.id) || []) : [],
      };
    });

    res.json({ resources });
  } catch (error) {
    console.error('Failed to fetch organization resources:', error);
    res.status(500).json({ error: 'Failed to fetch organization resources' });
  }
});

router.get('/:id/egress', checkOrganizationMembership, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  const { id } = req.params;

  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const month =
      typeof req.query.month === 'string' ? req.query.month : undefined;
    const overview = await EgressBillingService.getOrganizationOverview(id, month);

    res.json({ overview });
  } catch (error) {
    console.error('Failed to fetch organization egress overview:', error);
    res.status(500).json({ error: 'Failed to fetch organization egress overview' });
  }
});

// Middleware to check egress_view permission
const checkEgressViewPermission = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const { id } = req.params;
  const user = req.user;

  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Platform admins can view everything
  if (user.role === 'admin') {
    return next();
  }

  try {
    const hasPermission = await RoleService.checkPermission(user.id, id, 'egress_view');
    if (!hasPermission) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  } catch (error) {
    console.error('Permission check failed:', error);
    return res.status(500).json({ error: 'Permission check failed' });
  }
};

// Middleware to check egress_manage permission
const checkEgressManagePermission = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const { id } = req.params;
  const user = req.user;

  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Platform admins can manage everything
  if (user.role === 'admin') {
    return next();
  }

  try {
    const hasPermission = await RoleService.checkPermission(user.id, id, 'egress_manage');
    if (!hasPermission) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  } catch (error) {
    console.error('Permission check failed:', error);
    return res.status(500).json({ error: 'Permission check failed' });
  }
};

// GET /:id/egress/credits - Get organization's egress credit balance and purchase history
router.get('/:id/egress/credits', checkEgressViewPermission, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const limit = parseInt(req.query.limit as string) || 20;

  try {
    const balanceDetails = await getEgressCreditBalanceDetails(id);
    const history = await getEgressCreditPurchaseHistory(id, 1, limit);

    res.json({
      success: true,
      data: {
        organizationId: id,
        creditsGb: balanceDetails.creditsGb,
        warning: balanceDetails.warning,
        refundRateUsdPerGb: balanceDetails.refundRateUsdPerGb,
        maxRefundableUsd: balanceDetails.maxRefundableUsd,
        purchaseHistory: history.purchases,
        pagination: {
          total: history.total,
          page: history.page,
          limit: history.limit,
          totalPages: history.totalPages,
        },
      },
    });
  } catch (error) {
    console.error('Failed to get egress credits:', error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to get egress credits' });
  }
});

// GET /:id/egress/credits/packs - Get available credit packs
router.get('/:id/egress/credits/packs', checkEgressViewPermission, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const packs = await getAvailableCreditPacks();

    res.json({
      success: true,
      data: packs,
    });
  } catch (error) {
    console.error('Failed to get credit packs:', error);
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to get credit packs' });
  }
});

// REMOVED: POST /:id/egress/credits/purchase and /purchase/complete
// (PayPal-funded egress pack purchases). Egress credits are wallet-funded
// only now — top up the wallet via crypto (PayRam) on /billing, then
// purchase packs with wallet balance through the wallet purchase endpoint.

// GET / - List user's organizations with stats
router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Authentication required' });

  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 12;
    const offset = (page - 1) * limit;

    const countResult = await query(
      `SELECT COUNT(*) as count
       FROM organizations o
       JOIN organization_members om ON o.id = om.organization_id
       WHERE om.user_id = $1`,
      [user.id]
    );
    const totalCount = parseInt(countResult.rows[0].count);

    const result = await query(
      `SELECT o.id, o.name, o.slug, o.created_at, om.role as member_role, 
              COALESCE(r.permissions, '[]'::jsonb) as role_permissions,
              om.created_at as joined_at
       FROM organizations o
       JOIN organization_members om ON o.id = om.organization_id
       LEFT JOIN organization_roles r ON om.role_id = r.id
       WHERE om.user_id = $1
       ORDER BY o.created_at DESC
       LIMIT $2 OFFSET $3`,
      [user.id, limit, offset]
    );
    const orgs = result.rows;

    // Batch query counts for all returned orgs to avoid N+1 queries
    const orgIds = orgs.map((o: any) => o.id);

    const vpsCountsMap = new Map();
    const ticketCountsMap = new Map();
    const sshKeyCountsMap = new Map();
    const memberCountsMap = new Map();
    const hostingCountsMap = new Map();
    const platformCountsMap = new Map();

    if (orgIds.length > 0) {
      const [vpsCounts, ticketCounts, sshKeyCounts, memberCounts, hostingCounts, platformCounts] = await Promise.all([
        // Live fleet count (excludes soft-deleted audit rows), matching GET /api/vps and /resources.
        query(
          `SELECT organization_id, COUNT(*) as count
           FROM vps_instances
           WHERE organization_id = ANY($1)
             AND status <> 'deleted'
             AND COALESCE(configuration->>'billingMode','') <> 'platform_included'
           GROUP BY organization_id`,
          [orgIds],
        ),
        // ticket_count is the open/active queue (open + in_progress), matching the
        // Organizations "Open and active tickets" stat and ACTIVE_TICKET_STATUSES.
        query(
          `SELECT organization_id, COUNT(*) as count
           FROM support_tickets
           WHERE organization_id = ANY($1)
             AND status = ANY($2::text[])
           GROUP BY organization_id`,
          [orgIds, [...ACTIVE_TICKET_STATUSES]],
        ),
        query('SELECT organization_id, COUNT(*) as count FROM user_ssh_keys WHERE organization_id = ANY($1) GROUP BY organization_id', [orgIds]),
        query('SELECT organization_id, COUNT(*) as count FROM organization_members WHERE organization_id = ANY($1) GROUP BY organization_id', [orgIds]),
        query('SELECT organization_id, COUNT(*) as count FROM hosting_subscriptions WHERE organization_id = ANY($1) AND status = \'active\' GROUP BY organization_id', [orgIds]),
        query(`SELECT organization_id, COUNT(*) as count FROM platform_servers WHERE organization_id = ANY($1) AND status <> 'destroyed' GROUP BY organization_id`, [orgIds])
      ]);

      vpsCounts.rows.forEach(row => {
        vpsCountsMap.set(row.organization_id, Number.parseInt(row.count, 10));
      });
      ticketCounts.rows.forEach(row => {
        ticketCountsMap.set(row.organization_id, Number.parseInt(row.count, 10));
      });
      sshKeyCounts.rows.forEach(row => {
        sshKeyCountsMap.set(row.organization_id, Number.parseInt(row.count, 10));
      });
      memberCounts.rows.forEach(row => {
        memberCountsMap.set(row.organization_id, Number.parseInt(row.count, 10));
      });
      hostingCounts.rows.forEach(row => {
        hostingCountsMap.set(row.organization_id, Number.parseInt(row.count, 10));
      });
      platformCounts.rows.forEach(row => {
        platformCountsMap.set(row.organization_id, Number.parseInt(row.count, 10));
      });
    }

    const enrichedOrgs = orgs.map((org: any) => ({
      ...org,
      stats: {
        vps_count: vpsCountsMap.has(org.id) ? vpsCountsMap.get(org.id) : 0,
        ticket_count: ticketCountsMap.has(org.id) ? ticketCountsMap.get(org.id) : 0,
        ssh_key_count: sshKeyCountsMap.has(org.id) ? sshKeyCountsMap.get(org.id) : 0,
        hosting_count: hostingCountsMap.has(org.id) ? hostingCountsMap.get(org.id) : 0,
        platform_count: platformCountsMap.has(org.id) ? platformCountsMap.get(org.id) : 0,
        member_count: memberCountsMap.has(org.id) ? memberCountsMap.get(org.id) : 0
      }
    }));

    res.json({ 
      organizations: enrichedOrgs,
      pagination: {
        page,
        limit,
        total: totalCount,
        totalPages: Math.ceil(totalCount / limit)
      }
    });
  } catch (error) {
    console.error('Failed to fetch organizations:', error);
    res.status(500).json({ error: 'Failed to fetch organizations' });
  }
});

// GET /all - List all organizations (admin only)
router.get('/all', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user) return res.status(401).json({ error: 'Authentication required' });
  
  // Check if user is admin
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }

  try {
    const result = await query(
      `SELECT id, name, slug, created_at
       FROM organizations
       ORDER BY name ASC`
    );
    
    res.json({ organizations: result.rows });
  } catch (error) {
    console.error('Failed to fetch all organizations:', error);
    res.status(500).json({ error: 'Failed to fetch organizations' });
  }
});

// PUT /:id - Update organization settings
router.put('/:id', requirePermission('settings_manage'), async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { name } = req.body;

  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Organization name is required' });
  }

  try {
    const result = await query(
      `UPDATE organizations
       SET name = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, updated_at`,
      [id, name.trim()]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found' });
    }

    res.json({
      message: 'Organization updated',
      organization: result.rows[0],
    });
  } catch (error) {
    console.error('Failed to update organization:', error);
    res.status(500).json({ error: 'Failed to update organization' });
  }
});

// GET /:id/members
router.get('/:id/members', checkOrganizationMembership, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  try {
    const result = await query(
      `SELECT u.id, u.email, u.name, om.role_id, r.name as role_name, om.created_at as joined_at
       FROM organization_members om
       JOIN users u ON om.user_id = u.id
       LEFT JOIN organization_roles r ON om.role_id = r.id
       WHERE om.organization_id = $1
       ORDER BY om.created_at DESC`,
      [id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Failed to fetch members:', error);
    res.status(500).json({ error: 'Failed to fetch members' });
  }
});

// POST /:id/members (Add by email)
router.post('/:id/members', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { email, role } = req.body;

  if (!email) {
    return res.status(400).json({ error: 'Email is required' });
  }

  const validRoles = ['admin', 'member'];
  const newRole = validRoles.includes(role) ? role : 'member';

  try {
    const user = req.user;
    // 1. Find user by email
    const userResult = await query('SELECT id, name FROM users WHERE email = $1', [email]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    const userId = userResult.rows[0].id;
    const userName = userResult.rows[0].name || email;

    // 2. Get organization name
    const orgResult = await query('SELECT name FROM organizations WHERE id = $1', [id]);
    const orgName = orgResult.rows[0]?.name || 'the organization';

    // 3. Add to organization
    const insertResult = await query(
      `INSERT INTO organization_members (organization_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, user_id) DO NOTHING`,
      [id, userId, newRole]
    );

    if (insertResult.rowCount === 0) {
        return res.status(409).json({ error: 'User is already a member of this organization' });
    }

    await ActivityFeedService.createActivity({
      userId,
      organizationId: id,
      type: 'member_added',
      title: `You have been added to ${orgName}`,
      description: `${user?.name || 'An admin'} has added you to ${orgName} as a ${newRole}.`,
      data: {
        organizationName: orgName,
        roleName: newRole,
        addedBy: user?.name || 'An admin'
      }
    });

    const membersResult = await query(
      `SELECT om.user_id
       FROM organization_members om
       WHERE om.organization_id = $1 AND om.user_id != $2`,
      [id, userId]
    );

    for (const member of membersResult.rows) {
      await ActivityFeedService.createActivity({
        userId: member.user_id,
        organizationId: id,
        type: 'member_joined',
        title: `${userName} has joined ${orgName}`,
        description: `${userName} has been added to ${orgName} as a ${newRole}.`,
        data: {
          userId,
          userName,
          organizationName: orgName,
          roleName: newRole,
          addedBy: user?.name || 'An admin'
        }
      });
    }

    res.status(201).json({ message: 'Member added successfully' });
  } catch (error) {
    console.error('Failed to add member:', error);
    res.status(500).json({ error: 'Failed to add member' });
  }
});

// PUT /:id/members/:userId (Update role)
router.put('/:id/members/:userId', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id, userId } = req.params;
  const { role, roleId } = req.body;

  try {
    const user = req.user;
    const memberCheck = await query(
      `SELECT role, role_id FROM organization_members WHERE organization_id = $1 AND user_id = $2`,
      [id, userId]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Member not found' });
    }

    // Get requester's role to check for ownership transfer authorization
    const requesterRoleResult = await query(
      `SELECT om.role, r.name as role_name
       FROM organization_members om
       LEFT JOIN organization_roles r ON om.role_id = r.id
       WHERE om.organization_id = $1 AND om.user_id = $2`,
      [id, req.user!.id]
    );

    const requesterRoleName = requesterRoleResult.rows[0]?.role_name || 
                              requesterRoleResult.rows[0]?.role;

    const oldRole = memberCheck.rows[0].role;
    const oldRoleId = memberCheck.rows[0].role_id;
    let updateField, updateValue, newRoleDisplay, oldRoleDisplay;

    // Handle new role_id system
    if (roleId) {
      // Validate that the role exists and belongs to this organization
      const roleCheck = await query(
        `SELECT name FROM organization_roles WHERE id = $1 AND organization_id = $2`,
        [roleId, id]
      );

      if (roleCheck.rows.length === 0) {
        return res.status(400).json({ error: 'Invalid role' });
      }

      const targetRoleName = roleCheck.rows[0].name;

      // Ownership transfer authorization check
      if (targetRoleName === 'owner' && requesterRoleName !== 'owner') {
        return res.status(403).json({ 
          error: 'Only the organization owner can transfer ownership' 
        });
      }

      // Check if trying to demote the last owner
      const ownerRoleCheck = await query(
        `SELECT id FROM organization_roles WHERE name = 'owner' AND organization_id = $1`,
        [id]
      );

      if (oldRoleId === ownerRoleCheck.rows[0]?.id && roleId !== oldRoleId) {
        const ownerCount = await query(
          `SELECT COUNT(*) as count FROM organization_members om
           JOIN organization_roles r ON om.role_id = r.id
           WHERE om.organization_id = $1 AND r.name = 'owner'`,
          [id]
        );
        if (parseInt(ownerCount.rows[0].count) <= 1) {
          return res.status(400).json({ error: 'Cannot demote the last owner' });
        }
      }

      updateField = 'role_id';
      updateValue = roleId;
      newRoleDisplay = roleCheck.rows[0].name;

      // Get old role name for activity feed
      if (oldRoleId) {
        const oldRoleNameCheck = await query(
          `SELECT name FROM organization_roles WHERE id = $1`,
          [oldRoleId]
        );
        oldRoleDisplay = oldRoleNameCheck.rows[0]?.name || oldRole;
      } else {
        oldRoleDisplay = oldRole;
      }
    }
    // Handle legacy role system
    else if (role) {
      const validRoles = ['admin', 'member', 'owner'];
      if (!validRoles.includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }

      // Ownership transfer authorization check for legacy system
      if (role === 'owner' && requesterRoleName !== 'owner') {
        return res.status(403).json({ 
          error: 'Only the organization owner can transfer ownership' 
        });
      }

      if (role !== 'owner' && oldRole === 'owner') {
        const ownerCount = await query(
          `SELECT COUNT(*) as count FROM organization_members WHERE organization_id = $1 AND role = 'owner'`,
          [id]
        );
        if (parseInt(ownerCount.rows[0].count) <= 1) {
          return res.status(400).json({ error: 'Cannot demote the last owner' });
        }
      }

      updateField = 'role';
      updateValue = role;
      newRoleDisplay = role;
      oldRoleDisplay = oldRole;
    } else {
      return res.status(400).json({ error: 'Either role or roleId must be provided' });
    }

    const result = await query(
      `UPDATE organization_members
       SET ${updateField} = $1
       WHERE organization_id = $2 AND user_id = $3
       RETURNING *`,
      [updateValue, id, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Member not found' });
    }

    const orgResult = await query('SELECT name FROM organizations WHERE id = $1', [id]);
    const orgName = orgResult.rows[0]?.name || 'the organization';

    const userResult = await query('SELECT name FROM users WHERE id = $1', [userId]);
    const userName = userResult.rows[0]?.name || 'A team member';

    await ActivityFeedService.createActivity({
      userId,
      organizationId: id,
      type: 'role_updated',
      title: `Your role in ${orgName} has been updated`,
      description: `Your role in ${orgName} has been changed from ${oldRoleDisplay} to ${newRoleDisplay}.`,
      data: {
        organizationName: orgName,
        oldRole: oldRoleDisplay,
        newRole: newRoleDisplay,
        updatedBy: user?.name || 'An admin'
      }
    });

    const membersResult = await query(
      `SELECT om.user_id
       FROM organization_members om
       WHERE om.organization_id = $1 AND om.user_id != $2`,
      [id, userId]
    );

    for (const member of membersResult.rows) {
      await ActivityFeedService.createActivity({
        userId: member.user_id,
        organizationId: id,
        type: 'member_role_updated',
        title: `${userName}'s role has been updated`,
        description: `${userName}'s role in ${orgName} has been changed from ${oldRoleDisplay} to ${newRoleDisplay}.`,
        data: {
          userId,
          userName,
          organizationName: orgName,
          oldRole: oldRoleDisplay,
          newRole: newRoleDisplay,
          updatedBy: user?.name || 'An admin'
        }
      });
    }

    res.json({ message: 'Member role updated' });
  } catch (error) {
    console.error('Failed to update member role:', error);
    res.status(500).json({ error: 'Failed to update member role' });
  }
});

// DELETE /:id/members/:userId (Remove member)
router.delete('/:id/members/:userId', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id, userId } = req.params;

  try {
    const user = req.user;
    const memberCheck = await query(
      `SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2`,
      [id, userId]
    );

    if (memberCheck.rows.length > 0 && memberCheck.rows[0].role === 'owner') {
      const ownerCount = await query(
        `SELECT COUNT(*) as count FROM organization_members WHERE organization_id = $1 AND role = 'owner'`,
        [id]
      );
      if (parseInt(ownerCount.rows[0].count) <= 1) {
        return res.status(400).json({ error: 'Cannot remove the last owner' });
      }
    }

    const userResult = await query('SELECT name FROM users WHERE id = $1', [userId]);
    const userName = userResult.rows[0]?.name || 'A team member';

    const result = await query(
      `DELETE FROM organization_members
       WHERE organization_id = $1 AND user_id = $2`,
      [id, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Member not found' });
    }

    const orgResult = await query('SELECT name FROM organizations WHERE id = $1', [id]);
    const orgName = orgResult.rows[0]?.name || 'the organization';

    await ActivityFeedService.createActivity({
      userId,
      organizationId: id,
      type: 'member_removed',
      title: `You have been removed from ${orgName}`,
      description: `You have been removed from ${orgName} by ${user?.name || 'an admin'}.`,
      data: {
        organizationName: orgName,
        removedBy: user?.name || 'An admin'
      }
    });

    const membersResult = await query(
      `SELECT om.user_id
       FROM organization_members om
       WHERE om.organization_id = $1`,
      [id]
    );

    for (const member of membersResult.rows) {
      await ActivityFeedService.createActivity({
        userId: member.user_id,
        organizationId: id,
        type: 'member_left',
        title: `${userName} has left ${orgName}`,
        description: `${userName} has been removed from ${orgName} by ${user?.name || 'an admin'}.`,
        data: {
          userId,
          userName,
          organizationName: orgName,
          removedBy: user?.name || 'An admin'
        }
      });
    }

    res.json({ message: 'Member removed' });
  } catch (error) {
    console.error('Failed to remove member:', error);
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

// POST /:id/members/invite - Create invitation
router.post('/:id/members/invite', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { email, roleId } = req.body;
  const user = req.user;

  if (!email) {
    return res.status(400).json({ error: 'Email is required' });
  }

  if (!roleId) {
    return res.status(400).json({ error: 'Role ID is required' });
  }

  try {
    const result = await InvitationService.createInvitation(
      id,
      email,
      roleId,
      user!.id
    );

    res.status(201).json({
      id: result.invitation.id,
      organization_id: result.invitation.organization_id,
      invited_email: result.invitation.invited_email,
      role_id: result.invitation.role_id,
      token: result.invitation.token,
      status: result.invitation.status,
      expires_at: result.invitation.expires_at,
      created_at: result.invitation.created_at,
      emailSent: result.emailSent,
      emailError: result.emailError
    });
  } catch (error) {
    console.error('Failed to create invitation:', error);
    const message = error instanceof Error ? error.message : 'Failed to create invitation';
    res.status(400).json({ error: message });
  }
});

// POST /invitations/:token/accept - Accept invitation (auth required; email must match)
router.post('/invitations/:token/accept', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  const { token } = req.params;
  const user = req.user;

  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const result = await InvitationService.acceptInvitation(token, user.id);
    res.json({ 
      message: 'Invitation accepted successfully',
      organization_id: result.organization_id 
    });
  } catch (error) {
    console.error('Failed to accept invitation:', error);
    const message = error instanceof Error ? error.message : 'Failed to accept invitation';
    res.status(400).json({ error: message });
  }
});

// DELETE /invitations/:id - Cancel invitation
router.delete('/invitations/:id', async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const user = req.user;

  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    // First get the invitation to find the organization ID
    const invitation = await InvitationService.getInvitationById(id);

    // Check if user has permission to manage invitations for this organization
    const memberCheck = await query(
      `SELECT om.role, r.permissions, r.name as role_name
       FROM organization_members om
       LEFT JOIN organization_roles r ON om.role_id = r.id
       WHERE om.organization_id = $1 AND om.user_id = $2`,
      [invitation.organization_id, user.id]
    );

    if (memberCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const member = memberCheck.rows[0];
    const roleName = member.role_name || member.role;

    // Check if user has admin or owner role
    const hasAdminRole = roleName === 'owner' || roleName === 'admin';

    // Check if user has custom role with members_manage permission
    const hasMembersManagePermission = RoleService
      .parsePermissions(member.permissions)
      .includes('members_manage');

    if (!hasAdminRole && !hasMembersManagePermission) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Proceed with cancellation
    await InvitationService.cancelInvitation(id);
    res.json({ message: 'Invitation cancelled successfully' });
  } catch (error) {
    console.error('Failed to cancel invitation:', error);
    const message = error instanceof Error ? error.message : 'Failed to cancel invitation';
    res.status(400).json({ error: message });
  }
});

// GET /:id/invitations - List pending invitations for organization
router.get('/:id/invitations', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;

  try {
    const invitations = await InvitationService.getPendingInvitations(id);
    res.json(invitations);
  } catch (error) {
    console.error('Failed to fetch invitations:', error);
    res.status(500).json({ error: 'Failed to fetch invitations' });
  }
});

// GET /:id/roles - List all roles for organization
router.get('/:id/roles', checkOrganizationMembership, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;

  try {
    const result = await query(
      `SELECT 
         id, 
         name, 
         permissions, 
         is_custom,
         created_at,
         updated_at
       FROM organization_roles 
       WHERE organization_id = $1
       ORDER BY is_custom ASC, name ASC`,
      [id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Failed to fetch roles:', error);
    res.status(500).json({ error: 'Failed to fetch roles' });
  }
});

// POST /:id/roles - Create custom role
router.post('/:id/roles', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { name, permissions } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Role name is required' });
  }

  if (!Array.isArray(permissions)) {
    return res.status(400).json({ error: 'Permissions must be an array' });
  }

  const invalidPermissions = permissions.filter(p => !RoleService.isValidPermission(p));
  if (invalidPermissions.length > 0) {
    return res.status(400).json({ 
      error: `Invalid permissions: ${invalidPermissions.join(', ')}` 
    });
  }

  try {
    const result = await query(
      `INSERT INTO organization_roles (organization_id, name, permissions, is_custom, created_at, updated_at)
       VALUES ($1, $2, $3::jsonb, $4, NOW(), NOW())
       RETURNING *`,
      [id, name.trim(), JSON.stringify(permissions), true]
    );

    res.status(201).json(result.rows[0]);
  } catch (error: any) {
    console.error('Failed to create role:', error);
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Role name already exists' });
    }
    res.status(500).json({ error: 'Failed to create role' });
  }
});

// PUT /:id/roles/:roleId - Update custom role
router.put('/:id/roles/:roleId', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id, roleId } = req.params;
  const { name, permissions } = req.body;

  try {
    const roleCheck = await query(
      `SELECT is_custom FROM organization_roles WHERE id = $1 AND organization_id = $2`,
      [roleId, id]
    );

    if (roleCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Role not found' });
    }

    if (!roleCheck.rows[0].is_custom) {
      return res.status(400).json({ error: 'Cannot modify predefined roles' });
    }

    if (name !== undefined && !name.trim()) {
      return res.status(400).json({ error: 'Role name cannot be empty' });
    }

    if (permissions !== undefined && !Array.isArray(permissions)) {
      return res.status(400).json({ error: 'Permissions must be an array' });
    }

    if (permissions) {
      const invalidPermissions = permissions.filter(p => !RoleService.isValidPermission(p));
      if (invalidPermissions.length > 0) {
        return res.status(400).json({ 
          error: `Invalid permissions: ${invalidPermissions.join(', ')}` 
        });
      }
    }

    const updateFields: string[] = [];
    const updateValues: any[] = [];
    let paramIndex = 1;

    if (name !== undefined) {
      updateFields.push(`name = $${paramIndex++}`);
      updateValues.push(name.trim());
    }

    if (permissions !== undefined) {
      updateFields.push(`permissions = $${paramIndex++}::jsonb`);
      updateValues.push(JSON.stringify(permissions));
    }

    updateFields.push(`updated_at = NOW()`);
    updateValues.push(roleId);
    updateValues.push(id);

    const result = await query(
      `UPDATE organization_roles
       SET ${updateFields.join(', ')}
       WHERE id = $${paramIndex++} AND organization_id = $${paramIndex}
       RETURNING *`,
      updateValues
    );

    res.json(result.rows[0]);
  } catch (error: any) {
    console.error('Failed to update role:', error);
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Role name already exists' });
    }
    res.status(500).json({ error: 'Failed to update role' });
  }
});

// DELETE /:id/roles/:roleId - Delete custom role
router.delete('/:id/roles/:roleId', requireOrgAccess, async (req: AuthenticatedRequest, res: Response) => {
  const { id, roleId } = req.params;

  try {
    const roleCheck = await query(
      `SELECT is_custom FROM organization_roles WHERE id = $1 AND organization_id = $2`,
      [roleId, id]
    );

    if (roleCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Role not found' });
    }

    if (!roleCheck.rows[0].is_custom) {
      return res.status(400).json({ error: 'Cannot delete predefined roles' });
    }

    const memberCount = await query(
      `SELECT COUNT(*) as count FROM organization_members WHERE role_id = $1`,
      [roleId]
    );

    if (parseInt(memberCount.rows[0].count) > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete role that is assigned to members. Reassign members first.' 
      });
    }

    const invitationCount = await query(
      `SELECT COUNT(*) as count FROM organization_invitations WHERE role_id = $1 AND status = 'pending'`,
      [roleId]
    );

    if (parseInt(invitationCount.rows[0].count) > 0) {
      return res.status(400).json({ 
        error: 'Cannot delete role that is used in pending invitations. Cancel invitations first.' 
      });
    }

    await query(
      'DELETE FROM organization_roles WHERE id = $1 AND organization_id = $2',
      [roleId, id]
    );

    res.json({ message: 'Role deleted successfully' });
  } catch (error) {
    console.error('Failed to delete role:', error);
    res.status(500).json({ error: 'Failed to delete role' });
  }
});

export default router;
