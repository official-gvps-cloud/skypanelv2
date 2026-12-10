import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const PRINTABLE_ASCII = /^[\t\n\r\x20-\x7e]*$/;

describe('agent/stackscript.sh', () => {
  const script = fs.readFileSync(
    path.join(process.cwd(), 'agent/stackscript.sh'),
    'utf8',
  );

  it('is printable ASCII (Linode StackScript bodies reject Unicode punctuation)', () => {
    expect(script.length).toBeGreaterThan(0);
    expect(script).toMatch(PRINTABLE_ASCII);
  });

  it('waits for cloud-init and the dpkg lock before apt', () => {
    expect(script).toContain('cloud-init status --wait');
    expect(script).toContain('DPkg::Lock::Timeout=600');
  });

  it('does not install Nixpacks', () => {
    expect(script).not.toContain('nixpacks.com');
  });

  it('does not abort when the sshd drop-in grep finds nothing', () => {
    expect(script).toMatch(
      /sshd_config\.d\/\*\.conf[\s\S]*\|\s*xargs -r sed[\s\S]*\|\| true/,
    );
  });
});

describe('platformProvisionService create payload', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'api/services/platformProvisionService.ts'),
    'utf8',
  );

  it('does not send metadata.user_data (it replaces the StackScript on Ubuntu 24.04)', () => {
    expect(source).not.toMatch(/metadata:\s*\{\s*user_data/);
    expect(source).toContain('stackscript_data');
  });

  it('updates the existing owned StackScript and never mints a second one', () => {
    expect(source).toContain('updateStackScript');
    expect(source).not.toMatch(/createStackScript/);
    expect(source).not.toMatch(/existing\.mine !== true/);
  });

  it('persists provider_instance_id immediately after Linode create', () => {
    const createIdx = source.indexOf('createLinodeInstance');
    const persistIdx = source.indexOf('SET provider_instance_id');
    expect(createIdx).toBeGreaterThan(0);
    expect(persistIdx).toBeGreaterThan(createIdx);
    expect(source).toContain('cancelled-during-provision');
    expect(source).toContain('loadProvisionServer');
  });
});

describe('platform job claim and store list', () => {
  it('skips TLS checks that are not due yet', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformJobs.ts'),
      'utf8',
    );
    expect(source).toContain("payload->>'notBefore'");
  });

  it('lazy-seeds the built-in catalog when the store list is empty', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformStoreService.ts'),
      'utf8',
    );
    expect(source).toMatch(/listStoreTemplates[\s\S]*rows\.length === 0[\s\S]*seedBuiltinTemplates/);
  });

  it('updates the StackScript before debiting the platform wallet', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/servers.ts'),
      'utf8',
    );
    expect(source.indexOf('upsertAppPlatformStackScript()')).toBeGreaterThan(0);
    expect(source.indexOf('upsertAppPlatformStackScript()')).toBeLessThan(source.indexOf('purchaseServer'));
  });
});

describe('agent app.exec PTY', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'agent/src/index.ts'),
    'utf8',
  );

  it('allocates a PTY and falls back through sh/bash/ash', () => {
    const startExec = source.slice(source.indexOf('function startExec'), source.indexOf('function resizeExec'));
    expect(startExec).toContain("spawn('script', ['-qefc', inner, '/dev/null']");
    expect(startExec).toContain('docker compose exec -it');
    expect(startExec).not.toMatch(/docker compose exec -T/);
    expect(startExec).toContain('This app image has no shell.');
    expect(source).toContain("if (msg.type === 'exec.resize') return resizeExec(msg);");
  });
});
