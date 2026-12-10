/**
 * Unit tests for rejectApiKeyComputeMutations.
 *
 * The gate makes Linode-backed compute (VPS + App Platform servers, volumes,
 * disks, firewalls, reserved IPs) read-only for sk_live_* API keys: every
 * non-GET under the compute prefixes returns 403 API_KEY_COMPUTE_MUTATION_DENIED.
 * Dashboard cookie/JWT sessions (no req.user.isApiKey) pass through untouched,
 * and non-compute surfaces (hosting, billing, ssh-keys, ...) stay scriptable.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { rejectApiKeyComputeMutations } from '../../api/routes/apiKeys/middleware.js';

interface ResFake {
  statusCode: number;
  body: Record<string, unknown> | undefined;
  status(code: number): ResFake;
  json(payload: Record<string, unknown>): ResFake;
}

function makeRes(): ResFake {
  const res: ResFake = {
    statusCode: 0,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function runGate(method: string, url: string, isApiKey: boolean) {
  const req = {
    method,
    originalUrl: url,
    url,
    path: url,
    user: isApiKey
      ? { id: 'u1', email: 'key@example.com', role: 'user', isApiKey: true }
      : { id: 'u1', email: 'user@example.com', role: 'user' },
  } as unknown as Request;
  const res = makeRes() as unknown as Response;
  const next = vi.fn();
  rejectApiKeyComputeMutations(req, res, next);
  return { res: res as unknown as ResFake, next };
}

describe('rejectApiKeyComputeMutations', () => {
  const deniedCases: Array<[string, string]> = [
    // VPS
    ['POST', '/api/vps'],
    ['POST', '/api/vps/123/resize'],
    ['POST', '/api/vps/123/rebuild'],
    ['POST', '/api/vps/123/boot'],
    ['POST', '/api/vps/123/shutdown'],
    ['POST', '/api/vps/123/reboot'],
    ['DELETE', '/api/vps/123'],
    ['PUT', '/api/vps/123/hostname'],
    ['POST', '/api/vps/123/volumes'],
    ['POST', '/api/vps/123/volumes/attach'],
    ['POST', '/api/vps/123/disks'],
    ['POST', '/api/vps/123/backups/enable'],
    ['POST', '/api/vps/123/rescue'],
    // App Platform (also Linode-backed)
    ['POST', '/api/platform/servers'],
    ['POST', '/api/platform/servers/45/resize'],
    ['POST', '/api/platform/servers/45/cancel'],
    ['POST', '/api/platform/servers/45/boot'],
    ['POST', '/api/platform/servers/45/volumes'],
    ['POST', '/api/platform/store/nginx/install'],
    ['POST', '/api/platform/servers/45/reinstall-agent'],
    // Reserved IPs
    ['POST', '/api/reserved-ips'],
    ['DELETE', '/api/reserved-ips/rip-1'],
    // Org-level firewalls
    ['POST', '/api/firewalls'],
    ['PUT', '/api/firewalls/fw-1'],
    ['POST', '/api/firewalls/fw-1/rules'],
  ];

  it.each(deniedCases)('API key %s %s -> 403 API_KEY_COMPUTE_MUTATION_DENIED', (method, url) => {
    const { res, next } = runGate(method, url, true);
    expect(res.statusCode).toBe(403);
    expect(res.body?.code).toBe('API_KEY_COMPUTE_MUTATION_DENIED');
    expect(res.body?.success).toBe(false);
    expect(String(res.body?.error)).toMatch(/dashboard/i);
    expect(next).not.toHaveBeenCalled();
  });

  it('lets API keys read compute resources (GET)', () => {
    for (const url of ['/api/vps', '/api/vps/123', '/api/platform/servers', '/api/firewalls']) {
      const { res, next } = runGate('GET', url, true);
      expect(res.statusCode).toBe(0);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it('lets API keys through HEAD and OPTIONS', () => {
    for (const method of ['HEAD', 'OPTIONS']) {
      const { res, next } = runGate(method, '/api/vps/123/boot', true);
      expect(res.statusCode).toBe(0);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it('passes dashboard (cookie/JWT) sessions through untouched', () => {
    for (const [method, url] of [
      ['POST', '/api/vps'],
      ['POST', '/api/vps/123/boot'],
      ['DELETE', '/api/vps/123'],
      ['POST', '/api/platform/servers'],
    ] as Array<[string, string]>) {
      const { res, next } = runGate(method, url, false);
      expect(res.statusCode).toBe(0);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it('keeps non-compute surfaces fully scriptable for API keys', () => {
    for (const [method, url] of [
      ['POST', '/api/hosting/sites'],
      ['DELETE', '/api/hosting/sites/site-1'],
      ['POST', '/api/ssh-keys'],
      ['POST', '/api/egress/credits/purchase/wallet'],
      ['POST', '/api/support'],
      ['POST', '/api/api-keys'],
      ['PUT', '/api/notes/n1'],
    ] as Array<[string, string]>) {
      const { res, next } = runGate(method, url, true);
      expect(res.statusCode).toBe(0);
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it('does not catch prefix-similar paths outside compute', () => {
    const { res, next } = runGate('POST', '/api/vps-extra/thing', true);
    expect(res.statusCode).toBe(0);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('normalizes paths missing the /api mount prefix', () => {
    const { res, next } = runGate('POST', '/vps/123/boot', true);
    expect(res.statusCode).toBe(403);
    expect(res.body?.code).toBe('API_KEY_COMPUTE_MUTATION_DENIED');
    expect(next).not.toHaveBeenCalled();
  });

  it('strips query strings before matching', () => {
    const { res, next } = runGate('POST', '/api/vps?region=eu-central', true);
    expect(res.statusCode).toBe(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('does not run for unauthenticated requests (other middleware owns those)', () => {
    const req = { method: 'POST', originalUrl: '/api/vps', url: '/api/vps' } as unknown as Request;
    const res = makeRes() as unknown as Response;
    const next = vi.fn();
    rejectApiKeyComputeMutations(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
