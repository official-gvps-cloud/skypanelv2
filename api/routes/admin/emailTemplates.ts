import express from 'express';
import { body, validationResult } from 'express-validator';
import { authenticateToken, requireAdmin, AuthenticatedRequest } from '../../middleware/auth.js';
import { query } from '../../lib/database.js';
import * as EmailTemplateService from '../../services/emailTemplateService.js';
import { sendTemplate } from '../../services/emailService.js';
import { logActivity } from '../../services/activityLogger.js';
import Handlebars from 'handlebars';

const router = express.Router();

// Middleware to ensure admin access
router.use(authenticateToken);
router.use(requireAdmin);

// Templates referenced by literal name from application code (api/services/emailService.ts,
// api/services/billingCronService.ts). Deleting one of these would silently break the code
// path that sends it (renderTemplate/sendTemplate throw "not found") — so unlike templates an
// admin created for a new transactional email type, these can't be deleted from the UI.
const SYSTEM_TEMPLATE_NAMES = new Set([
  'welcome',
  'invitation',
  'login_notification',
  'password_reset',
  'email_verification',
  'contact_form',
  'account_notification',
  'low_balance',
  'hosting_credentials',
  'hosting_welcome',
  'hosting_trial_started',
  'hosting_trial_converted',
  'hosting_trial_expired',
  'hosting_suspended',
  'hosting_recovered',
  'hosting_cancelled',
  'hosting_renewal',
  'hosting_suspension_warning',
  'hosting_admin_action',
  'platform_welcome',
  'platform_renewal_failed',
  'platform_cancelled',
]);

const TEMPLATE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,99}$/;

const extractHandlebarsVariables = (sources: Array<string | undefined | null>): string[] => {
  const vars = new Set<string>();

  const collectFromParam = (param: any) => {
    if (!param) return;
    if (param.type === 'PathExpression' && typeof param.original === 'string') {
      vars.add(param.original);
      return;
    }
    if (param.type === 'SubExpression') {
      for (const p of param.params || []) collectFromParam(p);
      return;
    }
  };

  const visit = (node: any) => {
    if (!node) return;

    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }

    if (node.type === 'Program') {
      visit(node.body);
      return;
    }

    if (node.type === 'MustacheStatement') {
      const isPlainVariable =
        node.path?.type === 'PathExpression' &&
        (node.params?.length ?? 0) === 0 &&
        (node.hash?.pairs?.length ?? 0) === 0;
      if (isPlainVariable && typeof node.path.original === 'string') {
        vars.add(node.path.original);
      }
      for (const p of node.params || []) collectFromParam(p);
      for (const pair of node.hash?.pairs || []) collectFromParam(pair?.value);
      return;
    }

    if (node.type === 'BlockStatement') {
      for (const p of node.params || []) collectFromParam(p);
      visit(node.program);
      visit(node.inverse);
      return;
    }

    if (node.type === 'PartialStatement') {
      return;
    }

    if (node.type === 'ContentStatement') {
      return;
    }

    if (node.type === 'CommentStatement') {
      return;
    }
  };

  for (const source of sources) {
    if (!source || typeof source !== 'string') continue;
    try {
      const ast = Handlebars.parse(source);
      visit(ast as any);
    } catch {
      // Ignore parse errors; admins may be mid-edit.
    }
  }

  return Array.from(vars).sort((a, b) => a.localeCompare(b));
};

/**
 * GET /api/admin/email-templates
 * List all email templates
 */
router.get('/', async (_req, res) => {
  try {
    const result = await query(
      'SELECT * FROM email_templates ORDER BY name ASC'
    );
    const templates = (result.rows || []).map((row) => ({
      ...row,
      variables: extractHandlebarsVariables([row.subject, row.html_body, row.text_body]),
      is_system: SYSTEM_TEMPLATE_NAMES.has(row.name),
    }));
    res.json(templates);
  } catch (error) {
    console.error('Error fetching email templates:', error);
    res.status(500).json({ error: 'Failed to fetch email templates' });
  }
});

/**
 * GET /api/admin/email-templates/:name
 * Get a specific email template by name
 */
router.get('/:name', async (req, res) => {
  const { name } = req.params;
  try {
    const template = await EmailTemplateService.getTemplate(name);
    
    if (!template) {
      return res.status(404).json({ error: 'Email template not found' });
    }
    
    res.json({
      ...template,
      variables: extractHandlebarsVariables([template.subject, template.html_body, template.text_body]),
      is_system: SYSTEM_TEMPLATE_NAMES.has(template.name),
    });
  } catch (error) {
    console.error('Error fetching email template %s:', name, error);
    res.status(500).json({ error: 'Failed to fetch email template' });
  }
});

