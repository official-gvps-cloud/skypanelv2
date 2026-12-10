import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { stackScriptUpdateBody } from '../../api/services/linodeService.js';

describe('stackScriptUpdateBody', () => {
  it('omits user_defined_fields from PUT payloads', () => {
    const body = stackScriptUpdateBody({
      label: 'GVPS App Platform Agent',
      script: '# <UDF name="PANEL_URL" label="Panel" />\ntrue',
      images: ['linode/ubuntu24.04'],
      is_public: false,
      user_defined_fields: [
        { name: 'PANEL_URL', label: 'Panel URL' },
      ],
    });
    expect(body).not.toHaveProperty('user_defined_fields');
    expect(body.label).toBe('GVPS App Platform Agent');
    expect(body.images).toEqual(['linode/ubuntu24.04']);
  });

  it('findStackScriptByLabel searches only owned scripts', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/linodeService.ts'),
      'utf8',
    );
    expect(src).toMatch(/async findStackScriptByLabel[\s\S]*getLinodeStackScripts\(\{\s*mineOnly:\s*true\s*\}\)/);
    expect(src).toMatch(/async getStackScript[\s\S]*mine:\s*stackscript\.mine === true/);
  });
});
