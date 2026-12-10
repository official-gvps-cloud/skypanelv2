import { query } from '../lib/database.js';
import { logActivity } from './activityLogger.js';
import { linodeService } from './linodeService.js';
import { PlatformAppError } from './platformAppService.js';
import { toProviderInstanceId } from './volumeHelpers.js';

export type PlatformPowerAction = 'boot' | 'shutdown' | 'reboot';

export interface PlatformPowerServer {
  id: string;
  organization_id: string;
  label?: string | null;
  status: string;
  provider_instance_id?: string | number | null;
  vps_instance_id?: string | null;
}

const BUSY = new Set(['provisioning', 'installing', 'destroyed', 'booting', 'rebooting']);
const RUNNING = new Set(['ready', 'degraded']);

export function assertPlatformPowerAllowed(
  server: PlatformPowerServer,
  action: PlatformPowerAction,
  opts?: { allowSuspendedBoot?: boolean },
): void {
  if (BUSY.has(server.status)) {
    throw new PlatformAppError(
      server.status === 'destroyed'
        ? 'Server is destroyed'
        : 'Server is busy and cannot change power state',
      409,
    );
  }
  if (!toProviderInstanceId(server.provider_instance_id)) {
    throw new PlatformAppError('Server is not provisioned yet', 409);
  }
  if (action === 'boot') {
    if (server.status === 'suspended' && !opts?.allowSuspendedBoot) {
      throw new PlatformAppError(
        'This server is suspended after a missed renewal. Fund the App Platform wallet or ask support to resume it.',
        409,
      );
    }
    if (server.status !== 'stopped' && !(opts?.allowSuspendedBoot && server.status === 'suspended')) {
      throw new PlatformAppError('Server must be stopped before it can be powered on', 409);
    }
    return;
  }
  if (!RUNNING.has(server.status)) {
    throw new PlatformAppError(
      action === 'reboot'
        ? 'Server must be running to reboot'
        : 'Server must be running to power off',
      409,
    );
  }
}

async function syncHiddenVpsStatus(server: PlatformPowerServer, status: string): Promise<void> {
  if (!server.vps_instance_id && !server.provider_instance_id && !server.id) return;
  await query(
    `UPDATE vps_instances
     SET status = $1, updated_at = now()
     WHERE status <> 'deleted'
       AND (
         id = $2
         OR provider_instance_id = $3
         OR configuration->>'platformServerId' = $4::text
       )`,
    [status, server.vps_instance_id || null, server.provider_instance_id || null, server.id],
  );
}

export async function powerPlatformServer(opts: {
  server: PlatformPowerServer;
  action: PlatformPowerAction;
  actorUserId?: string;
  allowSuspendedBoot?: boolean;
}): Promise<{ status: string }> {
  const { server, action } = opts;
  assertPlatformPowerAllowed(server, action, { allowSuspendedBoot: opts.allowSuspendedBoot });
  const providerId = toProviderInstanceId(server.provider_instance_id);
  if (!providerId) {
    throw new PlatformAppError('Server is not provisioned yet', 409);
  }

  if (action === 'boot') {
    await linodeService.bootLinodeInstance(providerId);
    await syncHiddenVpsStatus(server, 'running');
    if (opts.allowSuspendedBoot && server.status === 'suspended') {
      await query(
        `UPDATE platform_servers SET status = 'ready', agent_error = NULL, updated_at = now() WHERE id = $1`,
        [server.id],
      );
    } else {
      await query(
        `UPDATE platform_servers SET status = 'booting', updated_at = now() WHERE id = $1 AND status <> 'destroyed'`,
        [server.id],
      );
    }
    await logActivity({
      userId: opts.actorUserId || '00000000-0000-0000-0000-000000000000',
      organizationId: server.organization_id,
      eventType: 'platform.server.boot',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Powered on App Platform server '${server.label || server.id}'`,
      status: 'success',
    });
    return { status: opts.allowSuspendedBoot && server.status === 'suspended' ? 'ready' : 'booting' };
  }

  if (action === 'shutdown') {
    await linodeService.shutdownLinodeInstance(providerId);
    await query(
      `UPDATE platform_servers SET status = 'stopped', updated_at = now() WHERE id = $1 AND status <> 'destroyed'`,
      [server.id],
    );
    await syncHiddenVpsStatus(server, 'stopped');
    await logActivity({
      userId: opts.actorUserId || '00000000-0000-0000-0000-000000000000',
      organizationId: server.organization_id,
      eventType: 'platform.server.shutdown',
      entityType: 'platform_server',
      entityId: server.id,
      message: `Powered off App Platform server '${server.label || server.id}'`,
      status: 'success',
    });
    return { status: 'stopped' };
  }

  await linodeService.rebootLinodeInstance(providerId);
  await query(
    `UPDATE platform_servers SET status = 'rebooting', updated_at = now() WHERE id = $1 AND status <> 'destroyed'`,
    [server.id],
  );
  await syncHiddenVpsStatus(server, 'rebooting');
  await logActivity({
    userId: opts.actorUserId || '00000000-0000-0000-0000-000000000000',
    organizationId: server.organization_id,
    eventType: 'platform.server.reboot',
    entityType: 'platform_server',
    entityId: server.id,
    message: `Rebooted App Platform server '${server.label || server.id}'`,
    status: 'success',
  });
  return { status: 'rebooting' };
}
