import fs from 'fs';
import path from 'path';
import { config } from '../config/index.js';
import { query } from '../lib/database.js';
import { Client as SSHClient } from 'ssh2';
import { encryptSecret, decryptSecret } from '../lib/crypto.js';
import { generateRescueKeypair, toSsh2PrivateKey } from '../lib/rescueKey.js';
import { PlatformAppError } from './platformAppService.js';
import { disconnectAgent, isAgentConnected } from './platformAgentBridge.js';
import { rdnsFqdn, requireRdnsBaseDomain } from '../lib/rdnsHostname.js';
import { generateOpaqueToken, hashPlatformToken } from '../lib/platformTokens.js';
import { requirePublicPanelUrl } from '../lib/platformInstance.js';
import { publicIpv6FromLinodeInstance } from '../lib/platformIpv6.js';
import { linodeService } from './linodeService.js';
import { refreshPlatformServerIpv6FromLinode, setPlatformServerIpv6Rdns } from './platformIpv6Service.js';
import { logActivity } from './activityLogger.js';
import { sendPlatformWelcomeEmail, resolveUserEmailAndName } from './emailService.js';
import { enqueuePlatformJob } from './platformJobs.js';
import { linkReservedIpToPlatformServer, releaseReservedIpClaim } from './reservedIpService.js';
const STACKSCRIPT_LABEL = 'GVPS App Platform Agent';
const SSH_REINSTALL_TIMEOUT_MS = 60_000;
const SSH_RESTART_TIMEOUT_MS = 30_000;
const AGENT_RESTART_COMMAND = 'systemctl reset-failed gvpscloud-agent.service 2>/dev/null || true; systemctl reset-failed skypanel-agent.service 2>/dev/null || true; systemctl restart gvpscloud-agent.service || systemctl restart skypanel-agent.service';
const STACKSCRIPT_IMAGES = ['linode/ubuntu24.04', 'linode/ubuntu22.04'];
const DEFAULT_IMAGE = 'linode/ubuntu24.04';
const SETTINGS_KEY = 'app_platform_stackscript_id';
const ENROLL_TTL_MINUTES = 12 * 60;

function stackscriptPath(): string {
  return path.join(process.cwd(), 'agent', 'stackscript.sh');
}

function parseStoredStackscriptId(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') return Number(value) || 0;
  if (value && typeof value === 'object' && 'id' in (value as object)) {
    return Number((value as { id?: unknown }).id) || 0;
  }
  return 0;
}

export async function upsertAppPlatformStackScript(): Promise<number> {
  const script = fs.readFileSync(stackscriptPath(), 'utf8');
  const stored = await query(
    `SELECT value FROM platform_settings WHERE key = $1`,
    [SETTINGS_KEY],
  );
  const storedId = parseStoredStackscriptId(stored.rows[0]?.value);
  let existing = storedId > 0 ? await linodeService.getStackScript(storedId) : null;
  // GET-by-id with our token is the script we already persist. Do not require
  // `mine === true` — that field is missing from some GET mappings and was
  // causing provision to throw and mint-or-fail instead of PUT.
  if (!existing) {
    existing = await linodeService.findStackScriptByLabel(STACKSCRIPT_LABEL);
    if (existing && existing.mine === false) existing = null;
  }
  if (!existing) {
    throw new Error(
      `App Platform StackScript "${STACKSCRIPT_LABEL}" was not found. Set platform_settings.${SETTINGS_KEY} to the existing owned script id. Refusing to mint a second script.`,
    );
  }
  const payload = {
    label: STACKSCRIPT_LABEL,
    script,
    images: STACKSCRIPT_IMAGES,
    is_public: false,
    description: 'GVPS App Platform first-boot: Docker, Caddy, agent enroll',
    rev_note: `app-platform ${new Date().toISOString()}`,
  };

  const saved = await linodeService.updateStackScript(existing.id, payload);

  await query(
    `INSERT INTO platform_settings (key, value)
     VALUES ($1, jsonb_build_object('id', $2::int, 'updatedAt', now()::text, 'label', $3::text))
     ON CONFLICT (key) DO UPDATE SET
       value = jsonb_build_object('id', $2::int, 'updatedAt', now()::text, 'label', $3::text),
       updated_at = now()`,
    [SETTINGS_KEY, saved.id, STACKSCRIPT_LABEL],
  );
  return saved.id;
}

