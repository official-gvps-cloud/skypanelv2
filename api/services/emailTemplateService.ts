import Handlebars from 'handlebars';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '../lib/database.js';
import { themeService, resolveThemePalette, type ThemePalette } from './themeService.js';
import { config } from '../config/index.js';

interface EmailTemplate {
  id: number;
  name: string;
  subject: string;
  html_body: string;
  text_body: string;
  use_default_theme?: boolean;
  created_at: Date;
  updated_at: Date;
}

type RenderedEmail = { subject: string; html: string; text: string };

export type EmailInlineAttachment = {
  filename: string;
  content: Buffer;
  contentType: string;
  cid: string;
};

export type EmailBrandContext = {
  palette: ThemePalette;
  companyName: string;
  companyLogoUrl?: string;
  companyLogoAttachment?: EmailInlineAttachment;
};

export type DeliveredEmail = RenderedEmail & {
  attachments: EmailInlineAttachment[];
};

const resolveCompanyNameFromEnv = (): string =>
  config.COMPANY_BRAND_NAME
  || config.COMPANY_NAME
  || 'SkyPanelV2';

const resolveClientBaseUrl = (): string =>
  (config.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');

/** Make theme-relative asset paths absolute so email clients can fetch them. */
export const absolutizeEmailAssetUrl = (url: string | null | undefined): string | undefined => {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed) || /^data:/i.test(trimmed)) {
    return trimmed;
  }
  const base = resolveClientBaseUrl();
  if (trimmed.startsWith('//')) {
    // Protocol-relative — prefer https for email clients.
    return `https:${trimmed}`;
  }
  if (trimmed.startsWith('/')) {
    return `${base}${trimmed}`;
  }
  return `${base}/${trimmed}`;
};

