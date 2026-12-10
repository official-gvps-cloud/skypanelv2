import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { query, transaction } from '../lib/database.js';
import { encryptSecret, decryptSecret } from '../lib/crypto.js';
import { generateOpaqueToken, hashPlatformToken } from '../lib/platformTokens.js';
import { getPlatformSetting, setPlatformSetting } from './platformSettingsService.js';
import { logActivity } from './activityLogger.js';

const GH_API = 'https://api.github.com';
const GITHUB_APP_SETTING_KEY = 'github_app';
const GITHUB_APP_CACHE_TTL_MS = 30_000;
const GITHUB_APP_ID_RE = /^\d+$/;
const GITHUB_APP_SLUG_RE = /^[A-Za-z0-9-]+$/;
const GITHUB_PEM_RE = /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+-----END (?:RSA )?PRIVATE KEY-----/;

export type GithubAppSource = 'database' | 'environment' | 'none';

export interface GithubAppResolved {
  appId: string | null;
  slug: string | null;
  privateKey: string | null;
  webhookSecret: string | null;
}

export interface GithubAppInfo {
  appId: string | null;
  slug: string | null;
  privateKeySet: boolean;
  webhookSecretSet: boolean;
  source: GithubAppSource;
}

interface GithubAppSetting {
  appId?: string;
  slug?: string;
  privateKeyEncrypted?: string;
  webhookSecretEncrypted?: string;
  updatedAt?: string;
}

let cachedGithubApp: { value: GithubAppResolved; expiresAt: number } | null = null;

export function invalidateGithubAppCache() {
  cachedGithubApp = null;
}

function envGithubApp(): GithubAppResolved {
  return {
    appId: config.GITHUB_APP_ID || null,
    slug: config.GITHUB_APP_SLUG || null,
    privateKey: config.GITHUB_APP_PRIVATE_KEY || null,
    webhookSecret: config.GITHUB_APP_WEBHOOK_SECRET || null,
  };
}

function decryptSetting(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    return decryptSecret(value, 'provider');
  } catch (err) {
    console.error('[GitHub App] Failed to decrypt stored credential, falling back to env:', err);
    return null;
  }
}

function settingHasDbValues(setting: Record<string, unknown> | null): boolean {
  if (!setting) return false;
  const appId = typeof setting.appId === 'string' && setting.appId.trim();
  const slug = typeof setting.slug === 'string' && setting.slug.trim();
  const key = typeof setting.privateKeyEncrypted === 'string' && setting.privateKeyEncrypted.trim();
  const secret = typeof setting.webhookSecretEncrypted === 'string' && setting.webhookSecretEncrypted.trim();
  return Boolean(appId || slug || key || secret);
}

export async function resolveGithubApp(): Promise<GithubAppResolved> {
  if (cachedGithubApp && cachedGithubApp.expiresAt > Date.now()) {
    return cachedGithubApp.value;
  }
  const env = envGithubApp();
  const setting = await getPlatformSetting(GITHUB_APP_SETTING_KEY);
  const dbAppId = typeof setting?.appId === 'string' ? setting.appId.trim() : '';
  const dbSlug = typeof setting?.slug === 'string' ? setting.slug.trim() : '';
  const value: GithubAppResolved = {
    appId: dbAppId || env.appId,
    slug: dbSlug || env.slug,
    privateKey: decryptSetting(setting?.privateKeyEncrypted) || env.privateKey,
    webhookSecret: decryptSetting(setting?.webhookSecretEncrypted) || env.webhookSecret,
  };
  cachedGithubApp = { value, expiresAt: Date.now() + GITHUB_APP_CACHE_TTL_MS };
  return value;
}

export async function githubAppConfigured(): Promise<boolean> {
  const app = await resolveGithubApp();
  return Boolean(app.appId && app.privateKey && app.webhookSecret && app.slug);
}