/**
 * POST /api/admin/email-templates
 * Create a new email template (lets a new transactional email type be added
 * from the admin UI, without a code deploy/migration).
 */
router.post(
  '/',
  [
    body('name')
      .isString().trim()
      .matches(TEMPLATE_NAME_PATTERN)
      .withMessage('Name must be lowercase snake_case (letters, digits, underscores), starting with a letter, max 100 characters'),
    body('subject').isString().trim().isLength({ min: 1, max: 255 }).withMessage('Subject is required (max 255 characters)'),
    body('html_body').isString().trim().isLength({ min: 1 }).withMessage('HTML body is required'),
    body('text_body').isString().trim().isLength({ min: 1 }).withMessage('Text body is required'),
    body('use_default_theme').optional().isBoolean(),
  ],
  async (req: AuthenticatedRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, subject, html_body, text_body, use_default_theme = true } = req.body;

    if (SYSTEM_TEMPLATE_NAMES.has(name)) {
      return res.status(409).json({ error: `'${name}' is a reserved system template name` });
    }

    try {
      const result = await query(
        `INSERT INTO email_templates (name, subject, html_body, text_body, use_default_theme)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [name, subject, html_body, text_body, use_default_theme],
      );
      const created = result.rows[0];

      if (req.user) {
        await logActivity({
          userId: req.user.id,
          organizationId: req.user.organizationId,
          eventType: 'email_template.create',
          entityType: 'email_template',
          entityId: created.id.toString(),
          message: `Created email template: ${name}`,
          status: 'success',
          metadata: { name },
        }, req);
      }

      res.status(201).json({
        ...created,
        variables: extractHandlebarsVariables([created.subject, created.html_body, created.text_body]),
        is_system: false,
      });
    } catch (error: any) {
      if (error?.code === '23505') {
        return res.status(409).json({ error: `A template named '${name}' already exists` });
      }
      console.error('Error creating email template:', error);
      res.status(500).json({ error: 'Failed to create email template' });
    }
  },
);

/**
 * PUT /api/admin/email-templates/:name
 * Update an email template
 */
router.put('/:name', async (req: AuthenticatedRequest, res) => {
  const { name } = req.params;
  const { subject, html_body, text_body, use_default_theme } = req.body;
  
  if (!subject || !html_body || !text_body) {
    return res.status(400).json({ error: 'Missing required fields: subject, html_body, text_body' });
  }
  
  try {
    // Check if template exists
    const existingTemplate = await EmailTemplateService.getTemplate(name);
    if (!existingTemplate) {
      return res.status(404).json({ error: 'Email template not found' });
    }

    const resolvedUseDefaultTheme =
      typeof use_default_theme === 'boolean'
        ? use_default_theme
        : existingTemplate.use_default_theme !== false;
    
    // Update template (tolerate older DBs missing the column)
    let result;
    try {
      result = await query(
        `UPDATE email_templates 
         SET subject = $1, html_body = $2, text_body = $3, use_default_theme = $4, updated_at = NOW() 
         WHERE name = $5 
         RETURNING *`,
        [subject, html_body, text_body, resolvedUseDefaultTheme, name]
      );
    } catch (err: any) {
      const message = (err?.message as string | undefined) || '';
      if (message.toLowerCase().includes('use_default_theme') && message.toLowerCase().includes('does not exist')) {
        result = await query(
          `UPDATE email_templates 
           SET subject = $1, html_body = $2, text_body = $3, updated_at = NOW() 
           WHERE name = $4 
           RETURNING *`,
          [subject, html_body, text_body, name]
        );
      } else {
        throw err;
      }
    }
    
    const updatedTemplate = result.rows[0];
    
    // Log activity
    if (req.user) {
      await logActivity({
        userId: req.user.id,
        organizationId: req.user.organizationId,
        eventType: 'email_template.update',
        entityType: 'email_template',
        entityId: updatedTemplate.id.toString(),
        message: `Updated email template: ${name}`,
        status: 'success',
        metadata: { name }
      }, req);
    }
    
    res.json(updatedTemplate);
  } catch (error) {
    console.error('Error updating email template %s:', name, error);
    res.status(500).json({ error: 'Failed to update email template' });
  }
});

/**
 * DELETE /api/admin/email-templates/:name
 * Delete a template. System templates referenced by literal name in
 * emailService.ts / billingCronService.ts cannot be deleted.
 */
router.delete(
  '/:name',
  async (req: AuthenticatedRequest, res) => {
    const { name } = req.params;

    if (SYSTEM_TEMPLATE_NAMES.has(name)) {
      return res.status(400).json({
        error: `'${name}' is a system template referenced by application code and cannot be deleted.`,
      });
    }

    try {
      const existingTemplate = await EmailTemplateService.getTemplate(name);
      if (!existingTemplate) {
        return res.status(404).json({ error: 'Email template not found' });
      }

      await query('DELETE FROM email_templates WHERE name = $1', [name]);

      if (req.user) {
        await logActivity({
          userId: req.user.id,
          organizationId: req.user.organizationId,
          eventType: 'email_template.delete',
          entityType: 'email_template',
          entityId: existingTemplate.id.toString(),
          message: `Deleted email template: ${name}`,
          status: 'success',
          metadata: { name },
        }, req);
      }

      res.json({ success: true });
    } catch (error) {
      console.error('Error deleting email template %s:', name, error);
      res.status(500).json({ error: 'Failed to delete email template' });
    }
  },
);

/**
 * POST /api/admin/email-templates/preview
 * Preview an email template
 * Can preview existing template by name OR preview provided content
 */
router.post('/preview', async (req, res) => {
  const { name, data, subject, html, text, use_default_theme } = req.body;
  const templateData = data || {};
  
  try {
    // If explicit content is provided, use it (optionally themed)
    if (subject !== undefined && html !== undefined && text !== undefined) {
      let resolvedUseDefaultTheme = typeof use_default_theme === 'boolean'
        ? use_default_theme
        : true;

      if (typeof use_default_theme !== 'boolean' && name) {
        const existingTemplate = await EmailTemplateService.getTemplate(name);
        if (existingTemplate) {
          resolvedUseDefaultTheme = existingTemplate.use_default_theme !== false;
        }
      }

      const rendered = await EmailTemplateService.renderAdHocTemplate({
        subject,
        html,
        text,
        data: templateData,
        useDefaultTheme: resolvedUseDefaultTheme,
      });

      return res.json(rendered);
    }
    
    // Otherwise, look up by name
    if (!name) {
      return res.status(400).json({ error: 'Must provide either name OR subject/html/text' });
    }
    
    const rendered = await EmailTemplateService.renderTemplate(name, templateData);
    res.json(rendered);
  } catch (error: any) {
    console.error('Error previewing email template:', error);
    if (error.message && error.message.includes('not found')) {
      return res.status(404).json({ error: error.message });
    }
    res.status(500).json({ error: 'Failed to preview email template' });
  }
});

// Variable names already given a real value by emailTemplateService's normalizeTemplateData
// (company/display/org name aliases, emailTheme, message/messageHtml) — skip placeholder
// generation for these so the test send shows the real resolved value instead of a stub.
const KNOWN_TEMPLATE_DATA_KEYS = new Set([
  'displayName', 'name', 'userName', 'username', 'user_name', 'fullName',
  'companyName', 'company_name', 'company', 'organizationName', 'organization',
  'orgName', 'org_name', 'emailTheme', 'message', 'messageHtml',
]);

/** Build placeholder sample data for a test send from the template's extracted `{{vars}}`. */
function buildSampleTemplateData(variables: string[], adminName: string): Record<string, any> {
  const data: Record<string, any> = {
    displayName: adminName,
    name: adminName,
  };

  for (const variable of variables) {
    const topLevelKey = variable.split('.')[0];
    if (KNOWN_TEMPLATE_DATA_KEYS.has(topLevelKey) || topLevelKey in data) continue;
    data[topLevelKey] = `Sample ${topLevelKey}`;
  }

  return data;
}

/**
 * POST /api/admin/email-templates/:name/send-test
 * Send a real test email for this template to the logged-in admin's own address,
 * reusing emailService's existing send pipeline (SMTP/Resend) rather than a new send path.
 */
router.post('/:name/send-test', async (req: AuthenticatedRequest, res) => {
  const { name } = req.params;

  try {
    const template = await EmailTemplateService.getTemplate(name);
    if (!template) {
      return res.status(404).json({ error: 'Email template not found' });
    }

    const adminEmail = req.user?.email;
    if (!adminEmail) {
      return res.status(400).json({ error: 'Your admin account has no email address on file' });
    }

    const variables = extractHandlebarsVariables([template.subject, template.html_body, template.text_body]);
    const sampleData = buildSampleTemplateData(variables, req.user?.name || adminEmail);

    await sendTemplate(name, adminEmail, sampleData, { immediate: true });

    if (req.user) {
      await logActivity({
        userId: req.user.id,
        organizationId: req.user.organizationId,
        eventType: 'email_template.test_send',
        entityType: 'email_template',
        entityId: template.id.toString(),
        message: `Sent test email for template "${name}" to ${adminEmail}`,
        status: 'success',
        metadata: { name, to: adminEmail },
      }, req);
    }

    res.json({ success: true, sentTo: adminEmail });
  } catch (error: any) {
    console.error('Error sending test email for template %s:', name, error);
    res.status(500).json({ error: error?.message || 'Failed to send test email' });
  }
});

export default router;
