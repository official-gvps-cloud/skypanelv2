import bcrypt from 'bcryptjs';
import { query, transaction } from '../lib/database.js';
import { appPlatformHostname, resolveRdnsBaseDomain } from '../lib/rdnsHostname.js';
import { findReservedHostnameZone, validateCustomHostname } from '../lib/platformDomainValidation.js';
import { decryptEnvMap, encryptEnvMap } from '../lib/platformEnv.js';
import { hostnamePointsAtServer } from '../lib/platformDns.js';
import { encryptSecret, decryptSecret } from '../lib/crypto.js';
import { config } from '../config/index.js';
import { enqueuePlatformJob } from './platformJobs.js';
import { logActivity } from './activityLogger.js';
import type { PlatformAppDeployPayload, PlatformDomainOptions } from '../lib/platformAgentProtocol.js';
import { RESTART_POLICIES, type PlatformPublishedPort, type PlatformResourceLimits } from '../lib/platformCompose.js';
import { isSafeCaddyBasicAuthUser } from '../lib/caddyfileSafe.js';
import { isSafeDockerImageRef } from '../lib/platformDockerImage.js';
import type { PlatformEnvSchemaField } from '../lib/platformEnvSchema.js';
import { mintInstallationToken } from './platformGithubService.js';

export class PlatformAppError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function assertKindForDeployType(_kind: string, deployType: string) {
  if (deployType !== 'docker') {
    throw new PlatformAppError('App Platform servers are Docker-only');
  }
}

/**
 * Fill catalog `derive` fields from the app's primary hostname at deploy.
 * Fill-if-empty so already-installed apps that stored a typed URL keep it.
 */
export function applyDerivedTemplateEnv(
  env: Record<string, string>,
  opts: { envSchema?: unknown; primaryHostname?: string | null },
): void {
  const host = String(opts.primaryHostname || '').trim().replace(/^\.+|\.+$/g, '').toLowerCase();
  if (!host || !Array.isArray(opts.envSchema)) return;
  const appUrl = `https://${host}`;
  for (const field of opts.envSchema as PlatformEnvSchemaField[]) {
    const name = field?.name;
    if (!name || !field.derive) continue;
    if (env[name] != null && String(env[name]).trim() !== '') continue;
    if (field.derive === 'app_host') env[name] = host;
    else if (field.derive === 'app_url') env[name] = appUrl;
  }
}

/**
 * n8n secrets the customer copies (N8N_OWNER_PASSWORD) stay in env_enc.
 * At deploy we derive public URL + bcrypt hash for the container only,
 * then drop the plaintext so it never lands in the app directory.
 */
export async function applyTemplateRuntimeEnv(
  env: Record<string, string>,
  opts: { hostnames: string[]; rdnsHostname?: string | null; slug: string },
): Promise<void> {
  const isN8n = opts.slug === 'n8n' || Boolean(env.N8N_ENCRYPTION_KEY || env.N8N_OWNER_PASSWORD);
  if (!isN8n) return;
  const publicHost = opts.hostnames[0] || (opts.rdnsHostname ? appPlatformHostname(opts.slug, opts.rdnsHostname) : '');
  if (publicHost) {
    if (!String(env.N8N_HOST || '').trim()) env.N8N_HOST = publicHost;
    if (!String(env.N8N_PROTOCOL || '').trim()) env.N8N_PROTOCOL = 'https';
    if (!String(env.WEBHOOK_URL || '').trim()) env.WEBHOOK_URL = `https://${publicHost}/`;
    if (!String(env.N8N_OWNER_EMAIL || '').trim()) env.N8N_OWNER_EMAIL = `admin@${publicHost}`;
  }
  if (!String(env.N8N_OWNER_FIRST_NAME || '').trim()) env.N8N_OWNER_FIRST_NAME = 'Admin';
  if (!String(env.N8N_OWNER_LAST_NAME || '').trim()) env.N8N_OWNER_LAST_NAME = 'User';
  if (!String(env.N8N_OWNER_PASSWORD || '').trim() && String(env.N8N_BASIC_AUTH_PASSWORD || '').trim()) {
    env.N8N_OWNER_PASSWORD = String(env.N8N_BASIC_AUTH_PASSWORD);
  }
  if (!String(env.N8N_INSTANCE_OWNER_MANAGED_BY_ENV || '').trim()) {
    env.N8N_INSTANCE_OWNER_MANAGED_BY_ENV = 'true';
  }
  const ownerPassword = String(env.N8N_OWNER_PASSWORD || '').trim();
  if (ownerPassword && !String(env.N8N_INSTANCE_OWNER_PASSWORD_HASH || '').trim()) {
    env.N8N_INSTANCE_OWNER_PASSWORD_HASH = await bcrypt.hash(ownerPassword, 10);
  }
  delete env.N8N_OWNER_PASSWORD;
}

export async function getOrgServer(serverId: string, organizationId: string) {
  const result = await query(
    `SELECT * FROM platform_servers WHERE id = $1 AND organization_id = $2 AND status <> 'destroyed'`,
    [serverId, organizationId],
  );
  if (result.rows.length === 0) throw new PlatformAppError('Server not found', 404);
  return result.rows[0];
}

/**
 * Read-path loader for viewer endpoints: platform admins (role verified
 * server-side by authenticateToken) may inspect any organization's server,
 * mirroring the admin view path the VPS surface has always had. Everyone
 * else gets the same org-scoped lookup as getOrgServer. Mutations must
 * keep using getOrgServer — admin manage actions live in the admin
 * console (`/api/admin/app-platform/*`), not the customer surface.
 */
export async function getServerForViewer(
  serverId: string,
  user: { role?: string | null; organizationId?: string | null },
) {
  if (user?.role === 'admin') {
    const result = await query(
      `SELECT * FROM platform_servers WHERE id = $1 AND status <> 'destroyed'`,
      [serverId],
    );
    if (result.rows.length === 0) throw new PlatformAppError('Server not found', 404);
    return result.rows[0];
  }
  return getOrgServer(serverId, String(user?.organizationId ?? ''));
}