export async function githubAppStatus() {
  const app = await resolveGithubApp();
  return {
    configured: Boolean(app.appId && app.privateKey && app.webhookSecret && app.slug),
    slug: app.slug,
    appIdSet: Boolean(app.appId),
    privateKeySet: Boolean(app.privateKey),
    webhookSecretSet: Boolean(app.webhookSecret),
  };
}

export async function getGithubAppInfo(): Promise<GithubAppInfo> {
  const setting = await getPlatformSetting(GITHUB_APP_SETTING_KEY);
  const app = await resolveGithubApp();
  let source: GithubAppSource = 'none';
  if (settingHasDbValues(setting)) source = 'database';
  else if (app.appId || app.slug || app.privateKey || app.webhookSecret) source = 'environment';
  return {
    appId: app.appId,
    slug: app.slug,
    privateKeySet: Boolean(app.privateKey),
    webhookSecretSet: Boolean(app.webhookSecret),
    source,
  };
}

export function assertGithubAppId(appId: string) {
  if (!GITHUB_APP_ID_RE.test(appId)) {
    throw new Error('GitHub App ID must be digits only');
  }
}

export function assertGithubAppSlug(slug: string) {
  if (!GITHUB_APP_SLUG_RE.test(slug)) {
    throw new Error('GitHub App slug may only contain letters, numbers, and hyphens');
  }
}

export function assertGithubPrivateKeyPem(pem: string) {
  if (!GITHUB_PEM_RE.test(pem)) {
    throw new Error('Private key must be a PEM (BEGIN/END PRIVATE KEY or RSA PRIVATE KEY)');
  }
}

export async function setGithubAppCredentials(
  input: { appId?: string; slug?: string; privateKey?: string; webhookSecret?: string },
  actorUserId: string,
): Promise<GithubAppInfo> {
  const existing = (await getPlatformSetting(GITHUB_APP_SETTING_KEY)) || {};
  const next: GithubAppSetting = { ...existing };
  let appIdChanged = false;
  let slugChanged = false;
  let privateKeyChanged = false;
  let webhookSecretChanged = false;

  if (typeof input.appId === 'string') {
    const appId = input.appId.trim();
    if (appId) {
      assertGithubAppId(appId);
      next.appId = appId;
      appIdChanged = true;
    }
  }
  if (typeof input.slug === 'string') {
    const slug = input.slug.trim();
    if (slug) {
      assertGithubAppSlug(slug);
      next.slug = slug;
      slugChanged = true;
    }
  }
  if (typeof input.privateKey === 'string' && input.privateKey.trim()) {
    const pem = input.privateKey.replace(/\\n/g, '\n').trim();
    assertGithubPrivateKeyPem(pem);
    next.privateKeyEncrypted = encryptSecret(pem, 'provider');
    privateKeyChanged = true;
  }
  if (typeof input.webhookSecret === 'string' && input.webhookSecret.trim()) {
    next.webhookSecretEncrypted = encryptSecret(input.webhookSecret.trim(), 'provider');
    webhookSecretChanged = true;
  }
  if (!appIdChanged && !slugChanged && !privateKeyChanged && !webhookSecretChanged) {
    throw new Error('Provide appId, slug, privateKey, and/or webhookSecret');
  }

  next.updatedAt = new Date().toISOString();
  await setPlatformSetting(GITHUB_APP_SETTING_KEY, next as Record<string, unknown>);
  invalidateGithubAppCache();

  await logActivity({
    userId: actorUserId,
    eventType: 'platform.github.credentials_updated',
    entityType: 'platform_integration',
    entityId: 'github_app',
    message: 'Updated GitHub App credentials',
    status: 'success',
    metadata: { appIdChanged, slugChanged, privateKeyChanged, webhookSecretChanged },
  });

  return getGithubAppInfo();
}

const INSTALL_STATE_TTL_MS = 30 * 60 * 1000;
const PENDING_INSTALL_TTL_SQL = `interval '1 hour'`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class GithubInstallStateError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = 'GithubInstallStateError';
    this.statusCode = statusCode;
  }
}

function signInstallStatePayload(payload: string): string {
  return crypto.createHmac('sha256', config.JWT_SECRET).update(payload).digest('hex');
}

