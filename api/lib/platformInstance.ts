/**
 * Helpers for hidden App Platform rows that live in vps_instances.
 * SSH must still find these rows; customer /vps APIs must not.
 */

export function parseInstanceConfiguration(configuration: unknown): Record<string, unknown> {
  if (!configuration) return {};
  if (typeof configuration === 'string') {
    try {
      const parsed = JSON.parse(configuration);
      return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
    } catch {
      return {};
    }
  }
  return typeof configuration === 'object' ? configuration as Record<string, unknown> : {};
}

export function isPlatformIncludedConfig(configuration: unknown): boolean {
  return parseInstanceConfiguration(configuration).billingMode === 'platform_included';
}

export const PLATFORM_INCLUDED_SQL = `COALESCE(configuration->>'billingMode', '') <> 'platform_included'`;

/** Live customer VPS rows only — excludes App Platform hidden rows and terminal statuses. */
export const PUBLIC_VPS_INSTANCE_SQL = `
  ${PLATFORM_INCLUDED_SQL}
  AND configuration->>'platformServerId' IS NULL
  AND id NOT IN (SELECT vps_instance_id FROM platform_servers WHERE vps_instance_id IS NOT NULL)
  AND status NOT IN ('deleted', 'failed')
`;

/** Same filter, qualified for joins that also select from `vps_plans`. */
export const PUBLIC_VPS_INSTANCE_QUALIFIED_SQL = `
  COALESCE(vps_instances.configuration->>'billingMode', '') <> 'platform_included'
  AND vps_instances.configuration->>'platformServerId' IS NULL
  AND vps_instances.id NOT IN (SELECT vps_instance_id FROM platform_servers WHERE vps_instance_id IS NOT NULL)
  AND vps_instances.status NOT IN ('deleted', 'failed')
`;

const PUBLIC_SERVER_KEYS = [
  'id',
  'organization_id',
  'plan_id',
  'label',
  'status',
  'region',
  'ipv4',
  'ipv6',
  'rdns_hostname',
  'deploy_type',
  'stack_slug',
  'backups_enabled',
  'pending_plan_id',
  'period_start',
  'period_end',
  'cancel_at_period_end',
  'agent_enrolled_at',
  'last_heartbeat_at',
  'agent_error',
  'agent_version',
  'metrics',
  'plan_name',
  'price_monthly',
  'min_ram_mb',
  'linode_type',
  'specifications',
  'primary_hostname',
  'created_at',
  'updated_at',
] as const;

/** Customer JSON for /api/platform/servers — no SSH keys or hidden VPS id. */
export function toPublicPlatformServer(row: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!row) return null;
  const out: Record<string, unknown> = {};
  for (const key of PUBLIC_SERVER_KEYS) {
    if (key in row) out[key] = row[key];
  }
  out.ssh_ready = Boolean(row.vps_instance_id);
  out.provisioned = Boolean(row.provider_instance_id);
  return out;
}

/** Live WSS liveness is process-local; callers pass isAgentConnected(id). */
export function attachAgentConnected(
  row: Record<string, unknown> | null | undefined,
  connected: boolean,
): Record<string, unknown> | null {
  if (!row) return null;
  return { ...row, agent_connected: Boolean(connected) };
}

export function vpsSshAuthFromConfiguration(configuration: unknown): {
  user: string;
  passwordEnc: string | null;
  privateKeyEnc: string | null;
} {
  const cfg = parseInstanceConfiguration(configuration);
  const auth = cfg.auth && typeof cfg.auth === 'object' ? cfg.auth as Record<string, unknown> : {};
  const nested = typeof auth.password_enc === 'string' ? auth.password_enc : null;
  const topLevel = typeof cfg.password_enc === 'string' ? cfg.password_enc : null;
  const user = typeof auth.user === 'string' && auth.user.trim() ? auth.user : 'root';
  const privateKeyEnc = typeof auth.private_key_enc === 'string' ? auth.private_key_enc : null;
  return { user, passwordEnc: nested || topLevel, privateKeyEnc };
}

export function requirePublicPanelUrl(raw: string | undefined | null): string {
  const panelUrl = String(raw || '').trim().replace(/\/$/, '');
  let hostname = '';
  try {
    hostname = new URL(panelUrl).hostname;
  } catch {
    throw new Error('CLIENT_URL must be a public origin reachable from Linode before App Platform can provision');
  }
  const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname.endsWith('.local');
  if (!hostname || loopback) {
    throw new Error('CLIENT_URL must be a public origin reachable from Linode (not localhost)');
  }
  return panelUrl;
}