export async function issueEnrollToken(
  serverId: string,
  opts?: { keepDeviceSession?: boolean },
): Promise<string> {
  const token = generateOpaqueToken(32);
  const hash = hashPlatformToken(token);
  const keepDeviceSession = Boolean(opts?.keepDeviceSession);
  // Reinstall must keep the live device token and socket so the agent can
  // receive agent.reinstall and consume this enroll token. First-boot has
  // no agent yet, so wiping the hash is fine.
  await query(
    `INSERT INTO platform_agent_credentials (server_id, enroll_token_hash, enroll_expires_at, enroll_used_at)
     VALUES ($1, $2, now() + ($3::int * interval '1 minute'), NULL)
     ON CONFLICT (server_id) DO UPDATE SET
       enroll_token_hash = EXCLUDED.enroll_token_hash,
       enroll_expires_at = EXCLUDED.enroll_expires_at,
       enroll_used_at = NULL,
       device_token_hash = CASE
         WHEN $4::boolean THEN platform_agent_credentials.device_token_hash
         ELSE NULL
       END,
       updated_at = now()`,
    [serverId, hash, ENROLL_TTL_MINUTES, keepDeviceSession],
  );
  if (!keepDeviceSession) {
    disconnectAgent(serverId, 'enroll-rotated');
  }
  return token;
}

async function loadProvisionServer(serverId: string): Promise<{
  gone: boolean;
  cancelled: boolean;
  status: string | null;
}> {
  const row = (await query(
    `SELECT status, cancel_at_period_end FROM platform_servers WHERE id = $1`,
    [serverId],
  )).rows[0];
  if (!row) return { gone: true, cancelled: true, status: null };
  const cancelled = row.status === 'destroyed' || Boolean(row.cancel_at_period_end);
  return { gone: false, cancelled, status: row.status };
}

async function destroyOrphanLinode(linodeId: number, reason: string): Promise<void> {
  try {
    await linodeService.deleteLinodeInstance(linodeId);
  } catch (err) {
    console.warn(`App Platform orphan Linode ${linodeId} delete failed (${reason}):`, (err as Error).message);
  }
}

