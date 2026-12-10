import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization } from '../../middleware/auth.js';
import { requirePlatformEnabledForUsers, requirePlatformPermission } from '../../middleware/platform.js';
import type { AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import { logActivity } from '../../services/activityLogger.js';
import { getOrgServer, getServerForViewer, PlatformAppError } from '../../services/platformAppService.js';
import {
  CustomerFirewallError,
  addFirewallRule,
  assertProtectedInboundKept,
  createCustomerFirewall,
  DEFAULT_INBOUND_RULES,
  listAttachedFirewalls,
  parseCreateFirewallBody,
  parseFirewallRule,
  parseFirewallRuleset,
  removeFirewallRule,
  replaceFirewallRules,
  rulesetFromFirewall,
  type FirewallRuleset,
} from '../../services/customerFirewallService.js';

const router = express.Router();
router.use(authenticateToken, requireOrganization, requirePlatformEnabledForUsers);

// Inbound TCP 22 must stay reachable on App Platform servers: the agent
// watchdog rescue path SSHes in on 22 to restart a silent agent. Only the
// rescue port is pinned (not the broader 22/80/443 default) so customers can
// still run non-HTTP workloads behind a DROP inbound policy. VPS firewalls
// are not affected — they stay fully customer-controlled.
const PLATFORM_PROTECTED_INBOUND = [22];

async function linodeIdForServer(server: { provider_instance_id?: unknown }): Promise<number> {
  const id = Number(server.provider_instance_id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new CustomerFirewallError('Server is still provisioning', 409);
  }
  return id;
}

function handleFirewallError(res: Response, error: unknown, fallback: string) {
  if (error instanceof CustomerFirewallError || error instanceof PlatformAppError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  sendSafeErrorResponse(res, error, 500, { fallbackMessage: fallback });
}

router.get('/firewalls', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const organizationId = (req as AuthenticatedRequest).user!.organizationId!;
    const servers = await query(
      `SELECT id, label, vps_instance_id, provider_instance_id, firewall_id, status
       FROM platform_servers
       WHERE organization_id = $1 AND status <> 'destroyed'
       ORDER BY created_at DESC`,
      [organizationId],
    );
    const out: Array<{
      id: number;
      label: string;
      status: string;
      linodeId: number;
      vpsInstanceId: string;
      vpsLabel: string;
      platform_server_id: string;
      platform_server_label: string;
      target_kind: 'platform';
      rules: FirewallRuleset;
    }> = [];
    for (const server of servers.rows) {
      const linodeId = Number(server.provider_instance_id);
      if (!Number.isInteger(linodeId) || linodeId <= 0) continue;
      try {
        const firewalls = await listAttachedFirewalls(linodeId);
        for (const fw of firewalls) {
          out.push({
            id: Number(fw.id),
            label: String(fw.label || ''),
            status: String(fw.status || ''),
            linodeId,
            vpsInstanceId: String(server.vps_instance_id || ''),
            vpsLabel: String(server.label || ''),
            platform_server_id: String(server.id),
            platform_server_label: String(server.label || ''),
            target_kind: 'platform',
            rules: rulesetFromFirewall(fw),
          });
        }
      } catch {
        // instance may be gone on the provider; skip
      }
    }
    res.json({ firewalls: out });
  } catch (error) {
    handleFirewallError(res, error, 'Failed to list firewalls');
  }
});

router.get('/servers/:id/firewalls', requirePlatformPermission('platform_view'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getServerForViewer(req.params.id, user);
    const linodeId = Number(server.provider_instance_id);
    if (!Number.isInteger(linodeId) || linodeId <= 0) {
      return res.json({ firewalls: [] });
    }
    const firewalls = await listAttachedFirewalls(linodeId);
    res.json({
      firewalls: firewalls.map((fw) => ({ ...fw, rules: rulesetFromFirewall(fw) })),
      firewallId: server.firewall_id || firewalls[0]?.id || null,
    });
  } catch (error) {
    handleFirewallError(res, error, 'Failed to list firewalls');
  }
});