export async function createPlatformApp(input: {
  organizationId: string;
  userId: string;
  serverId: string;
  kind: 'git' | 'image' | 'template';
  name: string;
  slug: string;
  image?: string;
  gitRepo?: string;
  gitBranch?: string;
  dockerfilePath?: string;
  templateId?: string;
  env?: Record<string, string>;
  registryUser?: string;
  registryPassword?: string;
  webService?: string;
  webPort?: number;
  extraPorts?: PlatformPublishedPort[];
}) {
  const server = await getOrgServer(input.serverId, input.organizationId);
  if (!['ready', 'degraded'].includes(server.status)) {
    throw new PlatformAppError('Server is not ready for deploys', 409);
  }
  if (server.stack_slug) {
    throw new PlatformAppError(
      `This server is managed by ${server.stack_slug} — apps are created inside that panel, not here`,
      409,
    );
  }
  if (!server.rdns_hostname) {
    throw new PlatformAppError('Server hostname is not ready yet', 409);
  }
  assertKindForDeployType(input.kind, server.deploy_type);
  if (!input.name?.trim() || !input.slug?.trim()) {
    throw new PlatformAppError('name and slug are required');
  }
  if (input.kind === 'image' && !input.image?.trim()) {
    throw new PlatformAppError('image is required for image apps');
  }
  if (input.kind === 'git' && !input.gitRepo?.trim()) {
    throw new PlatformAppError('gitRepo is required for git apps');
  }

  // Image apps get the same source validation the update path applies: a
  // spawn-safe image ref and a normalized port declaration.
  const imagePorts = input.kind === 'image' ? normalizeImageAppPorts(input) : null;
  if (input.kind === 'image') {
    if (/\s/.test(input.image!)) {
      throw new PlatformAppError('Image reference cannot contain whitespace');
    }
    if (!isSafeDockerImageRef(input.image)) {
      throw new PlatformAppError('Invalid image reference');
    }
  }

  const plan = server.plan_id
    ? (await query(`SELECT min_ram_mb FROM platform_plans WHERE id = $1`, [server.plan_id])).rows[0]
    : null;
  if (input.kind === 'template' && input.templateId) {
    const tmpl = (await query(`SELECT min_ram_mb FROM platform_templates WHERE id = $1 AND is_active = true`, [input.templateId])).rows[0];
    if (!tmpl) throw new PlatformAppError('Template not found', 404);
    if (plan && Number(tmpl.min_ram_mb) > Number(plan.min_ram_mb)) {
      throw new PlatformAppError('This template needs more RAM than the server plan provides');
    }
  }

  const envEnc: Record<string, string> = encryptEnvMap(input.env);
  if (input.registryPassword) {
    envEnc.__registry_user = encryptSecret(input.registryUser || '', 'provider');
    envEnc.__registry_password = encryptSecret(input.registryPassword, 'provider');
  }

  const hostname = appPlatformHostname(input.slug, server.rdns_hostname);

  return transaction(async (client) => {
    const taken = await client.query(
      `SELECT 1 FROM platform_app_domains WHERE hostname = $1`,
      [hostname],
    );
    if (taken.rows.length) throw new PlatformAppError('Hostname already in use');

    const appRes = await client.query(
      `INSERT INTO platform_apps (
         server_id, organization_id, kind, name, slug, image, git_repo, git_branch,
         dockerfile_path, template_id, env_enc, status, created_by, web_service, web_port, extra_ports
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,'pending',$12,$13,$14,$15::jsonb)
       RETURNING *`,
      [
        input.serverId,
        input.organizationId,
        input.kind,
        input.name,
        input.slug,
        input.image || null,
        input.gitRepo || null,
        input.gitBranch || 'main',
        input.dockerfilePath || null,
        input.templateId || null,
        JSON.stringify(envEnc),
        input.userId,
        imagePorts ? imagePorts.webService : input.webService || null,
        imagePorts ? imagePorts.webPort : input.webPort || null,
        JSON.stringify(imagePorts ? imagePorts.extraPorts : input.extraPorts || []),
      ],
    );
    const app = appRes.rows[0];
    await client.query(
      `INSERT INTO platform_app_domains (app_id, hostname, kind, is_primary, ssl_status, dns_status)
       VALUES ($1, $2, 'platform', true, 'pending', 'verified')`,
      [app.id, hostname],
    );
    await logActivity({
      userId: input.userId,
      organizationId: input.organizationId,
      eventType: 'platform.app.created',
      entityType: 'platform_app',
      entityId: app.id,
      message: `Created app ${app.name} on ${server.label}`,
      status: 'success',
      metadata: { kind: input.kind, hostname },
    });
    return app;
  });
}

/** Active (platform, or dns-verified custom) domains for an app, as agent-ready options. */
async function loadActiveDomainOptions(appId: string): Promise<PlatformDomainOptions[]> {
  const result = await query(
    `SELECT hostname, kind, dns_status, is_primary, basic_auth_user, basic_auth_hash, www_redirect
     FROM platform_app_domains WHERE app_id = $1
     ORDER BY is_primary DESC, kind ASC, hostname ASC`,
    [appId],
  );
  return result.rows
    .filter((d) => d.kind === 'platform' || d.dns_status === 'verified')
    .map((d) => {
      const user = d.basic_auth_user || undefined;
      const hash = d.basic_auth_hash || undefined;
      const authSafe = Boolean(user && hash && isSafeCaddyBasicAuthUser(user));
      return {
        hostname: d.hostname,
        basicAuthUser: authSafe ? user : undefined,
        basicAuthHash: authSafe ? hash : undefined,
        wwwRedirect: Boolean(d.www_redirect),
      };
    });
}

/**
 * Rewrite an app's Caddy-facing domain list and reload — without touching
 * containers. `caddy.reload` alone only re-reads the Caddyfile; it never
 * rewrites the per-app hostnames.json the agent generates it from, so a
 * newly-verified or newly-removed custom domain needs this instead.
 */
async function syncAppDomains(appId: string, serverId: string): Promise<void> {
  const domains = await loadActiveDomainOptions(appId);
  await enqueuePlatformJob({
    serverId,
    appId,
    action: 'app.domains.sync',
    payload: { appId, domains },
  });
}

/** ACME is rarely finished the instant Caddy reloads; delay the first handshake. */
export const TLS_CHECK_DELAY_MS = 45_000;

function tlsCheckJobPayload(
  row: { id: string; hostname: string },
  opts?: { delayMs?: number; tlsRetry?: number },
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    domainId: row.id,
    hostname: row.hostname,
  };
  const delayMs = opts?.delayMs ?? TLS_CHECK_DELAY_MS;
  if (delayMs > 0) {
    payload.notBefore = new Date(Date.now() + delayMs).toISOString();
  }
  if (opts?.tlsRetry) payload.tlsRetry = opts.tlsRetry;
  return payload;
}

/** Verify Caddy actually holds a trusted certificate for each active domain, rather than assuming. */
export async function enqueueDomainTlsChecks(
  appId: string,
  opts?: { delayMs?: number; tlsRetry?: number },
): Promise<void> {
  const result = await query(
    `SELECT d.id, d.hostname, a.server_id
     FROM platform_app_domains d
     JOIN platform_apps a ON a.id = d.app_id
     WHERE d.app_id = $1 AND (d.kind = 'platform' OR d.dns_status = 'verified')`,
    [appId],
  );
  for (const row of result.rows) {
    await enqueuePlatformJob({
      serverId: row.server_id,
      appId,
      action: 'domain.tls_check',
      payload: tlsCheckJobPayload(row, opts),
    });
  }
}

export async function enqueueDomainTlsCheckRetry(opts: {
  serverId: string;
  appId: string;
  domainId: string;
  hostname: string;
}): Promise<void> {
  await enqueuePlatformJob({
    serverId: opts.serverId,
    appId: opts.appId,
    action: 'domain.tls_check',
    payload: tlsCheckJobPayload(
      { id: opts.domainId, hostname: opts.hostname },
      { delayMs: TLS_CHECK_DELAY_MS, tlsRetry: 1 },
    ),
  });
}

