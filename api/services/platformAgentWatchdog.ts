import { query } from '../lib/database.js';
import { logActivity } from './activityLogger.js';
import { isAgentConnected } from './platformAgentBridge.js';
import { restartAgentUnit } from './platformProvisionService.js';

export const AGENT_WATCHDOG_INTERVAL_MS = 2 * 60 * 1000;
const COOLDOWN_MS = 15 * 60 * 1000;
const MAX_WAKE_ATTEMPTS = 2;
const TICK_LIMIT = 10;
const AGENT_OFFLINE_HINT = 'Agent is offline — use Reinstall agent from Settings if it does not return.';

type WakeState = {
  lastAttemptAt: number;
  attempts: number;
  lastHeartbeatAt: string;
};

const wakeState = new Map<string, WakeState>();

export function resetPlatformAgentWatchdogState() {
  wakeState.clear();
}

function heartbeatKey(value: unknown): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

type StaleRow = {
  id: string;
  organization_id: string;
  label: string;
  created_by: string | null;
  last_heartbeat_at: Date | string;
};

export async function runPlatformAgentWatchdog(): Promise<{
  considered: number;
  restarted: number;
  skipped: number;
}> {
  const result = await query(
    `SELECT s.id, s.organization_id, s.label, s.created_by, s.last_heartbeat_at
     FROM platform_servers s
     WHERE s.status IN ('ready', 'degraded')
       AND s.last_heartbeat_at IS NOT NULL
       AND s.last_heartbeat_at < now() - interval '2 minutes'
       AND s.ipv4 IS NOT NULL
       AND s.ssh_private_key_enc IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM platform_jobs j
         WHERE j.server_id = s.id
           AND j.action IN ('agent.reinstall', 'agent.update')
           AND j.status IN ('queued', 'running')
       )
     ORDER BY s.last_heartbeat_at ASC
     LIMIT $1`,
    [TICK_LIMIT],
  );
  const rows = result.rows as StaleRow[];
  let restarted = 0;
  let skipped = 0;

  for (const row of rows) {
    const serverId = String(row.id);
    if (isAgentConnected(serverId)) {
      wakeState.delete(serverId);
      skipped += 1;
      continue;
    }

    const hb = heartbeatKey(row.last_heartbeat_at);
    const prev = wakeState.get(serverId);
    const state = prev && prev.lastHeartbeatAt === hb
      ? prev
      : { lastAttemptAt: 0, attempts: 0, lastHeartbeatAt: hb };

    if (state.attempts >= MAX_WAKE_ATTEMPTS) {
      skipped += 1;
      continue;
    }
    if (state.lastAttemptAt && Date.now() - state.lastAttemptAt < COOLDOWN_MS) {
      skipped += 1;
      continue;
    }

    state.lastAttemptAt = Date.now();
    state.attempts += 1;
    state.lastHeartbeatAt = hb;
    wakeState.set(serverId, state);

    try {
      await restartAgentUnit(serverId);
      restarted += 1;
      await logActivity({
        userId: row.created_by || '00000000-0000-0000-0000-000000000000',
        organizationId: row.organization_id,
        eventType: 'platform.agent.restarted',
        entityType: 'platform_server',
        entityId: serverId,
        message: `Restarted offline agent on ${row.label}`,
        status: 'warning',
      });
    } catch (err) {
      console.warn('[platform-agent-watchdog] SSH restart failed', serverId, err);
    }

    if (state.attempts >= MAX_WAKE_ATTEMPTS) {
      await query(
        `UPDATE platform_servers
         SET agent_error = COALESCE(NULLIF(agent_error, ''), $2),
             updated_at = now()
         WHERE id = $1
           AND organization_id = $3
           AND status IN ('ready', 'degraded')`,
        [serverId, AGENT_OFFLINE_HINT, row.organization_id],
      );
    }
  }

  return { considered: rows.length, restarted, skipped };
}