export async function provisionPlatformServer(opts: {
  serverId: string;
  organizationId: string;
  userId: string;
  plan: any;
  region: string;
  deployType: 'docker';
  label: string;
  backupsEnabled?: boolean;
  /** Customer-supplied root password, strength-checked by the route. */
  rootPassword: string;
  /** Customer keys resolved org-scoped by the route; injected next to the platform key. */
  customerAuthorizedKeys?: string[];
  /** Create-time reserved IPv4, already claimed (status 'claiming') by the route. */
  reservedIp?: { id: string; address: string };
}): Promise<void> {
  await requireRdnsBaseDomain();
  const panelUrl = requirePublicPanelUrl(config.CLIENT_URL);
  const stackscriptId = await upsertAppPlatformStackScript();
  const enrollToken = await issueEnrollToken(opts.serverId);
  const rootPassword = opts.rootPassword;
  // Same cloud-boot authorized_keys injection regular VPS creation already
  // uses for customer-supplied keys — plain, proven, no Lish involved. The
  // platform key stays FIRST and is never replaced: the agent watchdog
  // restart, reinstall SSH fallback, and sshBridge all authenticate with it.
  // Customer keys are additive only.
  const { publicKeyOpenSsh, privateKeyPem } = generateRescueKeypair();
  const authorizedKeys = [
    publicKeyOpenSsh,
    ...(Array.isArray(opts.customerAuthorizedKeys) ? opts.customerAuthorizedKeys : []),
  ];

  const providerRow = await query(
    `SELECT id FROM service_providers WHERE type = 'linode' LIMIT 1`,
  );
  const providerId = providerRow.rows[0]?.id || null;

  const pre = await loadProvisionServer(opts.serverId);
  if (pre.gone || pre.cancelled) {
    if (opts.reservedIp) await releaseReservedIpClaim(opts.reservedIp.id);
    return;
  }

  // Do not send metadata.user_data. Ubuntu 24.04 runs cloud-init from that
  // field; a KEY=VALUE blob is not valid #cloud-config / #! script, and it
  // replaces the StackScript wrapper Linode would otherwise inject. UDFs
  // already arrive as env vars via stackscript_data.
  const created = await linodeService.createLinodeInstance({
    type: opts.plan.linode_type,
    region: opts.region,
    image: DEFAULT_IMAGE,
    label: `platform-${opts.serverId.replace(/-/g, '').slice(0, 12)}`.slice(0, 32),
    root_pass: rootPassword,
    authorized_keys: authorizedKeys,
    backups_enabled: opts.backupsEnabled === true,
    tags: [config.APP_PLATFORM_TAG],
    private_ip: false,
    // Official Linode create: top-level ipv4: [reserved] (not Linode interfaces),
    // same as the VPS create path.
    ...(opts.reservedIp ? { ipv4: [opts.reservedIp.address] } : {}),
    stackscript_id: stackscriptId,
    stackscript_data: {
      PANEL_URL: panelUrl,
      SERVER_ID: opts.serverId,
      ENROLL_TOKEN: enrollToken,
      DEPLOY_TYPE: opts.deployType,
    },
  });

  const providerInstanceId = String(created.id);
  const ipv4 =
    opts.reservedIp?.address ||
    (Array.isArray(created.ipv4) && created.ipv4[0] ? created.ipv4[0] : null);
  const ipv6 = publicIpv6FromLinodeInstance(created);
  const privateKeyEnc = encryptSecret(privateKeyPem, 'ssh');

  // Persist the Linode id before any other DB work so cancel/destroy can
  // always find it. If the customer cancelled during createLinodeInstance,
  // destroy the VM immediately (no refund — they already paid).
  const attached = await query(
    `UPDATE platform_servers
     SET provider_instance_id = $2,
         provider_id = $3,
         ipv4 = $4::inet,
         ipv6 = $7::inet,
         status = CASE WHEN status = 'destroyed' THEN status ELSE 'installing' END,
         ssh_public_key = $5,
         ssh_private_key_enc = $6,
         updated_at = now()
     WHERE id = $1
     RETURNING id, status, cancel_at_period_end`,
    [
      opts.serverId,
      providerInstanceId,
      providerId,
      ipv4,
      publicKeyOpenSsh,
      privateKeyEnc,
      ipv6,
    ],
  );
  if (attached.rows.length === 0 || attached.rows[0].status === 'destroyed' || attached.rows[0].cancel_at_period_end) {
    await destroyOrphanLinode(Number(created.id), 'cancelled-during-provision');
    if (opts.reservedIp) await releaseReservedIpClaim(opts.reservedIp.id);
    if (attached.rows.length > 0 && attached.rows[0].status !== 'destroyed') {
      await query(
        `UPDATE platform_servers SET status = 'destroyed', cancel_at_period_end = true, updated_at = now() WHERE id = $1`,
        [opts.serverId],
      );
    }
    return;
  }

  if (opts.reservedIp) {
    await linkReservedIpToPlatformServer({
      organizationId: opts.organizationId,
      reservedIpId: opts.reservedIp.id,
      platformServerId: opts.serverId,
      userId: opts.userId,
      address: opts.reservedIp.address,
      serverLabel: opts.label,
    });
  }

  const configuration = {
    platformServerId: opts.serverId,
    billingMode: 'platform_included',
    deployType: opts.deployType,
    region: opts.region,
    image: DEFAULT_IMAGE,
    auth: {
      method: 'password',
      user: 'root',
      password_enc: encryptSecret(rootPassword),
      private_key_enc: privateKeyEnc,
    },
  };

  try {
    const vpsInsert = await query(
      `INSERT INTO vps_instances (
         organization_id, plan_id, provider_id, provider_type, provider_instance_id,
         label, status, ip_address, configuration, created_by
       )
       VALUES ($1, $2, $3, 'linode', $4, $5, $6, $7, $8::jsonb, $9)
       RETURNING id`,
      [
        opts.organizationId,
        opts.plan.vps_plan_id || opts.plan.linode_type,
        providerId,
        providerInstanceId,
        opts.label,
        created.status || 'provisioning',
        ipv4,
        JSON.stringify(configuration),
        opts.userId,
      ],
    );

    await query(
      `UPDATE platform_servers
       SET vps_instance_id = $2, updated_at = now()
       WHERE id = $1 AND status <> 'destroyed'`,
      [opts.serverId, vpsInsert.rows[0].id],
    );
  } catch (err) {
    console.error('App Platform vps_instances insert failed; Linode id is already persisted:', err);
    await query(
      `UPDATE platform_servers SET agent_error = $2, updated_at = now() WHERE id = $1 AND status <> 'destroyed'`,
      [opts.serverId, (err as Error).message],
    );
  }

  try {
    const fw = await linodeService.createFirewall(
      `platform-${String(opts.serverId).slice(0, 8)}`,
      {
        inbound_policy: 'DROP',
        outbound_policy: 'ACCEPT',
        inbound: [
          { protocol: 'TCP', ports: '22', addresses: { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] }, action: 'ACCEPT', label: 'ssh' },
          { protocol: 'TCP', ports: '80', addresses: { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] }, action: 'ACCEPT', label: 'http' },
          { protocol: 'TCP', ports: '443', addresses: { ipv4: ['0.0.0.0/0'], ipv6: ['::/0'] }, action: 'ACCEPT', label: 'https' },
        ],
      },
      [config.APP_PLATFORM_TAG],
    );
    const fwId = Number((fw as any)?.id ?? (fw as any)?.data?.id);
    if (fwId) {
      await linodeService.attachFirewallToLinode(fwId, Number(providerInstanceId));
      await query(
        `UPDATE platform_servers SET firewall_id = $2, updated_at = now() WHERE id = $1 AND status <> 'destroyed'`,
        [opts.serverId, fwId],
      );
    }
  } catch (err) {
    console.warn('App Platform firewall setup failed:', (err as Error).message);
    await query(
      `UPDATE platform_servers SET agent_error = $2, updated_at = now() WHERE id = $1 AND status <> 'destroyed'`,
      [opts.serverId, `Firewall: ${(err as Error).message}`],
    );
  }

  void persistRdnsWhenReady(opts.serverId, Number(providerInstanceId), opts.label, opts.userId);
}