/**
 * An app can outlive the template version it was installed from (builtin
 * catalogs are versioned and superseded rows get archived). Point it back at
 * the active builtin row for the same slug so a redeploy picks up catalog
 * fixes without asking the customer to reinstall. Admin-authored rows are
 * never touched, and an archived row an admin deliberately restored stays put.
 */
export async function retargetArchivedBuiltinTemplate(app: {
  id?: string;
  kind?: string;
  template_id?: string | null;
}): Promise<string | null> {
  if (app.kind !== 'template' || !app.template_id || !app.id) return null;
  const active = (await query(
    `SELECT cur.slug, act.id AS active_id
     FROM platform_templates cur
     JOIN platform_templates act
       ON act.slug = cur.slug AND act.is_active = true AND act.is_builtin = true
     WHERE cur.id = $1 AND cur.is_builtin = true AND cur.is_active = false`,
    [app.template_id],
  )).rows[0];
  if (!active?.active_id) return null;
  await query(`UPDATE platform_apps SET template_id = $2, updated_at = now() WHERE id = $1`, [
    app.id,
    active.active_id,
  ]);
  return active.active_id as string;
}

export async function buildDeployPayload(appId: string, organizationId: string): Promise<{
  server: any;
  app: any;
  payload: PlatformAppDeployPayload;
}> {
  const appRes = await query(
    `SELECT a.*, s.deploy_type, s.id AS server_id, s.rdns_hostname, s.organization_id AS org_id
     FROM platform_apps a
     JOIN platform_servers s ON s.id = a.server_id
     WHERE a.id = $1 AND a.organization_id = $2`,
    [appId, organizationId],
  );
  if (!appRes.rows.length) throw new PlatformAppError('App not found', 404);
  const app = appRes.rows[0];
  const retargetedTemplateId = await retargetArchivedBuiltinTemplate(app);
  if (retargetedTemplateId) app.template_id = retargetedTemplateId;
  const server = await getOrgServer(app.server_id, organizationId);
  const domainOptions = await loadActiveDomainOptions(appId);
  const hostnames = domainOptions.map((d) => d.hostname);

  const env = decryptEnvMap(app.env_enc);
  const registryUser = env.__registry_user;
  const registryPassword = env.__registry_password;
  delete env.__registry_user;
  delete env.__registry_password;

  let composeYaml: string | undefined;
  let webService: string | undefined = app.web_service || undefined;
  let webPort: number | undefined = app.web_port || undefined;
  let extraPorts: PlatformPublishedPort[] | undefined = Array.isArray(app.extra_ports) ? app.extra_ports : undefined;
  let envSchema: unknown;
  if (app.kind === 'template' && app.template_id) {
    const tmpl = (await query(
      `SELECT compose_yaml, web_service, web_port, extra_ports, env_schema FROM platform_templates WHERE id = $1`,
      [app.template_id],
    )).rows[0];
    composeYaml = tmpl?.compose_yaml;
    webService = webService || tmpl?.web_service || undefined;
    webPort = webPort || tmpl?.web_port || undefined;
    envSchema = tmpl?.env_schema;
    if (!extraPorts?.length && Array.isArray(tmpl?.extra_ports) && tmpl.extra_ports.length) {
      extraPorts = tmpl.extra_ports;
    }
  }

  const primaryHostname = hostnames[0]
    || (app.slug && server.rdns_hostname ? appPlatformHostname(app.slug, server.rdns_hostname) : '');
  applyDerivedTemplateEnv(env, { envSchema, primaryHostname });
  await applyTemplateRuntimeEnv(env, {
    hostnames,
    rdnsHostname: server.rdns_hostname,
    slug: app.slug,
  });

  let gitToken: string | undefined;
  if (app.kind === 'git' && app.git_repo) {
    try {
      gitToken = await mintInstallationToken(organizationId);
    } catch (err) {
      throw new PlatformAppError(
        `GitHub App is not connected or could not mint a token: ${(err as Error).message}`,
        409,
      );
    }
  }

  const resourceLimits = app.resource_limits && typeof app.resource_limits === 'object'
    ? (app.resource_limits as PlatformResourceLimits)
    : undefined;

  const payload: PlatformAppDeployPayload = {
    deploy_type: server.deploy_type,
    appId: app.id,
    slug: app.slug,
    kind: app.kind,
    hostnames,
    domains: domainOptions,
    image: app.image || undefined,
    registryUser,
    registryPassword,
    gitCloneUrl: app.git_repo || undefined,
    gitToken,
    gitBranch: app.git_branch || undefined,
    dockerfilePath: app.dockerfile_path || undefined,
    composeYaml,
    env,
    webService,
    webPort,
    extraPorts,
    restartPolicy: app.restart_policy || undefined,
    resources: resourceLimits && (resourceLimits.cpus || resourceLimits.memoryMb) ? resourceLimits : undefined,
  };
  return { server, app, payload };
}

// gitSha reaches `git fetch origin <sha>` on the app server; anything that is
// not a plain hex commit SHA could be parsed by git as an option (e.g.
// `--upload-pack=<cmd>` executes a command during fetch).
const GIT_SHA_PATTERN = /^[0-9a-f]{7,64}$/i;

