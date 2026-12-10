import { describe, expect, it } from 'vitest';
import { CHANGELOG_SYSTEM_PROMPT } from '../../api/services/changelogService.js';

describe('CHANGELOG_SYSTEM_PROMPT', () => {
  it('frames SkyPanel as hosted, not customer self-host', () => {
    const prompt = CHANGELOG_SYSTEM_PROMPT.toLowerCase();
    expect(prompt).toMatch(/hosted/);
    expect(prompt).toMatch(/do not install|do not.*self-host|not install/i);
    expect(prompt).toMatch(/docker/);
    expect(prompt).toMatch(/never imply customers can install|never invent product features/i);
  });
});