router.post('/servers/:id/firewalls', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getOrgServer(req.params.id, user.organizationId!);
    const linodeId = await linodeIdForServer(server);
    const existing = await listAttachedFirewalls(linodeId);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'This server already has a firewall' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const hasCustomBody = Boolean(body.label || body.rules);
    if (hasCustomBody) {
      const parsed = parseCreateFirewallBody({
        ...body,
        devices: [{ type: 'platform', id: String(server.id) }],
      });
      assertProtectedInboundKept(parsed.rules.inbound, PLATFORM_PROTECTED_INBOUND);
    }
    const createdItem = hasCustomBody
      ? await createCustomerFirewall({
          organizationId: user.organizationId!,
          userId: user.id,
          ...parseCreateFirewallBody({
            ...body,
            devices: [{ type: 'platform', id: String(server.id) }],
          }),
        })
      : await createCustomerFirewall({
          organizationId: user.organizationId!,
          userId: user.id,
          label: `plat-${String(server.id).slice(0, 8)}`,
          rules: {
            inbound_policy: 'DROP',
            outbound_policy: 'ACCEPT',
            inbound: DEFAULT_INBOUND_RULES,
            outbound: [],
          },
          devices: [{ type: 'platform', id: String(server.id) }],
        });
    await query(
      `UPDATE platform_servers SET firewall_id = $2, updated_at = now() WHERE id = $1`,
      [server.id, createdItem.id],
    );
    await logActivity({
      userId: user.id,
      organizationId: user.organizationId!,
      eventType: 'platform.firewall.created',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Created firewall ${createdItem.id} for ${server.label}`,
      status: 'success',
      metadata: { firewallId: createdItem.id },
    });
    res.status(201).json({
      firewall: {
        id: createdItem.id,
        label: createdItem.label,
        status: createdItem.status,
        rules: createdItem.rules,
      },
    });
  } catch (error) {
    handleFirewallError(res, error, 'Failed to create firewall');
  }
});

router.put('/servers/:id/firewalls/:firewallId/rules', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getOrgServer(req.params.id, user.organizationId!);
    const linodeId = await linodeIdForServer(server);
    const firewallId = Number(req.params.firewallId);
    const firewall = await replaceFirewallRules({
      firewallId,
      linodeId,
      rules: parseFirewallRuleset(req.body),
      protectedInboundPorts: PLATFORM_PROTECTED_INBOUND,
    });
    res.json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleFirewallError(res, error, 'Failed to update firewall rules');
  }
});

router.post('/servers/:id/firewalls/:firewallId/rules', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getOrgServer(req.params.id, user.organizationId!);
    const linodeId = await linodeIdForServer(server);
    const direction = req.body?.direction === 'outbound' ? 'outbound' : 'inbound';
    const firewall = await addFirewallRule({
      firewallId: Number(req.params.firewallId),
      linodeId,
      direction,
      rule: parseFirewallRule(req.body),
      protectedInboundPorts: PLATFORM_PROTECTED_INBOUND,
    });
    res.status(201).json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleFirewallError(res, error, 'Failed to add firewall rule');
  }
});

router.delete('/servers/:id/firewalls/:firewallId/rules/:index', requirePlatformPermission('platform_manage'), async (req: Request, res: Response) => {
  try {
    const user = (req as AuthenticatedRequest).user!;
    const server = await getOrgServer(req.params.id, user.organizationId!);
    const linodeId = await linodeIdForServer(server);
    const direction = req.query.direction === 'outbound' ? 'outbound' : 'inbound';
    const firewall = await removeFirewallRule({
      firewallId: Number(req.params.firewallId),
      linodeId,
      direction,
      index: Number(req.params.index),
      protectedInboundPorts: PLATFORM_PROTECTED_INBOUND,
    });
    res.json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleFirewallError(res, error, 'Failed to delete firewall rule');
  }
});

export default router;
