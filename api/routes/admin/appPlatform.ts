import fs from 'fs';
import path from 'path';
import express, { type Request, type Response } from 'express';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import { PlatformToggleService } from '../../services/platformToggle.js';
import {
  getGithubAppInfo,
  githubAppStatus,
  setGithubAppCredentials,
} from '../../services/platformGithubService.js';
import { inspectRdnsBaseDomain } from '../../lib/rdnsHostname.js';
import { sendSafeErrorResponse } from '../../lib/errorHandling.js';
import { upsertAppPlatformStackScript, reinstallAgent } from '../../services/platformProvisionService.js';
import { linodeService } from '../../services/linodeService.js';
import { PlatformBillingService } from '../../services/platformBillingService.js';
import { seedBuiltinTemplates, resetBuiltinTemplates } from '../../services/platformStoreService.js';
import { inspectComposeTemplate, normalizePublishedPorts, PlatformComposeError } from '../../lib/platformCompose.js';
import { cancelQueuedPlatformJobs, enqueuePlatformJob } from '../../services/platformJobs.js';
import { logActivity } from '../../services/activityLogger.js';
import { attachAgentConnected, requirePublicPanelUrl } from '../../lib/platformInstance.js';
import { isAgentConnected } from '../../services/platformAgentBridge.js';
import { PlatformAppError } from '../../services/platformAppService.js';
import { config } from '../../config/index.js';
import {
  PlatformCatalogError,
  resolvePlatformPlanFromVpsPlan,
} from '../../lib/platformCatalog.js';

const router = express.Router();
router.use(authenticateToken, requireAdmin);

router.get('/status', async (_req: Request, res: Response) => {
  try {
    const status = await PlatformToggleService.getStatus();
    res.json({ ...status, github: await githubAppStatus() });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to get App Platform status' });
  }
});

router.patch('/status', async (req: Request, res: Response) => {
  const { enabled } = req.body;
  const userId = (req as any).user?.id;
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'enabled must be a boolean' });
  }
  try {
    if (!enabled) {
      const active = await query(
        `SELECT COUNT(*)::int AS n FROM platform_servers WHERE status NOT IN ('destroyed')`,
      );
      const n = active.rows[0]?.n ?? 0;
      if (n > 0) {
        return res.status(409).json({
          error: `Cannot disable App Platform while ${n} server(s) still exist.`,
          activeCount: n,
        });
      }
    }
    if (enabled) {
      await upsertAppPlatformStackScript();
    }
    await PlatformToggleService.setRuntimeEnabled(enabled, userId);
    const status = await PlatformToggleService.getStatus();
    res.json({ ...status, github: await githubAppStatus() });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update App Platform status' });
  }
});

router.get('/plans', async (_req: Request, res: Response) => {
  try {
    const result = await query(`SELECT * FROM platform_plans ORDER BY display_order ASC, created_at ASC`);
    res.json({ plans: result.rows });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list plans' });
  }
});

