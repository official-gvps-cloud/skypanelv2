/**
 * Customer Cloud Firewall routes — /api/firewalls
 */

import express, { type Request, type Response } from 'express';
import { authenticateToken, requireOrganization, type AuthenticatedRequest } from '../../middleware/auth.js';
import { requireLinodeProductForUsers } from '../../middleware/vpsHosting.js';
import { RoleService } from '../../services/roles.js';
import { handleProviderError } from '../../lib/errorHandling.js';
import { logActivity } from '../../services/activityLogger.js';
import {
  CustomerFirewallError,
  addOrgFirewallRule,
  attachOrgFirewallDevice,
  createCustomerFirewall,
  deleteOrgFirewall,
  detachOrgFirewallDevice,
  getOrgFirewall,
  listOrgFirewalls,
  parseCreateFirewallBody,
  parseFirewallRule,
  parseFirewallRuleset,
  removeOrgFirewallRule,
  replaceOrgFirewallRules,
  rulesetFromFirewall,
  updateOrgFirewall,
  type CreateFirewallDeviceInput,
} from '../../services/customerFirewallService.js';

const router = express.Router();

router.use(authenticateToken, requireOrganization, requireLinodeProductForUsers);

function orgId(req: Request): string {
  return (req as AuthenticatedRequest).user!.organizationId!;
}

function userId(req: Request): string {
  return (req as AuthenticatedRequest).user!.id;
}

async function requireFirewallManage(req: Request, res: Response): Promise<boolean> {
  const user = (req as AuthenticatedRequest).user!;
  if (user.role === 'admin') return true;
  const [vpsOk, platformOk] = await Promise.all([
    RoleService.checkPermission(user.id, user.organizationId!, 'vps_manage'),
    RoleService.checkPermission(user.id, user.organizationId!, 'platform_manage'),
  ]);
  if (!vpsOk && !platformOk) {
    res.status(403).json({
      error: 'Insufficient permissions',
      required: 'vps_manage or platform_manage',
    });
    return false;
  }
  return true;
}

function handleFirewallError(res: Response, error: unknown, fallback: string) {
  if (error instanceof CustomerFirewallError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  const structuredError = handleProviderError(error, 'linode', fallback);
  res.status(structuredError.statusCode).json({ error: structuredError.message });
}

function parseFirewallId(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new CustomerFirewallError('Valid firewall id is required', 400);
  }
  return id;
}

function parseDeviceBody(body: unknown): CreateFirewallDeviceInput {
  const type = String((body as { type?: string })?.type || '').toLowerCase();
  const id = String((body as { id?: string })?.id || '').trim();
  if (type !== 'vps' && type !== 'platform') {
    throw new CustomerFirewallError('device type must be vps or platform', 400);
  }
  if (!id) {
    throw new CustomerFirewallError('device id is required', 400);
  }
  return { type, id };
}

router.get('/', async (req: Request, res: Response) => {
  try {
    const firewalls = await listOrgFirewalls(orgId(req));
    res.json({ firewalls });
  } catch (error) {
    handleFirewallError(res, error, 'list firewalls');
  }
});

router.post('/', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const parsed = parseCreateFirewallBody(req.body);
    const firewall = await createCustomerFirewall({
      organizationId: orgId(req),
      userId: userId(req),
      label: parsed.label,
      rules: parsed.rules,
      devices: parsed.devices,
    });
    await logActivity(
      {
        userId: userId(req),
        organizationId: orgId(req),
        eventType: 'firewall.created',
        entityType: 'firewall',
        entityId: String(firewall.id),
        message: `Created firewall '${firewall.label}'`,
        status: 'success',
        metadata: {
          firewallId: firewall.id,
          deviceCount: firewall.devices.length,
        },
      },
      req as any,
    );
    res.status(201).json({ firewall });
  } catch (error) {
    handleFirewallError(res, error, 'create firewall');
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const firewall = await getOrgFirewall(orgId(req), parseFirewallId(req));
    res.json({ firewall });
  } catch (error) {
    handleFirewallError(res, error, 'get firewall');
  }
});