export async function enqueueDeploy(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  source: 'push' | 'manual' | 'template' | 'webhook';
  gitSha?: string;
  imageOverride?: string;
  rollbackOf?: string;
}) {
  if (
    opts.gitSha !== undefined &&
    (typeof opts.gitSha !== 'string' || !GIT_SHA_PATTERN.test(opts.gitSha))
  ) {
    throw new PlatformAppError('gitSha must be a 7-64 character hexadecimal commit SHA', 400);
  }
  const { server, app, payload } = await buildDeployPayload(opts.appId, opts.organizationId);
  if (app.kind === 'image' && !payload.image) {
    throw new PlatformAppError('This app has no image set — update its source before deploying', 409);
  }
  if (app.kind === 'git' && !payload.gitCloneUrl) {
    throw new PlatformAppError('This app has no git repository set — update its source before deploying', 409);
  }
  if (opts.gitSha) payload.gitSha = opts.gitSha;
  if (opts.imageOverride) payload.image = opts.imageOverride;
  const dep = await transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO platform_deployments (
         app_id, organization_id, source, commit_sha, image_ref, rollback_of, status, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'queued', $7)
       RETURNING *`,
      [
        opts.appId,
        opts.organizationId,
        opts.source,
        opts.gitSha || null,
        opts.imageOverride || null,
        opts.rollbackOf || null,
        opts.userId,
      ],
    );
    await client.query(`UPDATE platform_apps SET status = 'deploying', updated_at = now() WHERE id = $1`, [opts.appId]);
    await enqueuePlatformJob({
      serverId: server.id,
      appId: app.id,
      deploymentId: inserted.rows[0].id,
      action: 'app.deploy',
      payload,
    }, client);
    return inserted.rows[0];
  });
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.app.deployed',
    entityType: 'platform_app',
    entityId: app.id,
    message: `Deploy queued for ${app.name}`,
    status: 'info',
    metadata: { source: opts.source, deploy_type: payload.deploy_type, rollbackOf: opts.rollbackOf },
  });
  return dep;
}

/**
 * Re-deploy a past successful deployment's exact ref: the git commit for a
 * git app, or the built/pulled image for an image or template app. Creates a
 * new deployment row (source stays 'manual'; `rollback_of` records the link)
 * rather than mutating history.
 */
export async function rollbackDeployment(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  deploymentId: string;
}) {
  const app = await getOrgApp(opts.appId, opts.organizationId);
  const target = (await query(
    `SELECT * FROM platform_deployments WHERE id = $1 AND app_id = $2 AND organization_id = $3`,
    [opts.deploymentId, opts.appId, opts.organizationId],
  )).rows[0];
  if (!target) throw new PlatformAppError('Deployment not found', 404);
  if (target.status !== 'succeeded') {
    throw new PlatformAppError('Only a succeeded deployment can be rolled back to');
  }
  if (app.kind === 'template') {
    throw new PlatformAppError('Template apps redeploy the template\'s fixed image — use Redeploy, not Rollback');
  }
  if (app.kind === 'git' && !target.commit_sha) {
    throw new PlatformAppError('That deployment has no recorded commit to roll back to');
  }
  if (app.kind !== 'git' && !target.image_digest && !target.image_ref) {
    throw new PlatformAppError('That deployment has no recorded image to roll back to');
  }
  return enqueueDeploy({
    appId: opts.appId,
    organizationId: opts.organizationId,
    userId: opts.userId,
    source: 'manual',
    gitSha: app.kind === 'git' ? target.commit_sha : undefined,
    imageOverride: app.kind !== 'git' ? (target.image_digest || target.image_ref) : undefined,
    rollbackOf: target.id,
  });
}

export async function setResourceLimits(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  resources: PlatformResourceLimits;
  redeploy?: boolean;
}) {
  const app = await getOrgApp(opts.appId, opts.organizationId);
  await query(`UPDATE platform_apps SET resource_limits = $2::jsonb, updated_at = now() WHERE id = $1`, [
    opts.appId,
    JSON.stringify(opts.resources || {}),
  ]);
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.app.limits_changed',
    entityType: 'platform_app',
    entityId: opts.appId,
    message: `Resource limits updated for ${app.name}`,
    status: 'info',
    metadata: opts.resources,
  });
  if (opts.redeploy) {
    return enqueueDeploy({ appId: opts.appId, organizationId: opts.organizationId, userId: opts.userId, source: 'manual' });
  }
  return null;
}

export async function setRestartPolicy(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  restartPolicy: string;
  redeploy?: boolean;
}) {
  if (!RESTART_POLICIES.includes(opts.restartPolicy as (typeof RESTART_POLICIES)[number])) {
    throw new PlatformAppError(`restartPolicy must be one of: ${RESTART_POLICIES.join(', ')}`);
  }
  const app = await getOrgApp(opts.appId, opts.organizationId);
  await query(`UPDATE platform_apps SET restart_policy = $2, updated_at = now() WHERE id = $1`, [
    opts.appId,
    opts.restartPolicy,
  ]);
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.app.restart_policy_changed',
    entityType: 'platform_app',
    entityId: opts.appId,
    message: `Restart policy set to ${opts.restartPolicy} for ${app.name}`,
    status: 'info',
  });
  if (opts.redeploy) {
    return enqueueDeploy({ appId: opts.appId, organizationId: opts.organizationId, userId: opts.userId, source: 'manual' });
  }
  return null;
}

const IMAGE_APP_SERVICE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

function parsePortField(value: unknown, label: string): number | null {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new PlatformAppError(`${label} must be an integer between 1 and 65535 (got ${String(value)})`);
  }
  return n;
}

/** Validate/normalize the port declaration for a single-service image app (no compose file to check services against). */
function normalizeImageAppPorts(input: {
  webService?: unknown;
  webPort?: unknown;
  extraPorts?: unknown;
}): { webService: string; webPort: number; extraPorts: PlatformPublishedPort[] } {
  const webService = String(input.webService ?? '').trim() || 'app';
  if (!IMAGE_APP_SERVICE_NAME.test(webService)) {
    throw new PlatformAppError(`Web service name "${webService}" is invalid (letters, digits, . _ - only)`);
  }
  const webPort = parsePortField(input.webPort, 'Web port') ?? 80;

  const extra: PlatformPublishedPort[] = [];
  if (Array.isArray(input.extraPorts)) {
    const seen = new Set<string>();
    for (const raw of input.extraPorts) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const entry = raw as { service?: unknown; target?: unknown; published?: unknown; protocol?: unknown };
      const service = String(entry.service ?? '').trim();
      if (!service) throw new PlatformAppError('Each extra port needs a service name');
      if (!IMAGE_APP_SERVICE_NAME.test(service)) {
        throw new PlatformAppError(`Extra port service name "${service}" is invalid (letters, digits, . _ - only)`);
      }
      if (service === webService) {
        throw new PlatformAppError(
          `Extra port service "${service}" duplicates the web service — set the web port instead`,
        );
      }
      const target = parsePortField(entry.target, `Container port on "${service}"`);
      if (target === null) throw new PlatformAppError('Each extra port needs a container port');
      const published = parsePortField(entry.published, `Host port on "${service}"`);
      const protocol = String(entry.protocol || 'tcp').toLowerCase() === 'udp' ? 'udp' : 'tcp';
      const key = `${service}:${target}:${protocol}`;
      if (seen.has(key)) continue;
      seen.add(key);
      extra.push({ service, target, ...(published !== null ? { published } : {}), protocol });
    }
  }
  return { webService, webPort, extraPorts: extra };
}

/**
 * Update an image app's source: image ref, web service/port, extra ports, and
 * private-registry credentials. Only image apps — git/template sources are
 * fixed at create, and rewriting them here would desync the deploy payload
 * from the stored repo/template rows.
 */
export async function updatePlatformAppSource(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  image?: unknown;
  webService?: unknown;
  webPort?: unknown;
  extraPorts?: unknown;
  registryUser?: unknown;
  registryPassword?: unknown;
  redeploy?: boolean;
}): Promise<{ app: any; deployment: any }> {
  const app = await getOrgApp(opts.appId, opts.organizationId);
  if (app.kind !== 'image') {
    throw new PlatformAppError('Only image apps can edit their source here', 409);
  }
  if (app.status === 'deploying') {
    throw new PlatformAppError('Wait for the current deploy to finish before changing the source', 409);
  }

  const image = String(opts.image ?? '').trim();
  if (!image) throw new PlatformAppError('image is required');
  if (/\s/.test(image)) throw new PlatformAppError('Image reference cannot contain whitespace');
  if (!isSafeDockerImageRef(image)) throw new PlatformAppError('Invalid image reference');
  const ports = normalizeImageAppPorts(opts);

  const registryUser = String(opts.registryUser ?? '').trim();
  const hasPasswordKey = Object.prototype.hasOwnProperty.call(opts, 'registryPassword')
    && opts.registryPassword !== undefined;

  await query(
    `UPDATE platform_apps
     SET image = $2, web_service = $3, web_port = $4, extra_ports = $5::jsonb, updated_at = now()
     WHERE id = $1`,
    [opts.appId, image, ports.webService, ports.webPort, JSON.stringify(ports.extraPorts)],
  );

  // Registry credential semantics:
  // - registryPassword provided and non-empty → store user+password
  // - registryPassword provided as '' with a registryUser → clear stored credentials
  // - registryPassword key absent → keep whatever is stored
  if (hasPasswordKey) {
    const password = String(opts.registryPassword ?? '');
    const currentEnv = decryptEnvMap(app.env_enc);
    if (password) {
      if (!registryUser) throw new PlatformAppError('registryUser is required when setting a registry password');
      currentEnv.__registry_user = registryUser;
      currentEnv.__registry_password = password;
    } else {
      delete currentEnv.__registry_user;
      delete currentEnv.__registry_password;
    }
    await query(
      `UPDATE platform_apps SET env_enc = $2::jsonb, updated_at = now() WHERE id = $1`,
      [opts.appId, JSON.stringify(encryptEnvMap(currentEnv))],
    );
  } else if (registryUser) {
    // Username-only edit: preserve the stored password by rewriting user alongside it.
    const currentEnv = decryptEnvMap(app.env_enc);
    if (currentEnv.__registry_password) {
      currentEnv.__registry_user = registryUser;
      await query(
        `UPDATE platform_apps SET env_enc = $2::jsonb, updated_at = now() WHERE id = $1`,
        [opts.appId, JSON.stringify(encryptEnvMap(currentEnv))],
      );
    }
  }

  const updated = await getOrgApp(opts.appId, opts.organizationId);
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.app.source_changed',
    entityType: 'platform_app',
    entityId: opts.appId,
    message: `Source updated for ${app.name}`,
    status: 'info',
    metadata: { image },
  });

  let deployment: any = null;
  if (opts.redeploy) {
    deployment = await enqueueDeploy({
      appId: opts.appId,
      organizationId: opts.organizationId,
      userId: opts.userId,
      source: 'manual',
    });
  }
  return { app: updated, deployment };
}

function panelHostnameFromConfig(): string | null {
  try {
    return new URL(config.CLIENT_URL).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export const DNS_CHECK_COOLDOWN_MS = 5 * 60 * 1000;
export const DNS_CHECK_MAX_FAILURES = 10;

function dnsCheckCooldownRemainingMs(lastChecked: string | Date | null | undefined): number {
  if (!lastChecked) return 0;
  const elapsed = Date.now() - new Date(lastChecked).getTime();
  if (!Number.isFinite(elapsed)) return 0;
  return Math.max(0, DNS_CHECK_COOLDOWN_MS - elapsed);
}

function dnsCheckCooldownMessage(remainingMs: number): string {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `Next DNS check in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
}