export function buildGithubInstallState(input: {
  nonce: string;
  organizationId: string;
  expiresAtMs: number;
}): string {
  const payload = `${input.nonce}.${input.organizationId}.${input.expiresAtMs}`;
  return `${payload}.${signInstallStatePayload(payload)}`;
}

export function verifyGithubInstallState(
  state: string,
  expectedOrganizationId: string,
): { nonce: string; organizationId: string } | null {
  const raw = String(state || '');
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  const [nonce, organizationId, expRaw, signature] = parts;
  if (!nonce || !organizationId || !expRaw || !signature) return null;
  if (!UUID_RE.test(organizationId)) return null;
  if (organizationId !== expectedOrganizationId) return null;
  const expiresAtMs = Number(expRaw);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs < Date.now()) return null;
  const payload = `${nonce}.${organizationId}.${expRaw}`;
  const expected = signInstallStatePayload(payload);
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return { nonce, organizationId };
}

export async function createGithubInstallIntent(input: {
  organizationId: string;
  userId: string;
  returnTo?: string | null;
}): Promise<string> {
  const nonce = generateOpaqueToken(32);
  const expiresAtMs = Date.now() + INSTALL_STATE_TTL_MS;
  const returnTo = safeAppServerReturnTo(input.returnTo);
  await query(
    `UPDATE platform_github_install_intents
     SET used_at = now()
     WHERE organization_id = $1 AND used_at IS NULL`,
    [input.organizationId],
  );
  await query(
    `INSERT INTO platform_github_install_intents (
       organization_id, user_id, nonce_hash, return_to, expires_at
     ) VALUES ($1, $2, $3, $4, to_timestamp($5 / 1000.0))`,
    [input.organizationId, input.userId, hashPlatformToken(nonce), returnTo, expiresAtMs],
  );
  return buildGithubInstallState({ nonce, organizationId: input.organizationId, expiresAtMs });
}

export async function consumeGithubInstallIntent(
  state: string,
  organizationId: string,
): Promise<{ returnTo: string | null }> {
  const verified = verifyGithubInstallState(state, organizationId);
  if (!verified) {
    throw new GithubInstallStateError('GitHub install state is invalid or expired');
  }
  const consumed = await query(
    `UPDATE platform_github_install_intents
     SET used_at = now()
     WHERE nonce_hash = $1
       AND organization_id = $2
       AND used_at IS NULL
       AND expires_at > now()
     RETURNING return_to`,
    [hashPlatformToken(verified.nonce), organizationId],
  );
  if (consumed.rows.length === 0) {
    throw new GithubInstallStateError('GitHub install state was already used or was not started by this organization');
  }
  return { returnTo: safeAppServerReturnTo(consumed.rows[0].return_to) };
}

export async function recordPendingGithubInstallation(installationId: number, accountLogin?: string | null) {
  if (!installationId) return;
  await query(
    `INSERT INTO platform_github_pending_installs (installation_id, account_login)
     VALUES ($1, $2)
     ON CONFLICT (installation_id) DO UPDATE SET
       account_login = COALESCE(EXCLUDED.account_login, platform_github_pending_installs.account_login)
     WHERE platform_github_pending_installs.claimed_organization_id IS NULL`,
    [installationId, accountLogin || null],
  );
}

export async function claimPendingGithubInstallation(
  organizationId: string,
  installationId: number,
): Promise<{ accountLogin: string | null }> {
  const claimed = await query(
    `UPDATE platform_github_pending_installs
     SET claimed_organization_id = $1, claimed_at = now()
     WHERE installation_id = $2
       AND created_at > now() - ${PENDING_INSTALL_TTL_SQL}
       AND (
         claimed_organization_id IS NULL
         OR claimed_organization_id = $1
       )
     RETURNING account_login, claimed_organization_id`,
    [organizationId, installationId],
  );
  if (claimed.rows.length === 0) {
    throw new GithubInstallStateError(
      'GitHub installation is not pending. Finish installing the app from the panel, then return immediately.',
      409,
    );
  }
  return { accountLogin: claimed.rows[0].account_login || null };
}