export async function persistRdnsWhenReady(
  serverId: string,
  linodeId: number,
  label: string,
  userId?: string,
): Promise<void> {
  try {
    await linodeService.setupCustomRDNSAsync(linodeId, label);
    const instance = await linodeService.getLinodeInstance(linodeId);
    const ipv4 = Array.isArray(instance.ipv4) && instance.ipv4[0] ? instance.ipv4[0] : null;
    if (!ipv4) return;
    const hostname = rdnsFqdn(ipv4, await requireRdnsBaseDomain());
    let ipv6 = publicIpv6FromLinodeInstance(instance);
    await query(
      `UPDATE platform_servers
       SET ipv4 = $2::inet, ipv6 = COALESCE($4::inet, ipv6), rdns_hostname = $3, updated_at = now()
       WHERE id = $1`,
      [serverId, ipv4, hostname, ipv6],
    );
    if (!ipv6) {
      ipv6 = await refreshPlatformServerIpv6FromLinode({ serverId, linodeId }).catch(() => null);
    }
    const ipv6Rdns = await setPlatformServerIpv6Rdns({ linodeId, hostname });
    await query(
      `UPDATE vps_instances SET ip_address = $2, status = 'running', updated_at = now() WHERE id = (
         SELECT vps_instance_id FROM platform_servers WHERE id = $1
       )`,
      [serverId, ipv4],
    );

    const server = (await query(`SELECT * FROM platform_servers WHERE id = $1`, [serverId])).rows[0];
    if (server?.created_by) {
      try {
        const { email, displayName } = await resolveUserEmailAndName(server.created_by);
        const plan = server.plan_id
          ? (await query(`SELECT name FROM platform_plans WHERE id = $1`, [server.plan_id])).rows[0]
          : null;
        if (email) {
          await sendPlatformWelcomeEmail({
            to: email,
            displayName,
            serverLabel: server.label,
            planName: plan?.name || 'App Platform',
            hostname,
            deployType: server.deploy_type,
          });
        }
      } catch (mailErr) {
        console.warn('platform_welcome email failed:', mailErr);
      }
    }
    if (userId) {
      await logActivity({
        userId,
        organizationId: server?.organization_id,
        eventType: 'platform.server.rdns',
        entityType: 'platform_server',
        entityId: serverId,
        message: `App Platform hostname ${hostname}`,
        status: 'success',
        metadata: { ipv4, ipv6, ipv6Rdns, hostname },
      });
    }
  } catch (err) {
    console.warn('App Platform rDNS persist failed:', (err as Error).message);
    await query(
      `UPDATE platform_servers SET agent_error = $2, updated_at = now() WHERE id = $1`,
      [serverId, `rDNS: ${(err as Error).message}`],
    );
  }
}