type DomainVerifyRow = {
  id: string;
  hostname: string;
  kind: string;
  app_id: string;
  server_id: string;
  ipv4: string | null;
  ipv6: string | null;
  rdns_hostname: string | null;
  provider_instance_id: string | null;
  dns_last_checked_at?: string | Date | null;
  organization_id?: string | null;
  created_by?: string | null;
};

async function removeCustomDomainRow(opts: {
  id: string;
  hostname: string;
  appId: string;
  serverId: string;
  organizationId?: string | null;
  userId?: string | null;
  auto?: boolean;
}): Promise<void> {
  await query(`DELETE FROM platform_app_domains WHERE id = $1`, [opts.id]);
  await syncAppDomains(opts.appId, opts.serverId);
  if (opts.auto && opts.organizationId) {
    await logActivity({
      userId: opts.userId || '00000000-0000-0000-0000-000000000000',
      organizationId: opts.organizationId,
      eventType: 'platform.domain.removed',
      entityType: 'platform_app_domain',
      entityId: opts.id,
      message: `Removed custom domain ${opts.hostname} after ${DNS_CHECK_MAX_FAILURES} failed DNS checks`,
      status: 'warning',
      metadata: { appId: opts.appId, auto: true, reason: 'dns_check_exhausted' },
    }).catch(() => undefined);
  }
}

export async function addCustomDomain(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  hostname: string;
}) {
  const validated = validateCustomHostname(opts.hostname);
  if ('error' in validated) throw new PlatformAppError(validated.error);
  const host = validated.hostname;

  const appRes = await query(
    `SELECT a.*, s.id AS server_id, s.ipv4::text AS ipv4, s.ipv6::text AS ipv6,
            s.rdns_hostname, s.provider_instance_id
     FROM platform_apps a
     JOIN platform_servers s ON s.id = a.server_id
     WHERE a.id = $1 AND a.organization_id = $2`,
    [opts.appId, opts.organizationId],
  );
  if (!appRes.rows.length) throw new PlatformAppError('App not found', 404);
  const app = appRes.rows[0];

  // The rDNS zone and the panel's own host are platform infrastructure —
  // letting customers claim names under them collides with server/app
  // hostnames and enables brand-zone phishing.
  const rdnsBase = await resolveRdnsBaseDomain();
  const reservedZone = findReservedHostnameZone(host, [rdnsBase, panelHostnameFromConfig()]);
  if (reservedZone) {
    throw new PlatformAppError(
      `Hostnames under ${reservedZone} are reserved for platform infrastructure. Add a domain you control, such as app.yourdomain.com.`,
    );
  }

  const taken = await query(`SELECT 1 FROM platform_app_domains WHERE hostname = $1`, [host]);
  if (taken.rows.length) {
    throw new PlatformAppError('This hostname is already connected to an app on this platform');
  }
  const inserted = await query(
    `INSERT INTO platform_app_domains (app_id, hostname, kind, is_primary, ssl_status, dns_status)
     VALUES ($1, $2, 'custom', false, 'pending', 'pending')
     RETURNING id, app_id, hostname, kind, is_primary, ssl_status, dns_status,
               dns_check_count, dns_last_checked_at, created_at, updated_at`,
    [opts.appId, host],
  );
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.domain.added',
    entityType: 'platform_app_domain',
    entityId: inserted.rows[0].id,
    message: `Added custom domain ${host}`,
    status: 'success',
    metadata: { appId: opts.appId },
  });

  const domain = inserted.rows[0];
  try {
    const result = await verifyDomainRow({
      id: domain.id,
      hostname: domain.hostname,
      kind: domain.kind,
      app_id: opts.appId,
      server_id: app.server_id,
      ipv4: app.ipv4,
      ipv6: app.ipv6,
      rdns_hostname: app.rdns_hostname,
      provider_instance_id: app.provider_instance_id,
      organization_id: opts.organizationId,
      created_by: opts.userId,
    }, { enforceCooldown: false });
    if (result.verified) {
      return {
        ...domain,
        dns_status: 'verified',
        ssl_status: 'pending',
        dns_last_checked_at: new Date().toISOString(),
      };
    }
  } catch (error) {
    if (!(error instanceof PlatformAppError)) throw error;
  }
  return { ...domain, dns_status: 'error' };
}

