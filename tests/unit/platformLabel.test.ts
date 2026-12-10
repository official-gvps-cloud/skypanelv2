import { describe, expect, it } from 'vitest';
import {
  generatePlatformServerLabel,
  isPlaceholderPlatformLabel,
  PLATFORM_LABEL_PREFIX,
  resolvePlatformServerLabel,
} from '../../api/lib/platformLabel.js';
import { attachAgentConnected, toPublicPlatformServer } from '../../api/lib/platformInstance.js';

describe('platform labels', () => {
  it('treats the old default as a placeholder', () => {
    expect(isPlaceholderPlatformLabel('app-server')).toBe(true);
    expect(isPlaceholderPlatformLabel('gapp-abc')).toBe(false);
  });

  it('generates a unique gapp- name', () => {
    const label = generatePlatformServerLabel(['gapp-existing']);
    expect(label.startsWith(PLATFORM_LABEL_PREFIX)).toBe(true);
    expect(label).not.toBe('app-server');
  });

  it('replaces missing or placeholder client labels', () => {
    expect(resolvePlatformServerLabel('app-server').startsWith(PLATFORM_LABEL_PREFIX)).toBe(true);
    expect(resolvePlatformServerLabel('my-box')).toBe('my-box');
  });
});

describe('toPublicPlatformServer', () => {
  it('omits hidden VPS id and SSH key material', () => {
    const pub = toPublicPlatformServer({
      id: 'srv-1',
      label: 'gapp-one',
      status: 'ready',
      vps_instance_id: 'vps-secret',
      ssh_private_key_enc: 'enc',
      ssh_public_key: 'pub',
      provider_instance_id: '123',
    });
    expect(pub?.id).toBe('srv-1');
    expect(pub?.ssh_ready).toBe(true);
    expect(pub?.provisioned).toBe(true);
    expect(pub).not.toHaveProperty('vps_instance_id');
    expect(pub).not.toHaveProperty('ssh_private_key_enc');
    expect(pub).not.toHaveProperty('provider_instance_id');
    expect(pub).not.toHaveProperty('agent_connected');
  });

  it('attaches live agent_connected outside the sync mapper', () => {
    const pub = attachAgentConnected(
      toPublicPlatformServer({
        id: 'srv-1',
        label: 'gapp-one',
        status: 'ready',
      }),
      true,
    );
    expect(pub?.agent_connected).toBe(true);
    expect(attachAgentConnected(null, true)).toBeNull();
  });
});
