import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getThemeConfig, query } = vi.hoisted(() => ({
  getThemeConfig: vi.fn(),
  query: vi.fn(),
}));

vi.mock('../../api/services/themeService.js', async () => {
  const actual = await vi.importActual<typeof import('../../api/services/themeService.js')>(
    '../../api/services/themeService.js',
  );
  return {
    ...actual,
    themeService: {
      getThemeConfig,
      updateThemeConfig: vi.fn(),
    },
  };
});

vi.mock('../../api/lib/database.js', () => ({
  query: (...args: unknown[]) => query(...args),
}));

import {
  absolutizeEmailAssetUrl,
  clearEmailPaletteCache,
  normalizeEmailColor,
  renderAdHocTemplate,
  renderTemplate,
  wrapWithDefaultEmailTheme,
  resolveEmailBrandContext,
} from '../../api/services/emailTemplateService.js';
import { resolveThemePalette } from '../../api/services/themeService.js';
import type { ThemePalette } from '../../api/services/themeService.js';

const samplePalette: ThemePalette = {
  background: '#f8fafc',
  foreground: '#0f172a',
  card: '#ffffff',
  cardForeground: '#0f172a',
  muted: '#e2e8f0',
  mutedForeground: '#64748b',
  border: '#cbd5e1',
  primary: '#0d9488',
  primaryForeground: '#ffffff',
  secondary: '#ccfbf1',
  secondaryForeground: '#134e4a',
  accent: '#99f6e4',
  accentForeground: '#134e4a',
  destructive: '#ef4444',
  destructiveForeground: '#ffffff',
  ring: '#0d9488',
};

function mockTheme(overrides?: {
  presetId?: string;
  siteName?: string | null;
  logoUrl?: string | null;
  primary?: string;
}) {
  getThemeConfig.mockResolvedValue({
    presetId: overrides?.presetId ?? 'custom',
    customPreset: {
      id: 'custom',
      label: 'Test Brand',
      light: {
        background: '0 0% 100%',
        foreground: '240 10% 3.9%',
        card: '0 0% 100%',
        'card-foreground': '240 10% 3.9%',
        muted: '240 4.8% 95.9%',
        'muted-foreground': '240 3.8% 46.1%',
        border: '240 5.9% 90%',
        primary: overrides?.primary ?? '188 82% 33%',
        'primary-foreground': '0 0% 100%',
        secondary: '190 29% 92%',
        'secondary-foreground': '188 48% 24%',
        accent: '188 53% 88%',
        'accent-foreground': '188 56% 24%',
        destructive: '0 72% 51%',
        'destructive-foreground': '0 0% 100%',
        ring: '188 82% 33%',
      },
      dark: {
        background: '196 60% 8%',
        foreground: '184 30% 96%',
        card: '198 55% 10%',
        'card-foreground': '184 30% 96%',
        muted: '195 36% 14%',
        'muted-foreground': '186 20% 70%',
        border: '195 38% 22%',
        primary: '188 76% 48%',
        'primary-foreground': '196 100% 10%',
        secondary: '195 31% 20%',
        'secondary-foreground': '184 30% 96%',
        accent: '188 40% 28%',
        'accent-foreground': '186 45% 85%',
        destructive: '0 62.8% 30.6%',
        'destructive-foreground': '0 85.7% 97.3%',
        ring: '188 76% 48%',
      },
    },
    siteName: overrides?.siteName ?? 'Brand Co',
    logoUrl: overrides?.logoUrl ?? '/api/theme/assets/logo.png',
  });
}

beforeEach(() => {
  clearEmailPaletteCache();
  getThemeConfig.mockReset();
  query.mockReset();
  mockTheme();
});

afterEach(() => {
  clearEmailPaletteCache();
  vi.clearAllMocks();
});

