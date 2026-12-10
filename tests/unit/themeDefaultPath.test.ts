import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { getDefaultThemeForPath } from '@/hooks/useTheme';

describe('getDefaultThemeForPath', () => {
  it('defaults public marketing surfaces to dark', () => {
    expect(getDefaultThemeForPath('/')).toBe('dark');
    expect(getDefaultThemeForPath('/pricing')).toBe('dark');
    expect(getDefaultThemeForPath('/blog')).toBe('dark');
    expect(getDefaultThemeForPath('/blog/2026/hello')).toBe('dark');
    expect(getDefaultThemeForPath('/docs')).toBe('dark');
    expect(getDefaultThemeForPath('/docs/getting-started/intro')).toBe('dark');
    expect(getDefaultThemeForPath('/contact')).toBe('dark');
    expect(getDefaultThemeForPath('/login')).toBe('dark');
    expect(getDefaultThemeForPath('/register')).toBe('dark');
  });

  it('defaults the app shell to dark', () => {
    expect(getDefaultThemeForPath('/dashboard')).toBe('dark');
    expect(getDefaultThemeForPath('/vps/abc')).toBe('dark');
    expect(getDefaultThemeForPath('/admin')).toBe('dark');
    expect(getDefaultThemeForPath('/billing')).toBe('dark');
    expect(getDefaultThemeForPath('/hosting')).toBe('dark');
    expect(getDefaultThemeForPath('/app-platform/xyz')).toBe('dark');
  });

  it('defaults marketing product pages to dark', () => {
    expect(getDefaultThemeForPath('/web-hosting')).toBe('dark');
    expect(getDefaultThemeForPath('/cloud')).toBe('dark');
    expect(getDefaultThemeForPath('/platform')).toBe('dark');
  });
});

describe('theme-init.js', () => {
  it('defaults to dark when there is no stored preference', () => {
    const source = readFileSync(path.resolve('public/theme-init.js'), 'utf8');
    expect(source).toContain('root.classList.add("dark")');
    expect(source).toContain('pref === "light" || pref === "dark"');
    expect(source).toContain('root.classList.add(pref)');
    expect(source).not.toMatch(/appPrefixes/);
  });
});
