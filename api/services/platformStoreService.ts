/**
 * App Platform store: seeds the built-in catalog into `platform_templates`
 * (INSERT-only — the DB is the source of truth after the first seed) and
 * dispatches compose-template installs. Competing host-script panels
 * (EasyPanel / Coolify / Dokploy / CapRover) are retired — see migration 154.
 */
import { query } from '../lib/database.js';
import { generateOpaqueToken } from '../lib/platformTokens.js';
import { inspectComposeTemplate, PlatformComposeError } from '../lib/platformCompose.js';
import {
  applyGeneratedEnvDefaults,
  validateEnvSchema,
  type PlatformEnvGenerator,
} from '../lib/platformEnvSchema.js';
import { PLATFORM_STORE_CATALOG, type PlatformCatalogEntry } from '../lib/platformStoreCatalog.js';
import { PlatformAppError, createPlatformApp, enqueueDeploy, getOrgServer } from './platformAppService.js';

export class PlatformStoreError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function generateSecret(kind: PlatformEnvGenerator): string {
  if (kind === 'password') {
    return `${generateOpaqueToken(9)}Aa1!`;
  }
  if (kind === 'base64') {
    return Buffer.from(generateOpaqueToken(32), 'hex').toString('base64');
  }
  return generateOpaqueToken(32);
}

/**
 * Shared upsert loop over the in-code catalog, keyed on (slug, version).
 * Admin-authored rows (`is_builtin = false`) are never touched.
 * - overwrite=false (seed):  INSERT-only (`ON CONFLICT DO NOTHING`) — fills
 *   missing rows; existing rows (admin-edited or not) are never modified.
 * - overwrite=true (reset):  restores every `is_builtin` row to the file
 *   defaults and makes the catalog's version active — the explicit,
 *   admin-confirmed destructive path.
 */
async function upsertBuiltinCatalog(overwrite: boolean): Promise<{ synced: number; skipped: string[] }> {
  const skipped: string[] = [];
  let synced = 0;

  for (const entry of PLATFORM_STORE_CATALOG as PlatformCatalogEntry[]) {
    try {
      if (entry.installType === 'compose') {
        inspectComposeTemplate({
          composeYaml: entry.composeYaml!,
          webService: entry.webService,
          webPort: entry.webPort,
          extraPorts: entry.extraPorts,
          envSchema: entry.envSchema,
        });
      }
    } catch (err) {
      skipped.push(`${entry.slug}: ${(err as Error).message}`);
      continue;
    }

    const result = await query(
      `INSERT INTO platform_templates (
         slug, version, name, category, icon, description, compose_yaml, env_schema,
         min_ram_mb, ports, featured, is_active, install_type, web_service, web_port,
         extra_ports, icon_url, docs_url, tags, install_script, claims_web_ports, admin_path,
         is_builtin, builtin_version
       )
       VALUES ($1,$2,$3,$4,NULL,$5,$6,$7::jsonb,$8,'[]'::jsonb,$9,true,$10,$11,$12,$13::jsonb,
               NULL,$14,$15::jsonb,$16,$17,$18,true,$2)
       ${overwrite
          ? `ON CONFLICT (slug, version) DO UPDATE SET
               name = EXCLUDED.name,
               category = EXCLUDED.category,
               description = EXCLUDED.description,
               compose_yaml = EXCLUDED.compose_yaml,
               env_schema = EXCLUDED.env_schema,
               min_ram_mb = EXCLUDED.min_ram_mb,
               featured = EXCLUDED.featured,
               is_active = true,
               install_type = EXCLUDED.install_type,
               web_service = EXCLUDED.web_service,
               web_port = EXCLUDED.web_port,
               extra_ports = EXCLUDED.extra_ports,
               docs_url = EXCLUDED.docs_url,
               tags = EXCLUDED.tags,
               install_script = EXCLUDED.install_script,
               claims_web_ports = EXCLUDED.claims_web_ports,
               admin_path = EXCLUDED.admin_path,
               is_builtin = true,
               builtin_version = EXCLUDED.builtin_version,
               updated_at = now()
             WHERE platform_templates.is_builtin = true`
          : `ON CONFLICT (slug, version) DO NOTHING`}`,
      [
        entry.slug,
        entry.version,
        entry.name,
        entry.category,
        entry.description,
        entry.composeYaml ?? null,
        JSON.stringify(entry.envSchema ?? []),
        entry.minRamMb,
        Boolean(entry.featured),
        entry.installType,
        entry.webService ?? null,
        entry.webPort ?? null,
        JSON.stringify(entry.extraPorts ?? []),
        entry.docsUrl ?? null,
        JSON.stringify(entry.tags ?? []),
        null,
        false,
        null,
      ],
    );
    // Version-supersede: archive other versions of the same slug only when
    // this pass actually wrote the catalog-version row (pg rowCount is 1 on
    // insert, 0 on conflict-skip), or always on reset. Prevents re-archiving
    // an older version an admin deliberately restored.
    if (overwrite || Number(result.rowCount ?? 0) === 1) {
      await query(
        `UPDATE platform_templates
         SET is_active = false, updated_at = now()
         WHERE is_builtin = true AND slug = $1 AND version <> $2 AND is_active = true`,
        [entry.slug, entry.version],
      );
    }
    synced += 1;
  }

  return { synced, skipped };
}