/**
 * Shared verify path for add, the manual route, and the background sweep:
 * live DNS check against the server's IPv4/IPv6/rDNS hostname. Failures
 * increment dns_check_count; the 10th miss deletes the row. Success does
 * not count toward that cap. Manual Verify is 429 inside the 5-minute window.
 */
async function verifyDomainRow(
  row: DomainVerifyRow,
  opts?: { enforceCooldown?: boolean },
): Promise<{ verified: boolean; resolved: string[] }> {
  const remaining = dnsCheckCooldownRemainingMs(row.dns_last_checked_at);
  if (opts?.enforceCooldown !== false && remaining > 0) {
    if (opts?.enforceCooldown === true) {
      throw new PlatformAppError(dnsCheckCooldownMessage(remaining), 429);
    }
    return { verified: false, resolved: [] };
  }

  let ipv6 = row.ipv6;
  if (!ipv6 && row.provider_instance_id) {
    const linodeId = Number(row.provider_instance_id);
    if (Number.isInteger(linodeId) && linodeId > 0) {
      const { refreshPlatformServerIpv6FromLinode } = await import('./platformIpv6Service.js');
      ipv6 = await refreshPlatformServerIpv6FromLinode({ serverId: row.server_id, linodeId }).catch(() => null);
    }
  }
  const check = await hostnamePointsAtServer(row.hostname, row.ipv4, row.rdns_hostname, ipv6);
  if (!check.ok) {
    const failed = (await query(
      `UPDATE platform_app_domains
       SET dns_status = 'error', ssl_status = 'pending',
           dns_check_count = dns_check_count + 1, dns_last_checked_at = now()
       WHERE id = $1
       RETURNING dns_check_count`,
      [row.id],
    )).rows[0];
    const count = Number(failed?.dns_check_count || 0);
    if (count >= DNS_CHECK_MAX_FAILURES) {
      await removeCustomDomainRow({
        id: row.id,
        hostname: row.hostname,
        appId: row.app_id,
        serverId: row.server_id,
        organizationId: row.organization_id,
        userId: row.created_by,
        auto: true,
      });
      throw new PlatformAppError(
        'We could not verify this domain after 10 checks, so it was removed. Fix DNS and add it again.',
      );
    }
    const expected = [row.ipv4, ipv6].filter(Boolean).join(' or ') || 'this server';
    throw new PlatformAppError(
      `Hostname does not resolve to this server (${expected}). Resolved: ${check.resolved.join(', ') || 'none'}`,
    );
  }
  await query(
    `UPDATE platform_app_domains
     SET dns_status = 'verified', ssl_status = 'pending', dns_last_checked_at = now()
     WHERE id = $1`,
    [row.id],
  );
  await syncAppDomains(row.app_id, row.server_id);
  await enqueueDomainTlsChecks(row.app_id);
  return { verified: true, resolved: check.resolved };
}

export async function verifyCustomDomain(domainId: string, organizationId: string) {
  const row = (await query(
    `SELECT d.*, s.ipv4::text AS ipv4, s.ipv6::text AS ipv6, s.rdns_hostname, s.id AS server_id,
            s.provider_instance_id, a.id AS app_id, a.organization_id, a.created_by
     FROM platform_app_domains d
     JOIN platform_apps a ON a.id = d.app_id
     JOIN platform_servers s ON s.id = a.server_id
     WHERE d.id = $1 AND a.organization_id = $2`,
    [domainId, organizationId],
  )).rows[0];
  if (!row) throw new PlatformAppError('Domain not found', 404);
  if (row.kind !== 'custom') throw new PlatformAppError('Platform hostnames cannot be re-verified this way');
  return verifyDomainRow(row, { enforceCooldown: true });
}

/**
 * Background DNS sweep: re-verify custom domains that are still pending or
 * errored, at most once per 5 minutes, and drop the row after 10 failures.
 * Success follows the exact manual path (agent domain sync + TLS checks).
 */
export async function runPlatformDomainVerifySweep(): Promise<{ checked: number; verified: number }> {
  const candidates = await query(
    `SELECT d.id, a.organization_id, a.created_by
     FROM platform_app_domains d
     JOIN platform_apps a ON a.id = d.app_id
     JOIN platform_servers s ON s.id = a.server_id
     WHERE d.kind = 'custom'
       AND d.dns_status IN ('pending', 'error')
       AND d.dns_check_count < $1
       AND (d.dns_last_checked_at IS NULL OR d.dns_last_checked_at <= now() - interval '5 minutes')
     ORDER BY d.created_at ASC
     LIMIT 25`,
    [DNS_CHECK_MAX_FAILURES],
  );
  let verified = 0;
  for (const candidate of candidates.rows) {
    try {
      const row = (await query(
        `SELECT d.*, s.ipv4::text AS ipv4, s.ipv6::text AS ipv6, s.rdns_hostname, s.id AS server_id,
                s.provider_instance_id, a.id AS app_id, a.organization_id, a.created_by
         FROM platform_app_domains d
         JOIN platform_apps a ON a.id = d.app_id
         JOIN platform_servers s ON s.id = a.server_id
         WHERE d.id = $1`,
        [String(candidate.id)],
      )).rows[0];
      if (!row) continue;
      const result = await verifyDomainRow(row, { enforceCooldown: false });
      if (result.verified) {
        verified++;
        await logActivity({
          userId: candidate.created_by || '00000000-0000-0000-0000-000000000000',
          organizationId: candidate.organization_id,
          eventType: 'platform.domain.verified',
          entityType: 'platform_app_domain',
          entityId: String(candidate.id),
          message: `Custom domain ${row.hostname} verified (DNS check)`,
          status: 'success',
          metadata: { appId: row.app_id, auto: true },
        }).catch(() => undefined);
      }
    } catch {
      // Still pointed elsewhere (or auto-removed after 10 misses).
    }
  }
  return { checked: candidates.rows.length, verified };
}

export async function setPrimaryDomain(domainId: string, organizationId: string) {
  const row = (await query(
    `SELECT d.*, a.organization_id, s.id AS server_id
     FROM platform_app_domains d
     JOIN platform_apps a ON a.id = d.app_id
     JOIN platform_servers s ON s.id = a.server_id
     WHERE d.id = $1 AND a.organization_id = $2`,
    [domainId, organizationId],
  )).rows[0];
  if (!row) throw new PlatformAppError('Domain not found', 404);
  if (row.kind === 'custom' && row.dns_status !== 'verified') {
    throw new PlatformAppError('Verify DNS before making a custom domain primary');
  }
  await transaction(async (client) => {
    await client.query(`UPDATE platform_app_domains SET is_primary = false WHERE app_id = $1`, [row.app_id]);
    await client.query(`UPDATE platform_app_domains SET is_primary = true WHERE id = $1`, [domainId]);
  });
  // Primary-first ordering reaches Caddy/derived env via hostnames.json —
  // without this sync the change only applied on the next deploy.
  await syncAppDomains(row.app_id, row.server_id);
}

