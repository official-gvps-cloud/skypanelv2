import { describe, expect, it } from 'vitest';
import {
  FIRSTBOOT_LOG_PATH,
  HOST_LOG_DOWNLOAD_TAIL,
  HOST_LOG_SOURCES,
  clampHostLogTail,
  hostLogCommand,
  hostLogDownloadCommand,
  hostLogSourcesFor,
  parseHostLogSource,
} from '../../api/lib/platformHostLogs.js';

describe('parseHostLogSource', () => {
  it('accepts the four allowlisted sources', () => {
    expect(parseHostLogSource('agent')).toBe('agent');
    expect(parseHostLogSource('caddy')).toBe('caddy');
    expect(parseHostLogSource('docker')).toBe('docker');
    expect(parseHostLogSource('firstboot')).toBe('firstboot');
  });

  it('accepts the merged all view (expanded agent-side, never a unit)', () => {
    expect(parseHostLogSource('all')).toBe('all');
    expect(hostLogSourcesFor('all')).toEqual(HOST_LOG_SOURCES);
    expect(hostLogSourcesFor('caddy')).toEqual(['caddy']);
  });

  it('rejects unknown units, paths, and non-strings', () => {
    expect(parseHostLogSource('sshd')).toBeNull();
    expect(parseHostLogSource('/etc/passwd')).toBeNull();
    expect(parseHostLogSource('agent; reboot')).toBeNull();
    expect(parseHostLogSource('')).toBeNull();
    expect(parseHostLogSource(undefined)).toBeNull();
  });
});

describe('hostLogCommand', () => {
  it('uses journalctl with ISO timestamps for agent, caddy, and docker', () => {
    expect(hostLogCommand('agent', 50, false)).toEqual({
      cmd: 'journalctl',
      args: ['-u', 'gvpscloud-agent', '-u', 'skypanel-agent', '-n', '50', '--no-pager', '-o', 'short-iso'],
    });
    expect(hostLogCommand('caddy', 100, true).args).toEqual([
      '-u', 'caddy', '-n', '100', '--no-pager', '-o', 'short-iso', '-f',
    ]);
    expect(hostLogCommand('docker', 25, false).args[1]).toBe('docker');
  });

  it('tails the first-boot file and never a customer path', () => {
    expect(hostLogCommand('firstboot', 25, false)).toEqual({
      cmd: 'tail',
      args: ['-n', '25', FIRSTBOOT_LOG_PATH],
    });
    expect(hostLogCommand('firstboot', 25, true).args).toEqual([
      '-F', '-n', '25', FIRSTBOOT_LOG_PATH,
    ]);
  });

  it('rejects unknown sources — and the merged pseudo-source — instead of interpolating them', () => {
    expect(() => hostLogCommand('sshd', 25, false)).toThrow('Unknown host log source');
    expect(() => hostLogCommand('/var/log/auth.log', 25, true)).toThrow('Unknown host log source');
    expect(() => hostLogCommand('all', 25, true)).toThrow('Unknown host log source');
  });

  it('clamps tail to 1..1000 with a 25 default', () => {
    expect(clampHostLogTail(undefined)).toBe(25);
    expect(clampHostLogTail(0)).toBe(25);
    expect(clampHostLogTail(-5)).toBe(25);
    expect(clampHostLogTail(50.9)).toBe(50);
    expect(clampHostLogTail(5000)).toBe(1000);
    expect(hostLogCommand('agent', 5000, false).args).toContain('1000');
  });
});

describe('hostLogDownloadCommand', () => {
  it('fetches the deep download tail without following', () => {
    const cmd = hostLogDownloadCommand('caddy');
    expect(cmd.cmd).toBe('journalctl');
    expect(cmd.args).toEqual(['-u', 'caddy', '-n', String(HOST_LOG_DOWNLOAD_TAIL), '--no-pager', '-o', 'short-iso']);
    expect(cmd.args).not.toContain('-f');
  });

  it('covers the agent rename fallback unit', () => {
    expect(hostLogDownloadCommand('agent').args).toContain('skypanel-agent');
  });

  it('tails the first-boot file for downloads too', () => {
    expect(hostLogDownloadCommand('firstboot')).toEqual({
      cmd: 'tail',
      args: ['-n', String(HOST_LOG_DOWNLOAD_TAIL), FIRSTBOOT_LOG_PATH],
    });
  });

  it('rejects the merged pseudo-source and unknown sources', () => {
    expect(() => hostLogDownloadCommand('all')).toThrow('Unknown host log source');
    expect(() => hostLogDownloadCommand('nginx')).toThrow('Unknown host log source');
  });
});