/** Insert-only seeding — safe on every boot, never overwrites admin edits. */
export async function seedBuiltinTemplates(): Promise<{ synced: number; skipped: string[] }> {
  return upsertBuiltinCatalog(false);
}

/** Destructive: restore all built-in rows to the in-code file defaults. */
export async function resetBuiltinTemplates(): Promise<{ synced: number; skipped: string[] }> {
  return upsertBuiltinCatalog(true);
}

export async function listStoreTemplates() {
  const sql = `SELECT id, slug, version, name, category, icon, icon_url, description, env_schema,
            min_ram_mb, ports, featured, install_type, web_service, web_port, extra_ports, docs_url,
            tags, claims_web_ports, admin_path, is_builtin
     FROM platform_templates
     WHERE is_active = true AND install_type = 'compose'
     ORDER BY featured DESC, category ASC, name ASC`;
  let result = await query(sql);
  if (result.rows.length === 0) {
    await seedBuiltinTemplates();
    result = await query(sql);
  }
  return result.rows;
}

async function loadTemplate(templateId: string) {
  const tmpl = (await query(
    `SELECT * FROM platform_templates WHERE id = $1 AND is_active = true AND install_type = 'compose'`,
    [templateId],
  )).rows[0];
  if (!tmpl) throw new PlatformStoreError('Template not found', 404);
  return tmpl;
}

/** Compose install: creates a `platform_apps` row and enqueues app.deploy. */
export async function installComposeTemplate(opts: {
  organizationId: string;
  userId: string;
  serverId: string;
  templateId: string;
  name: string;
  slug: string;
  env: Record<string, string>;
}) {
  const tmpl = await loadTemplate(opts.templateId);
  if (tmpl.install_type !== 'compose') {
    throw new PlatformStoreError('This is a server stack, not an installable app');
  }
  const server = await getOrgServer(opts.serverId, opts.organizationId);
  if (server.stack_slug) {
    throw new PlatformStoreError(
      `This server is managed by ${server.stack_slug} — compose apps cannot be installed alongside it`,
      409,
    );
  }
  if (server.deploy_type !== 'docker') {
    throw new PlatformStoreError('Templates can only be installed on Docker servers');
  }
  if (Number(tmpl.min_ram_mb) > 0) {
    const plan = server.plan_id
      ? (await query(`SELECT min_ram_mb FROM platform_plans WHERE id = $1`, [server.plan_id])).rows[0]
      : null;
    if (plan && Number(tmpl.min_ram_mb) > Number(plan.min_ram_mb)) {
      throw new PlatformStoreError('This template needs more RAM than the server plan provides');
    }
  }

  try {
    validateEnvSchema(tmpl.env_schema, opts.env);
  } catch (err) {
    throw new PlatformStoreError((err as Error).message);
  }
  const env = applyGeneratedEnvDefaults(tmpl.env_schema, opts.env, generateSecret);
  if (tmpl.slug === 'n8n' && !String(env.N8N_OWNER_EMAIL || '').trim()) {
    const user = (await query(`SELECT email FROM users WHERE id = $1`, [opts.userId])).rows[0];
    if (user?.email) env.N8N_OWNER_EMAIL = String(user.email);
  }

  let app;
  try {
    app = await createPlatformApp({
      organizationId: opts.organizationId,
      userId: opts.userId,
      serverId: opts.serverId,
      kind: 'template',
      name: opts.name,
      slug: opts.slug,
      templateId: tmpl.id,
      env,
    });
  } catch (err) {
    if (err instanceof PlatformAppError) throw new PlatformStoreError(err.message, err.statusCode);
    throw err;
  }
  if (tmpl.web_service || (Array.isArray(tmpl.extra_ports) && tmpl.extra_ports.length)) {
    await query(
      `UPDATE platform_apps SET web_service = $2, web_port = $3, extra_ports = $4::jsonb WHERE id = $1`,
      [
        app.id,
        tmpl.web_service,
        tmpl.web_port || null,
        JSON.stringify(tmpl.extra_ports || []),
      ],
    );
  }
  const deployment = await enqueueDeploy({
    appId: app.id,
    organizationId: opts.organizationId,
    userId: opts.userId,
    source: 'template',
  });
  return { app, deployment };
}

export { PlatformComposeError };
