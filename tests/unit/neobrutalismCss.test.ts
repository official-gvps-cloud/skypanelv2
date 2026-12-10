import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const css = readFileSync(path.resolve('src/styles/neobrutalism.css'), 'utf8');
const indexCss = readFileSync(path.resolve('src/index.css'), 'utf8');
const themeInit = readFileSync(path.resolve('public/theme-init.js'), 'utf8');
const iconTile = readFileSync(path.resolve('src/components/reui/icon-tile.tsx'), 'utf8');
const chart = readFileSync(path.resolve('src/components/ui/chart.tsx'), 'utf8');

/** Strip comments so "rounded-full" mentions in the header don't count as rules. */
function cssWithoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('neobrutalism overlay', () => {
  it('is imported unlayered from index.css and gated on the html attribute', () => {
    expect(indexCss).toContain('@import "./styles/neobrutalism.css"');
    expect(themeInit).toContain('skypanelv2:ui-style');
    expect(themeInit).toContain('dataset.uiStyle');
  });

  it('does not emit styles outside the html[data-ui-style="neobrutalism"] gate', () => {
    const body = cssWithoutComments(css);
    const rules = body.split('}').map((chunk) => chunk.trim()).filter(Boolean);
    for (const rule of rules) {
      if (rule.startsWith('@media')) continue;
      expect(rule, rule.slice(0, 80)).toContain('html[data-ui-style="neobrutalism"]');
    }
  });

  it('zeros radius / frame / cell / home tokens so variable-radius chrome goes square', () => {
    expect(css).toContain('--radius: 0rem');
    expect(css).toContain('--radius-sm: 0rem');
    expect(css).toContain('--radius-4xl: 0rem');
    expect(css).toContain('--frame-radius: 0rem');
    expect(css).toContain('--frame-panel-radius: 0rem');
    expect(css).toContain('--cell-radius: 0rem');
    expect(css).toContain('--home-radius: 0rem');
    expect(css).toContain('--home-radius-lg: 0rem');
    expect(css).toContain('--tw-ring-shadow: 0 0 #0000');
  });

  it('covers the high-traffic slots that previously skipped the skin', () => {
    const requiredSlots = [
      'input-group',
      'input-otp-group',
      'number-field-group',
      'accordion-trigger',
      'tabs-list',
      'item',
      'dropdown-menu-sub-content',
      'navigation-menu-viewport',
      'dialog-overlay',
      'sheet-overlay',
      'sidebar-inner',
      'chart-tooltip',
      'bubble-content',
      'frame',
      'frame-panel',
      'data-grid',
      'terminal-panel',
      'icon-tile',
    ];
    for (const slot of requiredSlots) {
      expect(css, slot).toContain(`[data-slot="${slot}"]`);
    }
  });

  it('flattens glass, aurora, orbs, and soft glows', () => {
    expect(css).toContain('backdrop-filter: none');
    expect(css).toContain('.home-aurora');
    expect(css).toContain('.home-orb');
    expect(css).toContain('.home-hero-bloom');
    expect(css).toContain('.auth-page__orb-left');
    expect(css).toContain('[class*="shadow-[0_0_"]');
    expect(css).toContain('.home-glass-panel');
    expect(css).toContain('.storefront [data-slot="card"]');
  });

  it('wins Sonner !important toast radius and keeps rounded-full circular', () => {
    expect(css).toContain('[data-sonner-toast]');
    expect(css).toMatch(/border-radius:\s*0\s*!important/);
    const body = cssWithoutComments(css);
    expect(body).not.toMatch(/\.rounded-full\s*[,{]/);
  });

  it('exposes data hooks on icon-tile and chart tooltip', () => {
    expect(iconTile).toContain('data-radius={radius ?? "default"}');
    expect(chart).toContain('data-slot="chart-tooltip"');
  });
});
