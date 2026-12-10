import crypto from 'crypto';

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashPlatformToken(token: string): string {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

export function tokensMatch(plaintext: string, hash: string | null | undefined): boolean {
  if (!hash) return false;
  const incoming = hashPlatformToken(plaintext);
  const a = Buffer.from(incoming, 'hex');
  const b = Buffer.from(String(hash), 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function generateRootPassword(): string {
  return `${crypto.randomBytes(18).toString('base64url')}Aa1!`;
}