const isFullHtmlDocument = (html: string): boolean => /<!doctype\s+html|<html[\s>]/i.test(html);

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const hslToHex = (h: number, s: number, l: number): string => {
  const normalizedHue = ((h % 360) + 360) % 360;
  const normalizedS = clamp(s / 100, 0, 1);
  const normalizedL = clamp(l / 100, 0, 1);

  const c = (1 - Math.abs(2 * normalizedL - 1)) * normalizedS;
  const x = c * (1 - Math.abs(((normalizedHue / 60) % 2) - 1));
  const m = normalizedL - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;

  if (normalizedHue < 60) {
    r = c; g = x; b = 0;
  } else if (normalizedHue < 120) {
    r = x; g = c; b = 0;
  } else if (normalizedHue < 180) {
    r = 0; g = c; b = x;
  } else if (normalizedHue < 240) {
    r = 0; g = x; b = c;
  } else if (normalizedHue < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }

  const toByte = (v: number) => Math.round((v + m) * 255);
  const toHex = (v: number) => toByte(v).toString(16).padStart(2, '0');

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

/** Convert theme CSS colors into email-safe hex/rgb where possible. */
export const normalizeEmailColor = (value: string, fallback: string): string => {
  const trimmed = value.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('#') || /^rgb/i.test(trimmed)) {
    return trimmed;
  }

  // Space-separated modern HSL: hsl(h s% l%) or hsl(h s% l% / a)
  const spaceMatch = trimmed.match(
    /^hsl\(\s*([0-9.+-]+)(?:deg)?\s+([0-9.+-]+)%\s+([0-9.+-]+)%(?:\s*\/\s*[0-9.]+%?)?\s*\)$/i,
  );
  if (spaceMatch) {
    const h = Number(spaceMatch[1]);
    const s = Number(spaceMatch[2]);
    const l = Number(spaceMatch[3]);
    if (Number.isFinite(h) && Number.isFinite(s) && Number.isFinite(l)) {
      return hslToHex(h, s, l);
    }
  }

  // Comma-separated classic HSL: hsl(h, s%, l%)
  const commaMatch = trimmed.match(
    /^hsl\(\s*([0-9.+-]+)(?:deg)?\s*,\s*([0-9.+-]+)%\s*,\s*([0-9.+-]+)%\s*\)$/i,
  );
  if (commaMatch) {
    const h = Number(commaMatch[1]);
    const s = Number(commaMatch[2]);
    const l = Number(commaMatch[3]);
    if (Number.isFinite(h) && Number.isFinite(s) && Number.isFinite(l)) {
      return hslToHex(h, s, l);
    }
  }

  // Email HTML does not support CSS variables; fall back when we see them.
  if (/^var\(/i.test(trimmed)) {
    return fallback;
  }

  return trimmed;
};

const normalizePalette = (palette: ThemePalette): ThemePalette => ({
  background: normalizeEmailColor(palette.background, '#ffffff'),
  foreground: normalizeEmailColor(palette.foreground, '#111827'),
  card: normalizeEmailColor(palette.card, '#ffffff'),
  cardForeground: normalizeEmailColor(palette.cardForeground, '#111827'),
  muted: normalizeEmailColor(palette.muted, '#f3f4f6'),
  mutedForeground: normalizeEmailColor(palette.mutedForeground, '#6b7280'),
  border: normalizeEmailColor(palette.border, '#e5e7eb'),
  primary: normalizeEmailColor(palette.primary, '#111827'),
  primaryForeground: normalizeEmailColor(palette.primaryForeground, '#ffffff'),
  secondary: normalizeEmailColor(palette.secondary, '#f3f4f6'),
  secondaryForeground: normalizeEmailColor(palette.secondaryForeground, '#111827'),
  accent: normalizeEmailColor(palette.accent, '#f3f4f6'),
  accentForeground: normalizeEmailColor(palette.accentForeground, '#111827'),
  destructive: normalizeEmailColor(palette.destructive, '#ef4444'),
  destructiveForeground: normalizeEmailColor(palette.destructiveForeground, '#ffffff'),
  ring: normalizeEmailColor(palette.ring, '#111827'),
});

const resolveLogoContentType = (filename: string): string | undefined => {
  const extension = path.extname(filename).toLowerCase();
  if (extension === '.svg') return 'image/svg+xml';
  if (extension === '.png') return 'image/png';
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.ico') return 'image/x-icon';
  return undefined;
};

const resolveRepositoryLogoPath = (): string =>
  fileURLToPath(new URL('../../public/files/gvps-logo-white.svg', import.meta.url));

const parseDataUrl = (url: string): { content: Buffer; contentType: string } | undefined => {
  const match = url.match(/^data:([^;,]+);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) return undefined;
  return { content: Buffer.from(match[2].replace(/\s/g, ''), 'base64'), contentType: match[1] };
};

const resolveInlineLogoAttachment = async (
  logoUrl: string | null | undefined,
): Promise<EmailInlineAttachment | undefined> => {
  if (!logoUrl || typeof logoUrl !== 'string') return undefined;

  const dataUrl = parseDataUrl(logoUrl.trim());
  if (dataUrl) {
    return {
      filename: 'brand-logo',
      content: dataUrl.content,
      contentType: dataUrl.contentType,
      cid: 'brand-logo',
    };
  }

  const pathname = logoUrl.trim().split(/[?#]/, 1)[0];
  const assetPrefix = '/api/theme/assets/';
  if (!pathname.startsWith(assetPrefix)) return undefined;

  const filename = path.basename(pathname.slice(assetPrefix.length));
  const contentType = resolveLogoContentType(filename);
  if (!filename || filename !== pathname.slice(assetPrefix.length) || !contentType) {
    return undefined;
  }

  const filePath = path.resolve(config.UPLOAD_PATH, 'branding', filename);
  const brandingRoot = path.resolve(config.UPLOAD_PATH, 'branding');
  if (path.dirname(filePath) !== brandingRoot) return undefined;

  try {
    return {
      filename,
      content: await readFile(filePath),
      contentType,
      cid: 'brand-logo',
    };
  } catch {
    // Fall through to the repository logo below when an uploaded asset is unavailable.
  }

  try {
    return {
      filename: 'gvps-logo-white.svg',
      content: await readFile(resolveRepositoryLogoPath()),
      contentType: 'image/svg+xml',
      cid: 'brand-logo',
    };
  } catch {
    return undefined;
  }
};

export const resolveEmailBrandContext = async (options?: {
  includeInlineLogo?: boolean;
}): Promise<EmailBrandContext> => {
  const themeConfig = await themeService.getThemeConfig();
  const palette = normalizePalette(resolveThemePalette(themeConfig));

  const companyName =
    (typeof themeConfig.siteName === 'string' && themeConfig.siteName.trim().length > 0
      ? themeConfig.siteName.trim()
      : null)
    || resolveCompanyNameFromEnv();

  const configuredLogoUrl = themeConfig.logoUrl || config.COMPANY_LOGO_URL;
  const companyLogoAttachment = options?.includeInlineLogo
    ? await resolveInlineLogoAttachment(configuredLogoUrl)
    : undefined;
  const isLocalBrandAsset = typeof configuredLogoUrl === 'string'
    && configuredLogoUrl.trim().split(/[?#]/, 1)[0].startsWith('/api/theme/assets/');
  const companyLogoUrl = options?.includeInlineLogo && isLocalBrandAsset && !companyLogoAttachment
    ? undefined
    : absolutizeEmailAssetUrl(configuredLogoUrl);

  return { palette, companyName, companyLogoUrl, companyLogoAttachment };
};

let cachedEmailBrand: { context: EmailBrandContext; fetchedAt: number } | null = null;
const EMAIL_PALETTE_TTL_MS = 60_000;

const getCachedEmailBrandContext = async (): Promise<EmailBrandContext> => {
  const now = Date.now();
  if (cachedEmailBrand && now - cachedEmailBrand.fetchedAt < EMAIL_PALETTE_TTL_MS) {
    return cachedEmailBrand.context;
  }
  const context = await resolveEmailBrandContext();
  cachedEmailBrand = { context, fetchedAt: now };
  return context;
};

/** Clear the in-memory brand/palette cache (tests + optional theme-update hook). */
export const clearEmailPaletteCache = (): void => {
  cachedEmailBrand = null;
};

export const wrapWithDefaultEmailTheme = (
  innerHtml: string,
  palette: ThemePalette,
  opts?: {
    companyName?: string;
    companyLogoUrl?: string;
    companyLogoCid?: string;
  },
): string => {
  const companyName = (opts?.companyName && opts.companyName.trim().length > 0)
    ? opts.companyName.trim()
    : resolveCompanyNameFromEnv();
  const companyLogoUrl = opts?.companyLogoUrl
    ? absolutizeEmailAssetUrl(opts.companyLogoUrl)
    : undefined;
  const logoSource = opts?.companyLogoCid
    ? `cid:${escapeHtml(opts.companyLogoCid)}`
    : companyLogoUrl;
  const year = new Date().getFullYear();

  const logoHtml = logoSource
    ? `<img src="${escapeHtml(logoSource)}" alt="${escapeHtml(companyName)}" width="120" style="display:block;height:28px;max-height:28px;width:auto;border:0;outline:none;text-decoration:none;" />`
    : '';
  const brandNameHtml = `<span style="font-weight:700;font-size:16px;line-height:28px;color:${palette.primaryForeground};">${escapeHtml(companyName)}</span>`;

  // Primary header bar makes brand color visible even for plain-body templates.
  return `
<div style="margin:0;padding:24px 12px;background:${palette.background};color:${palette.foreground};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="border-collapse:separate;width:100%;max-width:600px;background:${palette.card};border:1px solid ${palette.border};border-radius:0;overflow:hidden;">
          <tr>
            <td style="padding:18px 22px;background:${palette.primary};color:${palette.primaryForeground};">
              <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                <tr>
                  ${logoHtml ? `<td style="padding-right:12px;vertical-align:middle;">${logoHtml}</td>` : ''}
                  <td style="vertical-align:middle;">${brandNameHtml}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:22px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:15px;line-height:1.6;color:${palette.cardForeground};">
              ${innerHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 22px;border-top:3px solid ${palette.primary};background:${palette.muted};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:12px;line-height:1.4;color:${palette.mutedForeground};">
              © ${year} ${escapeHtml(companyName)}. All rights reserved.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>
`.trim();
};

const normalizeTemplateData = async (
  input: Record<string, any> | undefined,
  options?: { includeInlineLogo?: boolean },
): Promise<{ data: Record<string, any>; brand: EmailBrandContext }> => {
  const data = { ...(input || {}) };
  const brand = options?.includeInlineLogo
    ? await resolveEmailBrandContext({ includeInlineLogo: true })
    : await getCachedEmailBrandContext();

  const aliasValue = (keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = data[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        return value;
      }
    }
    return undefined;
  };

  // Caller-supplied name wins; otherwise Admin → Theme siteName, then env brand.
  const resolvedCompanyName =
    aliasValue(['companyName', 'company_name', 'company']) ??
    brand.companyName;
  data.companyName = resolvedCompanyName;
  data.company_name ??= resolvedCompanyName;

  const resolvedDisplayName =
    aliasValue([
      'displayName',
      'name',
      'userName',
      'username',
      'user_name',
      'fullName',
    ]) ?? 'there';
  data.displayName = resolvedDisplayName;
  data.name ??= resolvedDisplayName;
  data.userName ??= resolvedDisplayName;
  data.username ??= resolvedDisplayName;
  data.user_name ??= resolvedDisplayName;
  data.fullName ??= resolvedDisplayName;

  const resolvedOrganizationName =
    aliasValue(['organizationName', 'organization', 'orgName', 'org_name']) ??
    '';
  if (resolvedOrganizationName) {
    data.organizationName = resolvedOrganizationName;
    data.organization ??= resolvedOrganizationName;
  }

  const palette = brand.palette;
  data.emailTheme ??= {
    ...palette,
    companyName: resolvedCompanyName,
    companyLogoUrl: brand.companyLogoUrl,
    companyLogoCid: brand.companyLogoAttachment?.cid,
  };

  // Flat convenience aliases for simpler template authoring.
  data.themePrimary ??= palette.primary;
  data.themePrimaryForeground ??= palette.primaryForeground;
  data.themeMuted ??= palette.muted;
  data.themeMutedForeground ??= palette.mutedForeground;
  data.themeBorder ??= palette.border;
  data.themeCard ??= palette.card;
  data.themeBackground ??= palette.background;
  data.themeForeground ??= palette.foreground;

  if (typeof data.message === 'string') {
    data.messageHtml ??= escapeHtml(data.message).replace(/\r?\n/g, '<br />');
  }

  return { data, brand };
};

/**
 * Fetch an email template by name from the database.
 * @param name The unique name of the template.
 * @returns The email template or null if not found.
 */
export async function getTemplate(name: string): Promise<EmailTemplate | null> {
  const result = await query(
    'SELECT * FROM email_templates WHERE name = $1',
    [name]
  );
  return result.rows[0] || null;
}

/**
 * Render an email template with the provided data.
 * @param name The unique name of the template.
 * @param data The data to interpolate into the template.
 * @returns An object containing the rendered subject, HTML body, and text body.
 * @throws Error if the template is not found.
 */
const renderTemplateInternal = async (
  name: string,
  data: any,
  includeInlineLogo: boolean,
): Promise<{ rendered: RenderedEmail; brand: EmailBrandContext }> => {
  const template = await getTemplate(name);

  if (!template) {
    throw new Error(`Email template '${name}' not found`);
  }

  const normalized = await normalizeTemplateData(data || {}, { includeInlineLogo });
  const normalizedData = normalized.data;
  const brand = normalized.brand;

  const subjectTemplate = Handlebars.compile(template.subject);
  const htmlTemplate = Handlebars.compile(template.html_body);
  const textTemplate = Handlebars.compile(template.text_body);

  const rendered: RenderedEmail = {
    subject: subjectTemplate(normalizedData),
    html: htmlTemplate(normalizedData),
    text: textTemplate(normalizedData),
  };

  const shouldWrap = template.use_default_theme !== false;
  if (shouldWrap && rendered.html && !isFullHtmlDocument(rendered.html)) {
    const emailTheme = (normalizedData.emailTheme || {}) as ThemePalette & {
      companyLogoUrl?: string;
    };
    rendered.html = wrapWithDefaultEmailTheme(rendered.html, emailTheme, {
      companyName: normalizedData.companyName,
      companyLogoUrl: brand.companyLogoUrl,
      companyLogoCid: brand.companyLogoAttachment?.cid,
    });
  }

  return { rendered, brand };
};

export async function renderTemplate(name: string, data: any): Promise<RenderedEmail> {
  const { rendered } = await renderTemplateInternal(name, data, false);
  return rendered;
}

export async function renderTemplateForDelivery(
  name: string,
  data: any,
): Promise<DeliveredEmail> {
  const { rendered, brand } = await renderTemplateInternal(name, data, true);
  return {
    ...rendered,
    attachments: brand.companyLogoAttachment ? [brand.companyLogoAttachment] : [],
  };
}

export async function renderAdHocTemplate(input: {
  subject: string;
  html: string;
  text: string;
  data?: Record<string, any>;
  useDefaultTheme?: boolean;
}): Promise<RenderedEmail> {
  const normalized = await normalizeTemplateData(input.data || {});
  const normalizedData = normalized.data;
  const brand = normalized.brand;

  const subjectTemplate = Handlebars.compile(input.subject);
  const htmlTemplate = Handlebars.compile(input.html);
  const textTemplate = Handlebars.compile(input.text);

  const rendered: RenderedEmail = {
    subject: subjectTemplate(normalizedData),
    html: htmlTemplate(normalizedData),
    text: textTemplate(normalizedData),
  };

  const shouldWrap = input.useDefaultTheme !== false;
  if (shouldWrap && rendered.html && !isFullHtmlDocument(rendered.html)) {
    const emailTheme = (normalizedData.emailTheme || {}) as ThemePalette & {
      companyLogoUrl?: string;
    };
    rendered.html = wrapWithDefaultEmailTheme(rendered.html, emailTheme, {
      companyName: normalizedData.companyName,
      companyLogoUrl: brand.companyLogoUrl,
    });
  }

  return rendered;
}