function shQuote(value: string): string {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function ipv4Host(value: unknown): string {
  return String(value || '').replace(/\/\d+$/, '').trim();
}

async function runSshCommand(opts: {
  host: string;
  privateKeyEnc: string;
  command: string;
  timeoutMs: number;
  timeoutMessage: string;
  failMessage: (code: number | null, stderr: string) => string;
}): Promise<void> {
  const privateKey = toSsh2PrivateKey(decryptSecret(opts.privateKeyEnc, 'ssh'));
  await new Promise<void>((resolve, reject) => {
    const ssh = new SSHClient();
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      try { ssh.end(); } catch { /* ignore */ }
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error(opts.timeoutMessage)), opts.timeoutMs);
    ssh.on('ready', () => {
      ssh.exec(opts.command, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          finish(err);
          return;
        }
        let stderr = '';
        stream.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        stream.on('close', (code: number | null) => {
          clearTimeout(timer);
          if (code === 0) finish();
          else finish(new Error(opts.failMessage(code, stderr.trim())));
        });
        stream.on('error', (streamErr: Error) => {
          clearTimeout(timer);
          finish(streamErr);
        });
      });
    });
    ssh.on('error', (err) => {
      clearTimeout(timer);
      finish(err);
    });
    try {
      ssh.connect({
        host: opts.host,
        port: 22,
        username: 'root',
        privateKey,
        readyTimeout: 20_000,
      });
    } catch (err) {
      clearTimeout(timer);
      finish(err as Error);
    }
  });
}

async function runSshBootstrap(opts: {
  host: string;
  privateKeyEnc: string;
  panelUrl: string;
  serverId: string;
  enrollToken: string;
}): Promise<void> {
  const bootstrapUrl = `${opts.panelUrl}/api/platform/agent/bootstrap.sh?serverId=${encodeURIComponent(opts.serverId)}`;
  const command = `curl -fsSL -H ${shQuote(`X-Platform-Enroll: ${opts.enrollToken}`)} ${shQuote(bootstrapUrl)} | bash`;
  await runSshCommand({
    host: opts.host,
    privateKeyEnc: opts.privateKeyEnc,
    command,
    timeoutMs: SSH_REINSTALL_TIMEOUT_MS,
    timeoutMessage: 'SSH reinstall timed out',
    failMessage: (code, stderr) => stderr || `SSH bootstrap exited ${code ?? 'unknown'}`,
  });
}