router.put('/:id', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const firewallId = parseFirewallId(req);
    const statusRaw = String(req.body?.status || '').toLowerCase();
    const status = statusRaw === 'enabled' || statusRaw === 'disabled'
      ? (statusRaw as 'enabled' | 'disabled')
      : undefined;
    const firewall = await updateOrgFirewall(orgId(req), firewallId, {
      label: req.body?.label,
      status,
    });
    res.json({ firewall });
  } catch (error) {
    handleFirewallError(res, error, 'update firewall');
  }
});

router.delete('/:id', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const firewallId = parseFirewallId(req);
    await deleteOrgFirewall(orgId(req), firewallId);
    await logActivity(
      {
        userId: userId(req),
        organizationId: orgId(req),
        eventType: 'firewall.deleted',
        entityType: 'firewall',
        entityId: String(firewallId),
        message: `Deleted firewall ${firewallId}`,
        status: 'success',
        metadata: { firewallId },
      },
      req as any,
    );
    res.json({ success: true });
  } catch (error) {
    handleFirewallError(res, error, 'delete firewall');
  }
});

router.put('/:id/rules', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const firewallId = parseFirewallId(req);
    const firewall = await replaceOrgFirewallRules(
      orgId(req),
      firewallId,
      parseFirewallRuleset(req.body),
    );
    res.json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleFirewallError(res, error, 'update firewall rules');
  }
});

router.post('/:id/rules', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const firewallId = parseFirewallId(req);
    const direction = req.body?.direction === 'outbound' ? 'outbound' : 'inbound';
    const firewall = await addOrgFirewallRule(
      orgId(req),
      firewallId,
      direction,
      parseFirewallRule(req.body),
    );
    res.status(201).json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleFirewallError(res, error, 'add firewall rule');
  }
});

router.delete('/:id/rules/:index', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const firewallId = parseFirewallId(req);
    const direction = req.query.direction === 'outbound' ? 'outbound' : 'inbound';
    const firewall = await removeOrgFirewallRule(
      orgId(req),
      firewallId,
      direction,
      Number(req.params.index),
    );
    res.json({ firewall: { ...firewall, rules: rulesetFromFirewall(firewall) } });
  } catch (error) {
    handleFirewallError(res, error, 'delete firewall rule');
  }
});

router.get('/:id/devices', async (req: Request, res: Response) => {
  try {
    const firewall = await getOrgFirewall(orgId(req), parseFirewallId(req));
    res.json({ devices: firewall.devices });
  } catch (error) {
    handleFirewallError(res, error, 'list firewall devices');
  }
});

router.post('/:id/devices', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const firewallId = parseFirewallId(req);
    const device = parseDeviceBody(req.body);
    const firewall = await attachOrgFirewallDevice(orgId(req), firewallId, device);
    await logActivity(
      {
        userId: userId(req),
        organizationId: orgId(req),
        eventType: 'firewall.device_attached',
        entityType: 'firewall',
        entityId: String(firewallId),
        message: `Attached ${device.type} ${device.id} to firewall ${firewallId}`,
        status: 'success',
        metadata: { firewallId, device },
      },
      req as any,
    );
    res.status(201).json({ firewall });
  } catch (error) {
    handleFirewallError(res, error, 'attach firewall device');
  }
});

router.delete('/:id/devices/:deviceId', async (req: Request, res: Response) => {
  try {
    if (!(await requireFirewallManage(req, res))) return;
    const firewallId = parseFirewallId(req);
    const deviceId = Number(req.params.deviceId);
    if (!Number.isInteger(deviceId) || deviceId <= 0) {
      return res.status(400).json({ error: 'Valid deviceId is required' });
    }
    const firewall = await detachOrgFirewallDevice(orgId(req), firewallId, deviceId);
    await logActivity(
      {
        userId: userId(req),
        organizationId: orgId(req),
        eventType: 'firewall.device_detached',
        entityType: 'firewall',
        entityId: String(firewallId),
        message: `Detached device ${deviceId} from firewall ${firewallId}`,
        status: 'success',
        metadata: { firewallId, deviceId },
      },
      req as any,
    );
    res.json({ firewall });
  } catch (error) {
    handleFirewallError(res, error, 'detach firewall device');
  }
});

export default router;