export async function bindGithubInstallationFromCallback(input: {
  state: string;
  organizationId: string;
  installationId: number;
  attempts?: number;
  delayMs?: number;
}): Promise<{ returnTo: string | null; accountLogin: string | null }> {
  if (!verifyGithubInstallState(input.state, input.organizationId)) {
    throw new GithubInstallStateError('GitHub install state is invalid or expired');
  }
  const attempts = input.attempts ?? 8;
  const delayMs = input.delayMs ?? 250;
  let lastError: GithubInstallStateError | null = null;
  for (let i = 0; i < attempts; i++) {
    try {
      return await transaction(async (client) => {
        const verified = verifyGithubInstallState(input.state, input.organizationId);
        if (!verified) {
          throw new GithubInstallStateError('GitHub install state is invalid or expired');
        }
        const consumed = await client.query(
          `UPDATE platform_github_install_intents
           SET used_at = now()
           WHERE nonce_hash = $1
             AND organization_id = $2
             AND used_at IS NULL
             AND expires_at > now()
           RETURNING return_to`,
          [hashPlatformToken(verified.nonce), input.organizationId],
        );
        if (consumed.rows.length === 0) {
          throw new GithubInstallStateError('GitHub install state was already used or was not started by this organization');
        }
        const claimed = await client.query(
          `UPDATE platform_github_pending_installs
           SET claimed_organization_id = $1, claimed_at = now()
           WHERE installation_id = $2
             AND created_at > now() - ${PENDING_INSTALL_TTL_SQL}
             AND (
               claimed_organization_id IS NULL
               OR claimed_organization_id = $1
             )
           RETURNING account_login`,
          [input.organizationId, input.installationId],
        );
        if (claimed.rows.length === 0) {
          throw new GithubInstallStateError(
            'GitHub installation is not pending. Finish installing the app from the panel, then return immediately.',
            409,
          );
        }
        try {
          await client.query(
            `INSERT INTO platform_github_installations (organization_id, installation_id, account_login)
             VALUES ($1, $2, $3)
             ON CONFLICT (organization_id) DO UPDATE SET
               installation_id = EXCLUDED.installation_id,
               account_login = EXCLUDED.account_login,
               updated_at = now()`,
            [input.organizationId, input.installationId, claimed.rows[0].account_login || null],
          );
        } catch (err) {
          if ((err as { code?: string }).code === '23505') {
            throw new GithubInstallStateError('That GitHub App installation is already connected to another organization', 409);
          }
          throw err;
        }
        return {
          returnTo: safeAppServerReturnTo(consumed.rows[0].return_to),
          accountLogin: claimed.rows[0].account_login || null,
        };
      });
    } catch (err) {
      if (!(err instanceof GithubInstallStateError) || err.statusCode !== 409 || !err.message.includes('not pending')) {
        throw err;
      }
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError || new GithubInstallStateError('GitHub installation is not pending', 409);
}

export function safeAppServerReturnTo(returnTo: string | null | undefined): string | null {
  if (!returnTo) return null;
  // /app-servers stays accepted for return_to values persisted in install
  // intents before the /app-platform rename; they redirect client-side.
  const allowedPrefix = returnTo.startsWith('/app-platform') || returnTo.startsWith('/app-servers');
  if (!allowedPrefix) return null;
  if (returnTo.includes('://') || returnTo.includes('//') || returnTo.includes('\\')) return null;
  return returnTo;
}

async function appJwt(): Promise<string> {
  const app = await resolveGithubApp();
  if (!app.appId || !app.privateKey) {
    throw new Error('GitHub App is not configured');
  }
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign(
    { iat: now - 60, exp: now + 9 * 60, iss: app.appId },
    app.privateKey,
    { algorithm: 'RS256' },
  );
}

export async function verifyGithubWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
): Promise<boolean> {
  const app = await resolveGithubApp();
  const secret = app.webhookSecret;
  if (!secret || !signatureHeader) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function installUrl(state: string): Promise<string> {
  const app = await resolveGithubApp();
  if (!app.slug) throw new Error('GitHub App slug is not set');
  return `https://github.com/apps/${encodeURIComponent(app.slug)}/installations/new?state=${encodeURIComponent(state)}`;
}

export async function mintInstallationToken(organizationId: string): Promise<string> {
  const row = (await query(
    `SELECT installation_id FROM platform_github_installations WHERE organization_id = $1`,
    [organizationId],
  )).rows[0];
  if (!row) throw new Error('GitHub App is not installed for this organization');
  const tokenRes = await fetch(
    `${GH_API}/app/installations/${row.installation_id}/access_tokens`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await appJwt()}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    },
  );
  if (!tokenRes.ok) {
    throw new Error(`GitHub installation token failed: ${tokenRes.status}`);
  }
  const body = await tokenRes.json() as { token?: string };
  if (!body.token) throw new Error('GitHub installation token missing');
  return body.token;
}

