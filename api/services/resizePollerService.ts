/**
 * Resize Completion Poller for SkyPanelV2
 *
 * Linode plan changes (resizes) are asynchronous: the resize route calls
 * `POST /linode/instances/{id}/resize`, the instance enters `migrating`
 * status, and the migration runs for minutes (warm) to hours (cold). During
 * that window the instance is locked down — lifecycle mutation routes return
 * 409 INSTANCE_BUSY — so the instance must be finalized back to a stable
 * status once Linode reports completion.
 *
 * The detail GET endpoint already self-heals `status`/`ip_address` from a live
 * Linode fetch on every request, so an open browser tab converges within ~10s.
 * This poller is the safety net for instances nobody is looking at: it runs
 * every few minutes, finds instances stuck in `migrating`, queries Linode, and
 * when the migration is done (status off `migrating` AND the live type matches
 * the target we stored in `configuration.type`) it finalizes the row. This
 * guarantees the lockdown releases and billing reflects the new plan even when
 * the user has navigated away.
 */

import { query } from '../lib/database.js';
import { linodeService } from './linodeService.js';
import { normalizeProviderStatus } from '../routes/vps/shared/types.js';
import { isAgentConnected } from './platformAgentBridge.js';

export interface ResizePollResult {
  success: boolean;
  checked: number;
  finalized: number;
  stillMigrating: number;
  errorCount: number;
  errors: string[];
}

interface MigratingInstance {
  id: string;
  provider_instance_id: string;
  configuration: { type?: string } | null;
}

/**
 * Run one completion-detection pass over all instances currently in
 * `migrating` status. Safe to call on a schedule; per-instance errors are
 * logged and swallowed so one bad instance never stalls the loop.
 */
export async function runResizeCompletionPoll(): Promise<ResizePollResult> {
  const startTime = Date.now();
  const result: ResizePollResult = {
    success: true,
    checked: 0,
    finalized: 0,
    stillMigrating: 0,
    errorCount: 0,
    errors: [],
  };

  try {
    const res = await query(
      `SELECT id, provider_instance_id, configuration
         FROM vps_instances
        WHERE provider_type = 'linode'
          AND status = 'migrating'
          AND provider_instance_id IS NOT NULL`,
    );

    if (res.rows.length === 0) {
      return result;
    }

    result.checked = res.rows.length;
    console.log(
      `🔄 Resize poll: checking ${res.rows.length} migrating instance(s)...`,
    );

    for (const instance of res.rows as MigratingInstance[]) {
      try {
        const providerInstanceId = Number(instance.provider_instance_id);
        if (!Number.isFinite(providerInstanceId)) {
          result.errorCount++;
          result.errors.push(
            `Instance ${instance.id}: invalid provider_instance_id`,
          );
          continue;
        }

        const detail = await linodeService.getLinodeInstance(providerInstanceId);
        const targetPlanId =
          instance.configuration?.type?.trim() || undefined;

        // Done signal: no longer migrating, and (when we know the target)
        // the live type matches the plan we resized to.
        const migrationComplete =
          String(detail.status ?? "").toLowerCase() !== "migrating" &&
          (!targetPlanId || detail.type === targetPlanId);

        if (!migrationComplete) {
          result.stillMigrating++;
          continue;
        }

        const normalizedStatus = normalizeProviderStatus(detail.status);
        const ip =
          Array.isArray(detail.ipv4) && detail.ipv4.length > 0
            ? detail.ipv4[0]
            : null;

        // Clear the pre_resize_* / pending_* snapshot fields from configuration
        // now that the migration genuinely completed. The updated `type` lives
        // in detail.type; sync it so the row reflects the new Linode type too.
        await query(
          `UPDATE vps_instances
              SET status = $1,
                  ip_address = $2,
                  configuration = jsonb_set(
                    (
                      coalesce(configuration, '{}'::jsonb)
                        #- '{pre_resize_specs}'
                        #- '{pre_resize_type}'
                        #- '{pending_plan_id}'
                        #- '{pending_provider_plan_id}'
                    ),
                    '{type}',
                    to_jsonb($3::text)
                  ),
                  updated_at = NOW()
            WHERE id = $4`,
          [
            normalizedStatus,
            ip,
            typeof detail.type === "string" ? detail.type : targetPlanId ?? "",
            instance.id,
          ],
        );
        result.finalized++;
        console.log(
          `✅ Resize poll: finalized instance ${instance.id} -> ${normalizedStatus}`,
        );
      } catch (err) {
        result.errorCount++;
        const msg = err instanceof Error ? err.message : String(err);
        result.errors.push(`Instance ${instance.id}: ${msg}`);
        console.warn(
          `⚠️ Resize poll: failed to check instance ${instance.id}:`,
          msg,
        );
      }
    }
  } catch (err) {
    result.success = false;
    result.errorCount++;
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`poll-fatal: ${msg}`);
    console.error('❌ Resize completion poll failed:', msg);
  }

  const duration = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(
    `🔄 Resize poll finished in ${duration}s: ` +
      `${result.checked} checked, ${result.finalized} finalized, ` +
      `${result.stillMigrating} still migrating, ${result.errorCount} errors`,
  );

  return result;
}

