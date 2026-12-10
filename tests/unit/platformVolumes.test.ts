import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ValidationFailure } from '../../api/services/volumeHelpers.js';

describe('App Platform volumes', () => {
  it('attaches through the hidden vps_instance_id and platform_servers.region', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/volumes.ts'),
      'utf8',
    );
    expect(src).toMatch(/vps_instance_id/);
    expect(src).toMatch(/region: ctx\.server\.region/);
    expect(src).toMatch(/vpsId: ctx\.server\.vps_instance_id/);
    expect(src).toMatch(/platform_manage/);
    expect(src).not.toMatch(/vps_manage/);
  });

  it('rejects a region mismatch with ValidationFailure', async () => {
    const { attachVolume } = await import('../../api/services/volumeHelpers.js');
    await expect(
      attachVolume(
        {
          id: 'vol-1',
          organization_id: 'org-1',
          vps_id: null,
          provider_volume_id: '9',
          label: 'disk',
          region: 'us-east',
          size_gb: 10,
          storage_type: null,
          status: 'active',
          filesystem_path: null,
          encryption: null,
          encryption_enabled: false,
          hourly_price: 0.01,
          last_billed_at: null,
          created_at: new Date(),
          updated_at: new Date(),
        },
        { id: 'vps-1', provider_instance_id: 1, region: 'eu-west' },
        1,
      ),
    ).rejects.toBeInstanceOf(ValidationFailure);
  });

  it('keeps platform_included hidden from VPS volume routes', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/vps/volumes.ts'),
      'utf8',
    );
    expect(src).toMatch(/billingMode', ''\) <> 'platform_included'/);
  });

  it('detaches or nulls volumes before destroying the App Platform Linode', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformBillingService.ts'),
      'utf8',
    );
    const destroy = src.slice(src.indexOf('static async destroyServerRecord'));
    expect(destroy).toMatch(/detachVolume/);
    expect(destroy.indexOf('detachVolume')).toBeLessThan(destroy.indexOf('deleteLinodeInstance'));
    expect(destroy).toMatch(/SET vps_id = NULL/);
  });

  it('persists region on the hidden VPS row at provision', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformProvisionService.ts'),
      'utf8',
    );
    expect(src).toMatch(/region: opts\.region/);
  });
});