export async function deleteCustomDomain(domainId: string, organizationId: string) {
  const row = (await query(
    `SELECT d.*, s.id AS server_id
     FROM platform_app_domains d
     JOIN platform_apps a ON a.id = d.app_id
     JOIN platform_servers s ON s.id = a.server_id
     WHERE d.id = $1 AND a.organization_id = $2`,
    [domainId, organizationId],
  )).rows[0];
  if (!row) throw new PlatformAppError('Domain not found', 404);
  if (row.kind === 'platform') throw new PlatformAppError('Platform hostname cannot be removed');
  await query(`DELETE FROM platform_app_domains WHERE id = $1`, [domainId]);
  await syncAppDomains(row.app_id, row.server_id);
}

/**
 * Basic auth + www<->apex redirect for one domain. The raw password is
 * hashed here and never persisted; passing an empty string clears basic auth.
 */
export async function setDomainOptions(opts: {
  domainId: string;
  organizationId: string;
  userId: string;
  basicAuthUser?: string | null;
  basicAuthPassword?: string;
  wwwRedirect?: boolean;
}) {
  const row = (await query(
    `SELECT d.*, a.id AS app_id, s.id AS server_id
     FROM platform_app_domains d
     JOIN platform_apps a ON a.id = d.app_id
     JOIN platform_servers s ON s.id = a.server_id
     WHERE d.id = $1 AND a.organization_id = $2`,
    [opts.domainId, opts.organizationId],
  )).rows[0];
  if (!row) throw new PlatformAppError('Domain not found', 404);

  const sets: string[] = [];
  const vals: unknown[] = [];
  let nextBasicAuthUser: string | null | undefined = opts.basicAuthUser;
  if (opts.basicAuthUser !== undefined) {
    if (opts.basicAuthUser !== null && typeof opts.basicAuthUser !== 'string') {
      throw new PlatformAppError('Basic auth username must be a string');
    }
    const trimmed = typeof opts.basicAuthUser === 'string' ? opts.basicAuthUser.trim() : '';
    nextBasicAuthUser = trimmed || null;
    if (nextBasicAuthUser && !isSafeCaddyBasicAuthUser(nextBasicAuthUser)) {
      throw new PlatformAppError(
        'Basic auth username may only contain letters, numbers, and . _ @ + -',
      );
    }
    vals.push(nextBasicAuthUser);
    sets.push(`basic_auth_user = $${vals.length}`);
  }
  if (opts.basicAuthPassword) {
    const hash = await bcrypt.hash(opts.basicAuthPassword, 10);
    vals.push(hash);
    sets.push(`basic_auth_hash = $${vals.length}`);
  } else if (nextBasicAuthUser === null || nextBasicAuthUser === '') {
    sets.push(`basic_auth_hash = NULL`);
  }
  if (opts.wwwRedirect !== undefined) {
    vals.push(opts.wwwRedirect);
    sets.push(`www_redirect = $${vals.length}`);
  }
  if (!sets.length) throw new PlatformAppError('No fields to update');
  vals.push(opts.domainId);
  await query(
    `UPDATE platform_app_domains SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length}`,
    vals,
  );

  await syncAppDomains(row.app_id, row.server_id);
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.domain.options_changed',
    entityType: 'platform_app_domain',
    entityId: opts.domainId,
    message: `Domain options updated for ${row.hostname}`,
    status: 'info',
  });
}

/**
 * Strips app-row secrets before a response: the encrypted env blob and the
 * deploy-webhook token hash (the hash is write-only from the API's perspective;
 * the dedicated deploy-webhook endpoints are the only place it is consulted).
 */
export function omitEnvEnc<T extends Record<string, unknown>>(
  row: T,
): Omit<T, 'env_enc' | 'deploy_webhook_token_hash'> {
  const { env_enc: _ignored, deploy_webhook_token_hash: _ignoredHash, ...rest } = row;
  return rest;
}

export async function getOrgApp(appId: string, organizationId: string) {
  const result = await query(
    `SELECT a.*, s.deploy_type, s.rdns_hostname, s.ipv4::text AS ipv4, s.label AS server_label
     FROM platform_apps a
     JOIN platform_servers s ON s.id = a.server_id
     WHERE a.id = $1 AND a.organization_id = $2`,
    [appId, organizationId],
  );
  if (!result.rows.length) throw new PlatformAppError('App not found', 404);
  return result.rows[0];
}

/**
 * Read-path loader for viewer endpoints — admin cross-org counterpart of
 * getOrgApp. See getServerForViewer; mutations must keep using getOrgApp.
 */
export async function getAppForViewer(
  appId: string,
  user: { role?: string | null; organizationId?: string | null },
) {
  if (user?.role === 'admin') {
    const result = await query(
      `SELECT a.*, s.deploy_type, s.rdns_hostname, s.ipv4::text AS ipv4, s.label AS server_label
       FROM platform_apps a
       JOIN platform_servers s ON s.id = a.server_id
       WHERE a.id = $1`,
      [appId],
    );
    if (!result.rows.length) throw new PlatformAppError('App not found', 404);
    return result.rows[0];
  }
  return getOrgApp(appId, String(user?.organizationId ?? ''));
}

export async function getAppEnv(appId: string, organizationId: string) {
  return getAppEnvForViewer(appId, { role: 'user', organizationId });
}

export async function getAppEnvForViewer(
  appId: string,
  user: { role?: string | null; organizationId?: string | null },
) {
  const app = await getAppForViewer(appId, user);
  const env = decryptEnvMap(app.env_enc);
  delete env.__registry_user;
  delete env.__registry_password;
  return env;
}

export async function patchAppEnv(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  env: Record<string, string>;
  redeploy?: boolean;
}) {
  const app = await getOrgApp(opts.appId, opts.organizationId);
  const current = decryptEnvMap(app.env_enc);
  const next = { ...current };
  for (const [key, value] of Object.entries(opts.env || {})) {
    if (!key || key.startsWith('__')) continue;
    if (value === '') {
      delete next[key];
    } else {
      next[key] = value;
    }
  }
  await query(
    `UPDATE platform_apps SET env_enc = $2::jsonb, updated_at = now() WHERE id = $1`,
    [opts.appId, JSON.stringify(encryptEnvMap(next))],
  );
  if (opts.redeploy) {
    return enqueueDeploy({
      appId: opts.appId,
      organizationId: opts.organizationId,
      userId: opts.userId,
      source: 'manual',
    });
  }
  return null;
}

