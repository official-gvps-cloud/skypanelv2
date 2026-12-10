/**
 * Shared redaction for App Platform agent output (deploy logs, compose
 * tails, job results). GitHub tokens and credential-bearing URLs must never
 * reach the database or the browser.
 */

export const PLATFORM_DEPLOY_LOG_MAX_CHARS = 512 * 1024;

export function redactPlatformLog(text: unknown): string {
  return String(text || '')
    .replace(/ghp_[A-Za-z0-9_]+/g, '[redacted]')
    .replace(/ghs_[A-Za-z0-9_]+/g, '[redacted]')
    .replace(/gho_[A-Za-z0-9_]+/g, '[redacted]')
    .replace(/github_pat_[A-Za-z0-9_]+/g, '[redacted]')
    .replace(/x-access-token:[^@\s]+/g, 'x-access-token:[redacted]')
    .replace(/:\/\/[^/\s:@]+:[^/\s@]+@/g, '://[redacted]@');
}

export function capPlatformLog(text: string, max = PLATFORM_DEPLOY_LOG_MAX_CHARS): string {
  if (text.length <= max) return text;
  return text.slice(text.length - max);
}