/** Light SSH wake: restart the agent unit without rotating enroll tokens. */
export async function restartAgentUnit(serverId: string): Promise<void> {
  const server = (await query(
    `SELECT ipv4, ssh_private_key_enc FROM platform_servers WHERE id = $1`,
    [serverId],
  )).rows[0] as { ipv4?: string | null; ssh_private_key_enc?: string | null } | undefined;
  if (!server) throw new Error('Server not found');
  const host = ipv4Host(server.ipv4);
  const privateKeyEnc = String(server.ssh_private_key_enc || '');
  if (!host || !privateKeyEnc) {
    throw new Error('SSH agent restart is unavailable (missing IPv4 or host key)');
  }
  await runSshCommand({
    host,
    privateKeyEnc,
    command: AGENT_RESTART_COMMAND,
    timeoutMs: SSH_RESTART_TIMEOUT_MS,
    timeoutMessage: 'SSH agent restart timed out',
    failMessage: (code, stderr) => stderr || `SSH agent restart exited ${code ?? 'unknown'}`,
  });
}

export async function reinstallAgent(serverId: string, organizationId: string): Promise<{ enrollToken: string; via: 'agent' | 'ssh' }> {
  const server = (await query(
    `SELECT * FROM platform_servers WHERE id = $1 AND organization_id = $2`,
    [serverId, organizationId],
  )).rows[0];
  if (!server) throw new PlatformAppError('Server not found', 404);
  if (!server.provider_instance_id) throw new PlatformAppError('Server has no provider instance', 409);
  // 'installing' stays allowed on purpose — a re-issued reinstall supersedes
  // the queued one below. Every other in-flight host transition (notably
  // 'migrating' during a plan change) makes a reinstall unsafe or meaningless.
  const reinstallBlockedStatuses = ['provisioning', 'migrating', 'booting', 'rebooting', 'suspended', 'destroyed'];
  if (reinstallBlockedStatuses.includes(String(server.status))) {
    throw new PlatformAppError(
      `Server is ${server.status} — wait for it to settle before reinstalling the agent`,
      409,
    );
  }
  const previousStatus = String(server.status || 'ready');
  const panelUrl = requirePublicPanelUrl(config.CLIENT_URL);
  const enrollToken = await issueEnrollToken(serverId, { keepDeviceSession: true });
  await query(
    `UPDATE platform_jobs
     SET status = 'cancelled', error_message = 'Superseded by a new reinstall', updated_at = now()
     WHERE server_id = $1
       AND action IN ('agent.reinstall', 'agent.update')
       AND status = 'queued'`,
    [serverId],
  );
  await query(
    `UPDATE platform_servers
     SET status = 'installing', agent_enrolled_at = NULL, last_heartbeat_at = NULL, updated_at = now()
     WHERE id = $1`,
    [serverId],
  );

  if (isAgentConnected(serverId)) {
    await enqueuePlatformJob({
      serverId,
      action: 'agent.reinstall',
      payload: {
        panelUrl,
        enrollToken,
        deployType: server.deploy_type,
      },
    });
    return { enrollToken, via: 'agent' };
  }

  const host = ipv4Host(server.ipv4);
  const privateKeyEnc = String(server.ssh_private_key_enc || '');
  if (!host || !privateKeyEnc) {
    await query(
      `UPDATE platform_servers SET status = $2, updated_at = now() WHERE id = $1 AND status = 'installing'`,
      [serverId, previousStatus === 'installing' ? 'degraded' : previousStatus],
    );
    throw new PlatformAppError('Agent is offline and SSH reinstall is unavailable (missing IPv4 or host key)', 503);
  }

  try {
    await runSshBootstrap({
      host,
      privateKeyEnc,
      panelUrl,
      serverId,
      enrollToken,
    });
  } catch (err) {
    await query(
      `UPDATE platform_servers SET status = $2, updated_at = now() WHERE id = $1 AND status = 'installing'`,
      [serverId, previousStatus === 'installing' ? 'degraded' : previousStatus],
    );
    throw new PlatformAppError(
      `Agent is offline and SSH reinstall failed: ${(err as Error).message || String(err)}`,
      503,
    );
  }
  return { enrollToken, via: 'ssh' };
}