export const ResizePollerService = {
  runPoll: runResizeCompletionPoll,
};

/**
 * Platform twin of runResizeCompletionPoll: finalize `platform_servers` rows
 * stuck in `migrating` after POST /platform/servers/:id/resize or a
 * renewal-applied plan change. Done signal is the same (live type matches the
 * current plan's linode_type, Linode no longer migrating). Finalizing flips the
 * platform row back to ready/stopped and syncs the hidden vps_instances row
 * (status + configuration.type + ip) so SSH/volume views stay consistent.
 */
export async function runPlatformResizeCompletionPoll(): Promise<ResizePollResult> {
  const result: ResizePollResult = {
    success: true,
    checked: 0,
    finalized: 0,
    stillMigrating: 0,
    errorCount: 0,
    errors: [],
  };

  try {
    const res = await query(
      `SELECT s.id, s.vps_instance_id, s.provider_instance_id, p.linode_type
       FROM platform_servers s
       JOIN platform_plans p ON p.id = s.plan_id
       WHERE s.status = 'migrating'
         AND s.provider_instance_id IS NOT NULL`,
    );
    if (res.rows.length === 0) {
      return result;
    }

    result.checked = res.rows.length;
    console.log(
      `🔄 Platform resize poll: checking ${res.rows.length} migrating server(s)...`,
    );

    for (const server of res.rows as Array<{
      id: string;
      vps_instance_id: string | null;
      provider_instance_id: string;
      linode_type: string;
    }>) {
      try {
        const providerInstanceId = Number(server.provider_instance_id);
        if (!Number.isFinite(providerInstanceId)) {
          result.errorCount++;
          result.errors.push(`Server ${server.id}: invalid provider_instance_id`);
          continue;
        }

        const detail = await linodeService.getLinodeInstance(providerInstanceId);
        const migrationComplete =
          String(detail.status ?? '').toLowerCase() !== 'migrating' &&
          (!server.linode_type || detail.type === server.linode_type);

        if (!migrationComplete) {
          result.stillMigrating++;
          continue;
        }

        const linodeStatus = String(detail.status ?? '').toLowerCase();
        const platformStatus = linodeStatus === 'offline' ? 'stopped' : 'ready';
        await query(
          `UPDATE platform_servers
           SET status = $2, updated_at = now()
           WHERE id = $1 AND status = 'migrating'`,
          [platformStatus, server.id],
        );

        if (server.vps_instance_id) {
          const ip = Array.isArray(detail.ipv4) && detail.ipv4.length > 0 ? detail.ipv4[0] : null;
          const normalized = normalizeProviderStatus(detail.status);
          await query(
            `UPDATE vps_instances
             SET status = $1,
                 ip_address = $2,
                 configuration = jsonb_set(
                   COALESCE(configuration, '{}'::jsonb),
                   '{type}',
                   to_jsonb($3::text)
                 ),
                 updated_at = NOW()
             WHERE id = $4`,
            [
              normalized,
              ip,
              typeof detail.type === 'string' ? detail.type : server.linode_type,
              server.vps_instance_id,
            ],
          );
        }

        result.finalized++;
        console.log(
          `✅ Platform resize poll: finalized server ${server.id} -> ${platformStatus}`,
        );
      } catch (err) {
        result.errorCount++;
        const msg = err instanceof Error ? err.message : String(err);
        result.errors.push(`Server ${server.id}: ${msg}`);
        console.warn(`⚠️ Platform resize poll: failed to check server ${server.id}:`, msg);
      }
    }
  } catch (err) {
    result.success = false;
    result.errorCount++;
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`platform-poll-fatal: ${msg}`);
    console.error('❌ Platform resize completion poll failed:', msg);
  }

  return result;
}