export async function startPlatformApp(appId: string, organizationId: string) {
  const app = await getOrgApp(appId, organizationId);
  await enqueuePlatformJob({ serverId: app.server_id, appId: app.id, action: 'app.start', payload: { appId: app.id } });
  await query(`UPDATE platform_apps SET status = 'pending', updated_at = now() WHERE id = $1 AND status = 'stopped'`, [app.id]);
}

export async function deletePlatformApp(appId: string, organizationId: string, userId: string) {
  const app = await getOrgApp(appId, organizationId);
  await enqueuePlatformJob({ serverId: app.server_id, appId: app.id, action: 'app.delete', payload: { appId: app.id } });
  await transaction(async (client) => {
    await client.query(`UPDATE platform_apps SET status = 'deleted', updated_at = now() WHERE id = $1`, [app.id]);
    await client.query(`DELETE FROM platform_app_domains WHERE app_id = $1`, [app.id]);
  });
  await logActivity({
    userId,
    organizationId,
    eventType: 'platform.app.deleted',
    entityType: 'platform_app',
    entityId: app.id,
    message: `Deleted app ${app.name}`,
    status: 'info',
  });
}

/**
 * Per-field range validation for a 5-field cron expression (minute hour dom
 * month dow). The prior shape-only regex accepted out-of-range or malformed
 * values that pass the character-class check but are invalid cron syntax —
 * those reach the agent's /etc/cron.d writer verbatim and can corrupt the
 * whole cron file. Each field may be a wildcard, a stepped wildcard, a plain
 * number, a range, a stepped range, or a comma-separated list of those.
 */
const CRON_FIELD_RANGES: Array<[number, number]> = [
  [0, 59], // minute
  [0, 23], // hour
  [1, 31], // day of month
  [1, 12], // month
  [0, 7], // day of week (0 and 7 both = Sunday)
];
const CRON_FIELD_PART_RE = /^(\*|\d+-\d+|\d+)(\/\d+)?$/;

function isValidCronField(field: string, min: number, max: number): boolean {
  if (!field) return false;
  return field.split(',').every((part) => {
    const match = CRON_FIELD_PART_RE.exec(part);
    if (!match) return false;
    const [, base, stepSuffix] = match;
    if (stepSuffix !== undefined) {
      const step = Number(stepSuffix.slice(1));
      if (!Number.isInteger(step) || step <= 0) return false;
    }
    if (base === '*') return true;
    if (base.includes('-')) {
      const [startStr, endStr] = base.split('-');
      const start = Number(startStr);
      const end = Number(endStr);
      return (
        Number.isInteger(start) && Number.isInteger(end) &&
        start >= min && start <= max && end >= min && end <= max && start <= end
      );
    }
    const value = Number(base);
    return Number.isInteger(value) && value >= min && value <= max;
  });
}

export function isValidCronSchedule(schedule: string): boolean {
  const fields = schedule.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  return fields.every((field, i) => isValidCronField(field, CRON_FIELD_RANGES[i][0], CRON_FIELD_RANGES[i][1]));
}

async function syncCronsToAgent(appId: string, organizationId: string) {
  const app = await getOrgApp(appId, organizationId);
  const rows = (await query(
    `SELECT id, schedule, command, service, enabled FROM platform_app_crons WHERE app_id = $1 ORDER BY created_at ASC`,
    [appId],
  )).rows;
  await enqueuePlatformJob({
    serverId: app.server_id,
    appId,
    action: 'app.cron.sync',
    payload: { appId, webService: app.web_service || undefined, crons: rows },
  });
}

export async function listCrons(appId: string, organizationId: string) {
  await getOrgApp(appId, organizationId);
  const result = await query(
    `SELECT * FROM platform_app_crons WHERE app_id = $1 ORDER BY created_at ASC`,
    [appId],
  );
  return result.rows;
}

export async function createCron(opts: {
  appId: string;
  organizationId: string;
  userId: string;
  label: string;
  schedule: string;
  command: string;
  service?: string;
}) {
  await getOrgApp(opts.appId, opts.organizationId);
  const schedule = String(opts.schedule || '').trim();
  if (!isValidCronSchedule(schedule)) {
    throw new PlatformAppError('schedule must be a valid 5-field cron expression, e.g. "*/15 * * * *"');
  }
  if (!opts.command?.trim()) throw new PlatformAppError('command is required');
  const inserted = await query(
    `INSERT INTO platform_app_crons (app_id, organization_id, label, schedule, command, service, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING *`,
    [opts.appId, opts.organizationId, opts.label || 'Scheduled task', schedule, opts.command.trim(), opts.service || null, opts.userId],
  );
  await syncCronsToAgent(opts.appId, opts.organizationId);
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.app.cron_created',
    entityType: 'platform_app',
    entityId: opts.appId,
    message: `Scheduled task "${inserted.rows[0].label}" added`,
    status: 'info',
  });
  return inserted.rows[0];
}

export async function updateCron(opts: {
  cronId: string;
  appId: string;
  organizationId: string;
  userId: string;
  patch: { label?: string; schedule?: string; command?: string; service?: string | null; enabled?: boolean };
}) {
  await getOrgApp(opts.appId, opts.organizationId);
  if (opts.patch.schedule !== undefined && !isValidCronSchedule(opts.patch.schedule.trim())) {
    throw new PlatformAppError('schedule must be a valid 5-field cron expression, e.g. "*/15 * * * *"');
  }
  const allowed = ['label', 'schedule', 'command', 'service', 'enabled'] as const;
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const key of allowed) {
    if (opts.patch[key] === undefined) continue;
    vals.push(opts.patch[key]);
    sets.push(`${key} = $${vals.length}`);
  }
  if (!sets.length) throw new PlatformAppError('No fields to update');
  vals.push(opts.cronId, opts.appId, opts.organizationId);
  const result = await query(
    `UPDATE platform_app_crons SET ${sets.join(', ')}, updated_at = now()
     WHERE id = $${vals.length - 2} AND app_id = $${vals.length - 1} AND organization_id = $${vals.length}
     RETURNING *`,
    vals,
  );
  if (!result.rows.length) throw new PlatformAppError('Scheduled task not found', 404);
  await syncCronsToAgent(opts.appId, opts.organizationId);
  return result.rows[0];
}

export async function deleteCron(opts: { cronId: string; appId: string; organizationId: string; userId: string }) {
  await getOrgApp(opts.appId, opts.organizationId);
  const result = await query(
    `DELETE FROM platform_app_crons WHERE id = $1 AND app_id = $2 AND organization_id = $3 RETURNING id`,
    [opts.cronId, opts.appId, opts.organizationId],
  );
  if (!result.rows.length) throw new PlatformAppError('Scheduled task not found', 404);
  await syncCronsToAgent(opts.appId, opts.organizationId);
  await logActivity({
    userId: opts.userId,
    organizationId: opts.organizationId,
    eventType: 'platform.app.cron_deleted',
    entityType: 'platform_app',
    entityId: opts.appId,
    message: 'Scheduled task removed',
    status: 'info',
  });
}

export { decryptSecret };