router.post('/plans', async (req: Request, res: Response) => {
  try {
    const { name, slug, vps_plan_id, price_monthly, is_active, display_order } = req.body || {};
    if (!name || !slug || !vps_plan_id || price_monthly == null) {
      return res.status(400).json({ error: 'name, slug, vps_plan_id, and price_monthly are required' });
    }
    const catalog = await resolvePlatformPlanFromVpsPlan(String(vps_plan_id), query);
    const result = await query(
      `INSERT INTO platform_plans (name, slug, linode_type, vps_plan_id, specifications, price_monthly, min_ram_mb, is_active, display_order)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)
       RETURNING *`,
      [
        name,
        slug,
        catalog.linode_type,
        catalog.vps_plan_id,
        JSON.stringify(catalog.specifications),
        price_monthly,
        catalog.min_ram_mb,
        is_active !== false,
        display_order || 0,
      ],
    );
    res.status(201).json({ plan: result.rows[0] });
  } catch (error) {
    if (error instanceof PlatformCatalogError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to create plan' });
  }
});

router.patch('/plans/:id', async (req: Request, res: Response) => {
  try {
    const body = { ...(req.body || {}) };
    if (body.vps_plan_id !== undefined || body.linode_type !== undefined) {
      if (!body.vps_plan_id) {
        return res.status(400).json({ error: 'vps_plan_id is required to change the Linode type' });
      }
      const catalog = await resolvePlatformPlanFromVpsPlan(String(body.vps_plan_id), query);
      body.vps_plan_id = catalog.vps_plan_id;
      body.linode_type = catalog.linode_type;
      body.specifications = catalog.specifications;
      body.min_ram_mb = catalog.min_ram_mb;
    }
    const allowed = ['name', 'slug', 'linode_type', 'vps_plan_id', 'specifications', 'price_monthly', 'min_ram_mb', 'is_active', 'display_order'];
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const key of allowed) {
      if (body[key] === undefined) continue;
      vals.push(key === 'specifications' ? JSON.stringify(body[key]) : body[key]);
      sets.push(`${key} = $${vals.length}${key === 'specifications' ? '::jsonb' : ''}`);
    }
    if (!sets.length) return res.status(400).json({ error: 'No fields to update' });
    vals.push(req.params.id);
    const result = await query(
      `UPDATE platform_plans SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length} RETURNING *`,
      vals,
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Plan not found' });
    res.json({ plan: result.rows[0] });
  } catch (error) {
    if (error instanceof PlatformCatalogError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update plan' });
  }
});

router.get('/templates', async (_req: Request, res: Response) => {
  try {
    const result = await query(`SELECT * FROM platform_templates ORDER BY is_builtin DESC, featured DESC, category ASC, name ASC`);
    res.json({ templates: result.rows });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list templates' });
  }
});

router.post('/templates/sync-builtin', async (_req: Request, res: Response) => {
  try {
    // Non-destructive since the DB-authoritative change: seeds missing
    // built-ins only. Use POST /templates/reset-builtin to overwrite.
    const result = await seedBuiltinTemplates();
    res.json(result);
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to sync built-in catalog' });
  }
});

router.post('/templates/reset-builtin', async (req: Request, res: Response) => {
  try {
    const result = await resetBuiltinTemplates();
    const user = (req as any).user;
    try {
      if (user?.id) await logActivity(
        {
          userId: user.id,
          organizationId: user?.organizationId ?? null,
          eventType: 'platform.template.reset_builtin',
          entityType: 'platform_template',
          entityId: null,
          message: `Reset built-in store catalog to file defaults (${result.synced} templates${result.skipped.length ? `, ${result.skipped.length} skipped` : ''})`,
          status: 'warning',
          metadata: { synced: result.synced, skipped: result.skipped },
        },
        req,
      );
    } catch (logErr) {
      console.warn('Failed to log platform.template.reset_builtin activity:', logErr);
    }
    res.json(result);
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to reset built-in catalog' });
  }
});

router.post('/templates', async (req: Request, res: Response) => {
  try {
    const b = req.body || {};
    if (b.install_type === 'host_script') {
      return res.status(400).json({ error: 'Server stack templates are retired — App Platform does not install competing panels' });
    }
    const installType = 'compose';
    if (!b.slug || !b.name) {
      return res.status(400).json({ error: 'slug and name are required' });
    }
    if (!b.compose_yaml) return res.status(400).json({ error: 'compose_yaml is required' });
    try {
      inspectComposeTemplate({
        composeYaml: b.compose_yaml,
        webService: b.web_service,
        webPort: b.web_port,
        extraPorts: b.extra_ports,
        envSchema: b.env_schema,
      });
    } catch (err) {
      if (err instanceof PlatformComposeError) return res.status(400).json({ error: err.message });
      throw err;
    }
    const extraPorts = Array.isArray(b.extra_ports)
      ? normalizePublishedPorts({
        composeYaml: b.compose_yaml || 'services:\n  app:\n    image: nginx\n',
        webService: b.web_service,
        webPort: b.web_port,
        extraPorts: b.extra_ports,
      })
      : [];
    const primary = extraPorts[0];
    const result = await query(
      `INSERT INTO platform_templates (
         slug, version, name, category, icon, description, compose_yaml, env_schema, min_ram_mb, ports,
         featured, is_active, install_type, web_service, web_port, extra_ports, docs_url, tags, install_script,
         claims_web_ports, admin_path, is_builtin
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::jsonb,$11,$12,$13,$14,$15,$16::jsonb,$17,$18::jsonb,$19,$20,$21,false)
       RETURNING *`,
      [
        b.slug,
        b.version || 1,
        b.name,
        b.category || 'Apps',
        b.icon || null,
        b.description || null,
        b.compose_yaml,
        JSON.stringify(b.env_schema || []),
        b.min_ram_mb || 512,
        JSON.stringify(b.ports || extraPorts.map((p) => p.target)),
        Boolean(b.featured),
        b.is_active !== false,
        installType,
        b.web_service || primary?.service || null,
        b.web_port || primary?.target || null,
        JSON.stringify(extraPorts),
        b.docs_url || null,
        JSON.stringify(b.tags || []),
        null,
        Boolean(b.claims_web_ports),
        b.admin_path || null,
      ],
    );
    res.status(201).json({ template: result.rows[0] });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to create template' });
  }
});

router.patch('/templates/:id', async (req: Request, res: Response) => {
  try {
    const existing = (await query(`SELECT * FROM platform_templates WHERE id = $1`, [req.params.id])).rows[0];
    if (!existing) return res.status(404).json({ error: 'Template not found' });
    const body = { ...(req.body || {}) };
    if (existing.install_type === 'host_script' || body.install_type === 'host_script') {
      return res.status(400).json({ error: 'Server stack templates are retired — App Platform does not install competing panels' });
    }
    const composeYaml = body.compose_yaml ?? existing.compose_yaml;
    try {
      inspectComposeTemplate({
        composeYaml,
        webService: body.web_service ?? existing.web_service,
        webPort: body.web_port ?? existing.web_port,
        extraPorts: body.extra_ports ?? existing.extra_ports,
        envSchema: body.env_schema ?? existing.env_schema,
      });
    } catch (err) {
      if (err instanceof PlatformComposeError) return res.status(400).json({ error: err.message });
      throw err;
    }

    const allowed = [
      'slug', 'version', 'name', 'category', 'icon', 'description', 'compose_yaml', 'env_schema',
      'min_ram_mb', 'ports', 'featured', 'is_active', 'install_type', 'web_service', 'web_port',
      'extra_ports', 'docs_url', 'tags', 'install_script', 'claims_web_ports', 'admin_path',
    ];
    const jsonFields = new Set(['env_schema', 'ports', 'tags', 'extra_ports']);
    const sets: string[] = [];
    const vals: unknown[] = [];
    for (const key of allowed) {
      if (body[key] === undefined) continue;
      vals.push(jsonFields.has(key) ? JSON.stringify(body[key]) : body[key]);
      sets.push(`${key} = $${vals.length}${jsonFields.has(key) ? '::jsonb' : ''}`);
    }
    if (!sets.length) return res.status(400).json({ error: 'No fields to update' });
    vals.push(req.params.id);
    const result = await query(
      `UPDATE platform_templates SET ${sets.join(', ')}, updated_at = now() WHERE id = $${vals.length} RETURNING *`,
      vals,
    );
    res.json({ template: result.rows[0] });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update template' });
  }
});

router.post('/templates/:id/clone', async (req: Request, res: Response) => {
  try {
    const source = (await query(`SELECT * FROM platform_templates WHERE id = $1`, [req.params.id])).rows[0];
    if (!source) return res.status(404).json({ error: 'Template not found' });
    if (source.install_type === 'host_script') {
      return res.status(400).json({ error: 'Server stack templates are retired — App Platform does not install competing panels' });
    }
    const nextVersion = (await query(
      `SELECT COALESCE(MAX(version), 0) + 1 AS v FROM platform_templates WHERE slug = $1`,
      [source.slug],
    )).rows[0].v;
    const result = await query(
      `INSERT INTO platform_templates (
         slug, version, name, category, icon, description, compose_yaml, env_schema, min_ram_mb, ports,
         featured, is_active, install_type, web_service, web_port, extra_ports, docs_url, tags, install_script,
         claims_web_ports, admin_path, is_builtin
       )
       SELECT slug, $2, name, category, icon, description, compose_yaml, env_schema, min_ram_mb, ports,
              false, true, install_type, web_service, web_port, extra_ports, docs_url, tags, install_script,
              claims_web_ports, admin_path, false
       FROM platform_templates WHERE id = $1
       RETURNING *`,
      [req.params.id, nextVersion],
    );
    res.status(201).json({ template: result.rows[0] });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to clone template' });
  }
});

router.delete('/templates/:id', async (req: Request, res: Response) => {
  try {
    await query(`UPDATE platform_templates SET is_active = false, updated_at = now() WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to archive template' });
  }
});

router.post('/templates/:id/restore', async (req: Request, res: Response) => {
  try {
    const existing = (await query(`SELECT install_type FROM platform_templates WHERE id = $1`, [req.params.id])).rows[0];
    if (!existing) return res.status(404).json({ error: 'Template not found' });
    if (existing.install_type === 'host_script') {
      return res.status(400).json({ error: 'Server stack templates are retired — App Platform does not install competing panels' });
    }
    const result = await query(
      `UPDATE platform_templates SET is_active = true, updated_at = now() WHERE id = $1 RETURNING id, slug, version, name, is_builtin`,
      [req.params.id],
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Template not found' });
    const row = result.rows[0];
    const user = (req as any).user;
    try {
      if (user?.id) await logActivity(
        {
          userId: user.id,
          organizationId: user?.organizationId ?? null,
          eventType: 'platform.template.restored',
          entityType: 'platform_template',
          entityId: String(row.id),
          message: `Restored store template '${row.name}' (${row.slug} v${row.version})`,
          status: 'success',
          metadata: { templateId: row.id, slug: row.slug, version: row.version },
        },
        req,
      );
    } catch (logErr) {
      console.warn('Failed to log platform.template.restored activity:', logErr);
    }
    res.json({ template: row });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to restore template' });
  }
});

router.delete('/templates/:id/permanent', async (req: Request, res: Response) => {
  try {
    const existing = (await query(
      `SELECT id, slug, version, name, is_builtin FROM platform_templates WHERE id = $1`,
      [req.params.id],
    )).rows[0];
    if (!existing) return res.status(404).json({ error: 'Template not found' });
    await query(`DELETE FROM platform_templates WHERE id = $1`, [req.params.id]);
    const user = (req as any).user;
    try {
      if (user?.id) await logActivity(
        {
          userId: user.id,
          organizationId: user?.organizationId ?? null,
          eventType: 'platform.template.deleted',
          entityType: 'platform_template',
          entityId: String(existing.id),
          message: `Permanently deleted store template '${existing.name}' (${existing.slug} v${existing.version})`,
          status: 'success',
          metadata: {
            templateId: existing.id,
            slug: existing.slug,
            version: existing.version,
            isBuiltin: Boolean(existing.is_builtin),
          },
        },
        req,
      );
    } catch (logErr) {
      console.warn('Failed to log platform.template.deleted activity:', logErr);
    }
    res.json({ ok: true });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to delete template' });
  }
});

router.get('/servers', async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT s.*, o.name AS organization_name, p.name AS plan_name
       FROM platform_servers s
       LEFT JOIN organizations o ON o.id = s.organization_id
       LEFT JOIN platform_plans p ON p.id = s.plan_id
       ORDER BY s.updated_at DESC
       LIMIT 200`,
    );
    res.json({
      servers: result.rows.map((row) => attachAgentConnected(row, isAgentConnected(String(row.id)))),
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list App Platform servers' });
  }
});

router.get('/health', async (_req: Request, res: Response) => {
  try {
    let panelUrlOk = true;
    let panelUrlError: string | null = null;
    try {
      requirePublicPanelUrl(config.CLIENT_URL);
    } catch (err) {
      panelUrlOk = false;
      panelUrlError = (err as Error).message;
    }
    const rdns = await inspectRdnsBaseDomain();
    const stack = await query(`SELECT value, updated_at FROM platform_settings WHERE key = 'app_platform_stackscript_id'`);
    const storedStackId = Number((stack.rows[0]?.value as { id?: number } | undefined)?.id || 0);
    let stackscriptOk = false;
    if (storedStackId > 0) {
      try {
        const live = await linodeService.getStackScript(storedStackId);
        stackscriptOk = Boolean(live);
      } catch {
        stackscriptOk = false;
      }
    }
    const installs = await query(`SELECT COUNT(*)::int AS n FROM platform_github_installations`);
    const byStatus = await query(
      `SELECT status, COUNT(*)::int AS n FROM platform_servers GROUP BY status`,
    );
    const queueDepth = await query(
      `SELECT COUNT(*)::int AS n FROM platform_jobs WHERE status = 'queued'`,
    );
    const staleJobs = await query(
      `SELECT COUNT(*)::int AS n FROM platform_jobs
       WHERE status = 'running' AND acked_at IS NOT NULL AND acked_at < now() - interval '15 minutes'`,
    );
    const agentBundlePath = path.join(process.cwd(), 'agent', 'dist', 'agent.mjs');
    res.json({
      github: await githubAppStatus(),
      stackscript: stack.rows[0] || null,
      stackscriptOk,
      panelUrlOk,
      panelUrlError,
      rdnsOk: Boolean(rdns.domain),
      rdnsBaseDomain: rdns.domain,
      rdnsSource: rdns.source,
      clientUrl: config.CLIENT_URL || null,
      installationCount: installs.rows[0]?.n ?? 0,
      serversByStatus: byStatus.rows,
      queueDepth: queueDepth.rows[0]?.n ?? 0,
      staleJobCount: staleJobs.rows[0]?.n ?? 0,
      agentBundlePresent: fs.existsSync(agentBundlePath),
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load App Platform health' });
  }
});

async function logQueuedJobsCleared(
  req: Request,
  result: { cancelled: number; byAction: Record<string, number> },
  serverId?: string,
) {
  const user = (req as any).user;
  if (!user?.id) return;
  try {
    await logActivity(
      {
        userId: user.id,
        organizationId: user?.organizationId ?? null,
        eventType: 'platform.jobs.cleared',
        entityType: serverId ? 'platform_server' : 'platform_jobs',
        entityId: serverId ?? null,
        message: serverId
          ? `Cleared ${result.cancelled} queued App Platform job(s) on server ${serverId}`
          : `Cleared ${result.cancelled} queued App Platform job(s)`,
        status: 'success',
        metadata: { cancelled: result.cancelled, byAction: result.byAction, serverId: serverId ?? null },
      },
      req,
    );
  } catch (logErr) {
    console.warn('Failed to log platform.jobs.cleared activity:', logErr);
  }
}

router.post('/jobs/clear-queued', async (req: Request, res: Response) => {
  try {
    const result = await cancelQueuedPlatformJobs({ reason: 'Cancelled by admin' });
    await logQueuedJobsCleared(req, result);
    res.json({ ok: true, cancelled: result.cancelled, byAction: result.byAction });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to clear queued jobs' });
  }
});

router.post('/stackscript/sync', async (_req: Request, res: Response) => {
  try {
    const id = await upsertAppPlatformStackScript();
    res.json({ id, updated: true });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update App Platform StackScript' });
  }
});

router.get('/github', async (_req: Request, res: Response) => {
  try {
    res.json(await getGithubAppInfo());
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load GitHub App credentials' });
  }
});

router.put('/github', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const body = req.body || {};
    const info = await setGithubAppCredentials({
      appId: body.appId,
      slug: body.slug,
      privateKey: body.privateKey,
      webhookSecret: body.webhookSecret,
    }, userId);
    res.json(info);
  } catch (error) {
    const message = (error as Error).message || 'Failed to update GitHub App credentials';
    if (/must be|may only|Provide appId|PEM/i.test(message)) {
      return res.status(400).json({ error: message });
    }
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to update GitHub App credentials' });
  }
});

router.get('/servers/:id', async (req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT s.*, o.name AS organization_name, p.name AS plan_name
       FROM platform_servers s
       LEFT JOIN organizations o ON o.id = s.organization_id
       LEFT JOIN platform_plans p ON p.id = s.plan_id
       WHERE s.id = $1`,
      [req.params.id],
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Server not found' });
    res.json({
      server: attachAgentConnected(result.rows[0], isAgentConnected(String(result.rows[0].id))),
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load server' });
  }
});

router.get('/servers/:id/jobs', async (req: Request, res: Response) => {
  try {
    const owned = await query(`SELECT 1 FROM platform_servers WHERE id = $1`, [req.params.id]);
    if (!owned.rows.length) return res.status(404).json({ error: 'Server not found' });
    const result = await query(
      `SELECT id, action, status, acked_at, finished_at, error_message, log_text, created_at, app_id
       FROM platform_jobs WHERE server_id = $1
       ORDER BY created_at DESC LIMIT 80`,
      [req.params.id],
    );
    res.json({ jobs: result.rows });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to list jobs' });
  }
});

router.post('/servers/:id/jobs/clear-queued', async (req: Request, res: Response) => {
  try {
    const owned = await query(`SELECT 1 FROM platform_servers WHERE id = $1`, [req.params.id]);
    if (!owned.rows.length) return res.status(404).json({ error: 'Server not found' });
    const result = await cancelQueuedPlatformJobs({
      serverId: req.params.id,
      reason: 'Cancelled by admin',
    });
    await logQueuedJobsCleared(req, result, req.params.id);
    res.json({ ok: true, cancelled: result.cancelled, byAction: result.byAction });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to clear queued jobs' });
  }
});

router.post('/servers/:id/reinstall-agent', async (req: Request, res: Response) => {
  try {
    const server = (await query(`SELECT id, organization_id FROM platform_servers WHERE id = $1`, [req.params.id])).rows[0];
    if (!server) return res.status(404).json({ error: 'Server not found' });
    const result = await reinstallAgent(server.id, server.organization_id);
    res.json({ ok: true, enrollIssued: Boolean(result.enrollToken), via: result.via });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to reinstall agent' });
  }
});

router.post('/servers/:id/cancel', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const server = (await query(`SELECT id, organization_id FROM platform_servers WHERE id = $1`, [req.params.id])).rows[0];
    if (!server) return res.status(404).json({ error: 'Server not found' });
    const result = await PlatformBillingService.cancelAtPeriodEnd(server.id, server.organization_id, userId);
    res.json({ server: result });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to cancel server' });
  }
});

router.post('/servers/:id/health-check', async (req: Request, res: Response) => {
  try {
    const server = (await query(`SELECT id FROM platform_servers WHERE id = $1`, [req.params.id])).rows[0];
    if (!server) return res.status(404).json({ error: 'Server not found' });
    const job = await enqueuePlatformJob({ serverId: server.id, action: 'health', payload: {} });
    res.json({ ok: true, jobId: job.id });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue health check' });
  }
});

router.post('/servers/:id/prune', async (req: Request, res: Response) => {
  try {
    const server = (await query(`SELECT id FROM platform_servers WHERE id = $1`, [req.params.id])).rows[0];
    if (!server) return res.status(404).json({ error: 'Server not found' });
    const job = await enqueuePlatformJob({ serverId: server.id, action: 'server.prune', payload: {} });
    res.json({ ok: true, jobId: job.id });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to queue prune' });
  }
});

router.post('/servers/:id/suspend', async (req: Request, res: Response) => {
  try {
    const server = (await query(`SELECT id, provider_instance_id FROM platform_servers WHERE id = $1 AND status <> 'destroyed'`, [req.params.id])).rows[0];
    if (!server) return res.status(404).json({ error: 'Server not found' });
    if (server.provider_instance_id) {
      const { linodeService } = await import('../../services/linodeService.js');
      await linodeService.shutdownLinodeInstance(Number(server.provider_instance_id));
    }
    await query(`UPDATE platform_servers SET status = 'suspended', updated_at = now() WHERE id = $1`, [server.id]);
    res.json({ ok: true });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to suspend server' });
  }
});

router.post('/servers/:id/resume', async (req: Request, res: Response) => {
  try {
    const server = (await query(
      `SELECT id, organization_id, label, status, provider_instance_id, vps_instance_id
       FROM platform_servers
       WHERE id = $1 AND status IN ('suspended', 'stopped')`,
      [req.params.id],
    )).rows[0];
    if (!server) return res.status(404).json({ error: 'Stopped or suspended server not found' });
    const { powerPlatformServer } = await import('../../services/platformPowerService.js');
    const result = await powerPlatformServer({
      server,
      action: 'boot',
      actorUserId: (req as any).user?.id,
      allowSuspendedBoot: true,
    });
    res.json({ ok: true, status: result.status });
  } catch (error) {
    if (error instanceof PlatformAppError) return res.status(error.statusCode).json({ error: error.message });
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to resume server' });
  }
});

router.post('/servers/:id/destroy-now', async (req: Request, res: Response) => {
  try {
    const result = await PlatformBillingService.destroyNow(req.params.id);
    res.json(result);
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to destroy server' });
  }
});

router.get('/billing/overview', async (_req: Request, res: Response) => {
  try {
    // App Platform billing draws from the shared main wallet; list orgs that
    // have app servers along with their main wallet balance.
    const wallets = await query(
      `SELECT w.organization_id, o.name AS organization_name, w.balance, w.currency, w.updated_at
       FROM wallets w
       LEFT JOIN organizations o ON o.id = w.organization_id
       WHERE EXISTS (
         SELECT 1 FROM platform_servers s WHERE s.organization_id = w.organization_id AND s.status <> 'destroyed'
       )
       ORDER BY w.updated_at DESC
       LIMIT 200`,
    );
    const cycles = await query(
      `SELECT c.*, o.name AS organization_name
       FROM platform_billing_cycles c
       LEFT JOIN organizations o ON o.id = c.organization_id
       ORDER BY c.created_at DESC
       LIMIT 200`,
    );
    const revenue = await query(
      `SELECT COALESCE(SUM(amount), 0)::float AS total
       FROM platform_billing_cycles
       WHERE status = 'paid' AND created_at > now() - interval '30 days'`,
    );
    const failedCount = await query(
      `SELECT COUNT(*)::int AS n FROM platform_servers WHERE status = 'suspended'`,
    );
    res.json({
      wallets: wallets.rows,
      cycles: cycles.rows,
      revenue30d: revenue.rows[0]?.total ?? 0,
      suspendedCount: failedCount.rows[0]?.n ?? 0,
    });
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to load billing overview' });
  }
});

router.post('/billing/:organizationId/retry', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const result = await PlatformBillingService.retryOverdueForOrganization(req.params.organizationId, userId);
    res.json(result);
  } catch (error) {
    sendSafeErrorResponse(res, error, 500, { fallbackMessage: 'Failed to retry billing' });
  }
});

export default router;