/**
 * Safety net for platform power transitions ('booting' / 'rebooting'). The
 * agent hello/heartbeat is the normal finalizer — the moment the agent
 * reconnects, status flips to ready. This poller catches the cases where it
 * never does: agent crashed, host came up but enroll failed, or the boot
 * request was lost and the Linode never left 'offline'. Without it, a failed
 * transition would leave the portal stuck on the full-screen progress card
 * forever.
 */
const POWER_TRANSITION_STUCK_MS = 8 * 60 * 1000;
const AGENT_MISSING_AFTER_POWER =
  'Agent did not reconnect after the power action — use Reinstall agent from Settings if it does not return.';

export async function runPlatformPowerTransitionPoll(): Promise<ResizePollResult> {
  const result: ResizePollResult = {
    success: true,
    checked: 0,
    finalized: 0,
    stillMigrating: 0,
    errorCount: 0,
    errors: [],
  };

  try {
    const res = await query(
      `SELECT id, provider_instance_id, status
       FROM platform_servers
       WHERE status IN ('booting', 'rebooting')
         AND updated_at < now() - ($1::bigint * interval '1 millisecond')
         AND provider_instance_id IS NOT NULL`,
      [POWER_TRANSITION_STUCK_MS],
    );
    if (res.rows.length === 0) return result;

    result.checked = res.rows.length;
    console.log(
      `🔄 Platform power poll: checking ${res.rows.length} stuck transition(s)...`,
    );

    for (const server of res.rows as Array<{
      id: string;
      provider_instance_id: string;
      status: string;
    }>) {
      try {
        // The agent reconnected between the SELECT and now — it wins.
        if (isAgentConnected(server.id)) {
          result.stillMigrating++;
          continue;
        }

        const providerInstanceId = Number(server.provider_instance_id);
        if (!Number.isFinite(providerInstanceId)) {
          result.errorCount++;
          result.errors.push(`Server ${server.id}: invalid provider_instance_id`);
          continue;
        }

        const detail = await linodeService.getLinodeInstance(providerInstanceId);
        const linodeStatus = String(detail.status ?? '').toLowerCase();

        let finalStatus: string | null = null;
        if (server.status === 'booting') {
          if (linodeStatus === 'offline') {
            finalStatus = 'stopped';
          } else if (linodeStatus === 'running') {
            finalStatus = 'degraded';
          }
        } else if (server.status === 'rebooting') {
          if (linodeStatus !== 'rebooting' && linodeStatus !== 'provisioning') {
            finalStatus = linodeStatus === 'offline' ? 'stopped' : 'degraded';
          }
        }

        if (!finalStatus) {
          result.stillMigrating++;
          continue;
        }

        await query(
          `UPDATE platform_servers
           SET status = $2,
               agent_error = CASE WHEN $2 = 'degraded' THEN $3 ELSE agent_error END,
               updated_at = now()
           WHERE id = $1 AND status = $4`,
          [server.id, finalStatus, AGENT_MISSING_AFTER_POWER, server.status],
        );
        result.finalized++;
        console.log(
          `✅ Platform power poll: finalized server ${server.id} ${server.status} -> ${finalStatus}`,
        );
      } catch (err) {
        result.errorCount++;
        const msg = err instanceof Error ? err.message : String(err);
        result.errors.push(`Server ${server.id}: ${msg}`);
        console.warn(`⚠️ Platform power poll: failed to check server ${server.id}:`, msg);
      }
    }
  } catch (err) {
    result.success = false;
    result.errorCount++;
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`power-poll-fatal: ${msg}`);
    console.error('❌ Platform power transition poll failed:', msg);
  }

  return result;
}