export async function saveInstallation(organizationId: string, installationId: number, accountLogin?: string) {
  try {
    await query(
      `INSERT INTO platform_github_installations (organization_id, installation_id, account_login)
       VALUES ($1, $2, $3)
       ON CONFLICT (organization_id) DO UPDATE SET
         installation_id = EXCLUDED.installation_id,
         account_login = EXCLUDED.account_login,
         updated_at = now()`,
      [organizationId, installationId, accountLogin || null],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new GithubInstallStateError('That GitHub App installation is already connected to another organization', 409);
    }
    throw err;
  }
}

export async function listInstallationRepos(organizationId: string) {
  const token = await mintInstallationToken(organizationId);
  const repos: Array<{ full_name: string; default_branch: string; html_url: string; clone_url: string }> = [];
  let page = 1;
  while (page <= 10) {
    const res = await fetch(`${GH_API}/installation/repositories?per_page=100&page=${page}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!res.ok) throw new Error(`GitHub repo list failed: ${res.status}`);
    const body = await res.json() as { repositories?: any[] };
    const batch = body.repositories || [];
    for (const r of batch) {
      repos.push({
        full_name: r.full_name,
        default_branch: r.default_branch,
        html_url: r.html_url,
        clone_url: r.clone_url || `https://github.com/${r.full_name}.git`,
      });
    }
    if (batch.length < 100) break;
    page += 1;
  }
  return repos;
}

export async function fetchInstallationAccount(installationId: number): Promise<string | null> {
  const res = await fetch(`${GH_API}/app/installations/${installationId}`, {
    headers: {
      Authorization: `Bearer ${await appJwt()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) return null;
  const body = await res.json() as { account?: { login?: string } };
  return body.account?.login || null;
}

export async function deleteInstallationForOrg(organizationId: string) {
  await query(`DELETE FROM platform_github_installations WHERE organization_id = $1`, [organizationId]);
}

export async function deleteInstallationByGithubId(installationId: number) {
  await query(`DELETE FROM platform_github_installations WHERE installation_id = $1`, [installationId]);
  await query(`DELETE FROM platform_github_pending_installs WHERE installation_id = $1`, [installationId]);
}

export async function getInstallationForOrg(organizationId: string) {
  const result = await query(
    `SELECT installation_id, account_login FROM platform_github_installations WHERE organization_id = $1`,
    [organizationId],
  );
  return result.rows[0] || null;
}

export async function listRepoBranches(organizationId: string, fullName: string) {
  const repo = String(fullName || '').replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error('Invalid repository name');
  }
  const token = await mintInstallationToken(organizationId);
  const res = await fetch(`${GH_API}/repos/${repo}/branches?per_page=100`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!res.ok) throw new Error(`GitHub branch list failed: ${res.status}`);
  const body = await res.json() as Array<{ name?: string; protected?: boolean }>;
  return (Array.isArray(body) ? body : []).map((b) => ({
    name: String(b.name || ''),
    protected: Boolean(b.protected),
  })).filter((b) => b.name);
}