describe('normalizeEmailColor', () => {
  it('passes through hex and rgb', () => {
    expect(normalizeEmailColor('#0d9488', '#000')).toBe('#0d9488');
    expect(normalizeEmailColor('rgb(13, 148, 136)', '#000')).toBe('rgb(13, 148, 136)');
  });

  it('converts space-separated hsl to hex', () => {
    // 188 82% 33% is the teal preset primary
    const hex = normalizeEmailColor('hsl(188 82% 33%)', '#000000');
    expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
    expect(hex.toLowerCase()).not.toBe('#000000');
  });

  it('converts comma-separated hsl to hex', () => {
    const hex = normalizeEmailColor('hsl(188, 82%, 33%)', '#000000');
    expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('falls back on CSS variables', () => {
    expect(normalizeEmailColor('var(--primary)', '#111827')).toBe('#111827');
  });
});

describe('absolutizeEmailAssetUrl', () => {
  it('leaves absolute and data URLs alone', () => {
    expect(absolutizeEmailAssetUrl('https://cdn.example.com/logo.png')).toBe(
      'https://cdn.example.com/logo.png',
    );
    expect(absolutizeEmailAssetUrl('data:image/png;base64,abc')).toBe(
      'data:image/png;base64,abc',
    );
  });

  it('prefixes relative paths with CLIENT_URL', () => {
    expect(absolutizeEmailAssetUrl('/api/theme/assets/logo.png')).toBe(
      'http://localhost:5173/api/theme/assets/logo.png',
    );
  });

  it('returns undefined for empty input', () => {
    expect(absolutizeEmailAssetUrl(null)).toBeUndefined();
    expect(absolutizeEmailAssetUrl('  ')).toBeUndefined();
  });
});

describe('wrapWithDefaultEmailTheme', () => {
  it('renders a primary header bar and brand footer accent', () => {
    const html = wrapWithDefaultEmailTheme('<p>Hello</p>', samplePalette, {
      companyName: 'Brand Co',
    });
    expect(html).toContain(`background:${samplePalette.primary}`);
    expect(html).toContain(`color:${samplePalette.primaryForeground}`);
    expect(html).toContain('Brand Co');
    expect(html).toContain('<p>Hello</p>');
    expect(html).toContain(`border-top:3px solid ${samplePalette.primary}`);
  });

  it('uses absolute logo URL in img tag', () => {
    const html = wrapWithDefaultEmailTheme('<p>Hi</p>', samplePalette, {
      companyName: 'Brand Co',
      companyLogoUrl: '/api/theme/assets/logo.png',
    });
    expect(html).toContain('src="http://localhost:5173/api/theme/assets/logo.png"');
    expect(html).toContain('>Brand Co</span>');
  });

  it('uses an inline logo CID when provided', () => {
    const html = wrapWithDefaultEmailTheme('<p>Hi</p>', samplePalette, {
      companyName: 'Brand Co',
      companyLogoCid: 'brand-logo',
    });
    expect(html).toContain('src="cid:brand-logo"');
    expect(html).toContain('>Brand Co</span>');
  });

  it('renders the brand name without a broken image when no logo exists', () => {
    const html = wrapWithDefaultEmailTheme('<p>Hi</p>', samplePalette, {
      companyName: 'Brand Co',
    });
    expect(html).not.toContain('<img');
    expect(html).toContain('>Brand Co</span>');
  });
});

describe('delivery branding', () => {
  it('loads a stored branding asset for inline delivery', async () => {
    const context = await resolveEmailBrandContext({ includeInlineLogo: true });
    expect(context.companyName).toBe('Brand Co');
    expect(context.companyLogoAttachment?.cid).toBe('brand-logo');
    expect(context.companyLogoAttachment?.contentType).toBe('image/svg+xml');
  });
});

describe('theme palette selection', () => {
  it('uses the selected named preset instead of a retained inactive custom preset', () => {
    const palette = resolveThemePalette({
      presetId: 'teal',
      customPreset: {
        id: 'custom',
        label: 'Inactive Pink',
        light: { primary: '340 80% 55%' },
        dark: { primary: '338 80% 62%' },
      },
    });

    expect(palette.primary).toBe('hsl(188 82% 33%)');
  });

  it('uses the selected preset in rendered email branding', async () => {
    getThemeConfig.mockResolvedValue({
      presetId: 'teal',
      customPreset: {
        id: 'custom',
        label: 'Inactive Pink',
        light: { primary: '340 80% 55%' },
        dark: { primary: '338 80% 62%' },
      },
      siteName: 'Brand Co',
    });
    clearEmailPaletteCache();

    const rendered = await renderAdHocTemplate({
      subject: 's',
      html: '<p>body</p>',
      text: 'body',
      useDefaultTheme: true,
    });

    expect(rendered.html).toContain('background:#0f8799');
    expect(rendered.html).not.toContain('#ef1680');
  });
});

describe('renderAdHocTemplate', () => {
  it('injects brand primary into wrapper and emailTheme tokens into body', async () => {
    const rendered = await renderAdHocTemplate({
      subject: 'Hello {{companyName}}',
      html: '<a href="#" style="background-color: {{emailTheme.primary}}; color: {{emailTheme.primaryForeground}};">CTA</a>',
      text: 'Hello {{companyName}}',
      useDefaultTheme: true,
    });

    expect(rendered.subject).toBe('Hello Brand Co');
    // Teal primary from mocked theme (space HSL converted to hex)
    expect(rendered.html).toMatch(/background-color:\s*#[0-9a-f]{6}/i);
    expect(rendered.html).toContain('Brand Co');
    // Primary header from wrapper
    expect(rendered.html).toMatch(/background:#[0-9a-f]{6}/i);
    expect(rendered.html).toContain('src="http://localhost:5173/api/theme/assets/logo.png"');
  });

  it('refreshes the cached brand context after a theme change is cleared', async () => {
    const initial = await renderAdHocTemplate({
      subject: 's',
      html: '<p style="color: {{themePrimary}}">x</p>',
      text: 'x',
      useDefaultTheme: false,
    });

    mockTheme({ primary: '160 82% 33%' });
    clearEmailPaletteCache();

    const refreshed = await renderAdHocTemplate({
      subject: 's',
      html: '<p style="color: {{themePrimary}}">x</p>',
      text: 'x',
      useDefaultTheme: false,
    });

    expect(initial.html).toMatch(/color:\s*#[0-9a-f]{6}/i);
    expect(refreshed.html).toMatch(/color:\s*#[0-9a-f]{6}/i);
    expect(refreshed.html).not.toBe(initial.html);
  });

  it('uses caller companyName over theme siteName', async () => {
    const rendered = await renderAdHocTemplate({
      subject: '{{companyName}}',
      html: '<p>x</p>',
      text: '{{companyName}}',
      data: { companyName: 'Caller Corp' },
      useDefaultTheme: true,
    });
    expect(rendered.subject).toBe('Caller Corp');
    expect(rendered.html).toContain('Caller Corp');
  });

  it('skips wrapper when useDefaultTheme is false', async () => {
    const rendered = await renderAdHocTemplate({
      subject: 's',
      html: '<p>body only</p>',
      text: 'body only',
      useDefaultTheme: false,
    });
    expect(rendered.html).toBe('<p>body only</p>');
    expect(rendered.html).not.toContain('All rights reserved');
  });

  it('does not double-wrap full HTML documents', async () => {
    const full = '<!DOCTYPE html><html><body><p>Full</p></body></html>';
    const rendered = await renderAdHocTemplate({
      subject: 's',
      html: full,
      text: 'Full',
      useDefaultTheme: true,
    });
    expect(rendered.html).toBe(full);
  });

  it('exposes flat themePrimary alias', async () => {
    const rendered = await renderAdHocTemplate({
      subject: 's',
      html: '<span style="color: {{themePrimary}}">x</span>',
      text: 'x',
      useDefaultTheme: false,
    });
    expect(rendered.html).toMatch(/color:\s*#[0-9a-f]{6}/i);
  });
});

describe('renderTemplate', () => {
  it('applies theme wrapper for templates with use_default_theme true', async () => {
    query.mockResolvedValue({
      rows: [
        {
          id: 1,
          name: 'welcome',
          subject: 'Welcome to {{companyName}}',
          html_body: '<p>Hi {{displayName}}</p>',
          text_body: 'Hi {{displayName}}',
          use_default_theme: true,
        },
      ],
    });

    const rendered = await renderTemplate('welcome', { displayName: 'Ada' });
    expect(rendered.subject).toBe('Welcome to Brand Co');
    expect(rendered.html).toContain('Hi Ada');
    expect(rendered.html).toContain('All rights reserved');
    expect(rendered.html).toMatch(/background:#[0-9a-f]{6}/i);
  });

  it('skips wrapper when use_default_theme is false', async () => {
    query.mockResolvedValue({
      rows: [
        {
          id: 2,
          name: 'raw',
          subject: 'Raw',
          html_body: '<p>plain</p>',
          text_body: 'plain',
          use_default_theme: false,
        },
      ],
    });

    const rendered = await renderTemplate('raw', {});
    expect(rendered.html).toBe('<p>plain</p>');
  });
});
