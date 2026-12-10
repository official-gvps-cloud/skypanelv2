/**
 * Local email quality gates for public mail-triggering endpoints.
 *
 * Defense-in-depth beyond FraudLabsPro: reject known junk/fake domains and
 * require resolvable MX (or A/AAAA fallback) before register / contact sends.
 */
import { promises as dns } from 'dns';

export class EmailQualityError extends Error {
  code: 'email_domain_denied' | 'email_domain_unresolvable' | 'email_invalid';

  constructor(
    message: string,
    code: EmailQualityError['code'] = 'email_invalid',
  ) {
    super(message);
    this.name = 'EmailQualityError';
    this.code = code;
  }
}

/**
 * Exact hostnames that must never receive transactional/verification mail.
 * Includes throwaway-style hosts and non-mailable placeholders like
 * development.com (seen in the register → SMTP abuse probe).
 */
const DENIED_DOMAINS = new Set([
  'development.com',
  'example.com',
  'example.org',
  'example.net',
  'example.edu',
  'test.com',
  'localhost',
  'localdomain',
  'invalid',
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'tempmail.com',
  'temp-mail.org',
  'throwaway.email',
  'yopmail.com',
  'trashmail.com',
  'discard.email',
  '10minutemail.com',
  'fakeinbox.com',
  'getnada.com',
  'mailnesia.com',
]);

/** Second-level suffixes commonly used by disposable providers. */
const DENIED_SUFFIXES = [
  '.tk',
  '.ml',
  '.ga',
  '.cf',
  '.gq',
  '.onion',
];

export function extractEmailDomain(email: string): string | null {
  if (!email || typeof email !== 'string') return null;
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return null;
  const domain = trimmed.slice(at + 1).replace(/\.$/, '');
  if (!domain || domain.includes(' ') || !domain.includes('.')) return null;
  return domain;
}

export function isDeniedEmailDomain(domain: string): boolean {
  const host = domain.trim().toLowerCase().replace(/\.$/, '');
  if (!host) return true;
  if (DENIED_DOMAINS.has(host)) return true;
  // Also match subdomains of denied hosts (e.g. mail.development.com)
  for (const denied of DENIED_DOMAINS) {
    if (host.endsWith(`.${denied}`)) return true;
  }
  return DENIED_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/**
 * True when the domain has at least one MX record, or (fallback) an A/AAAA
 * record that some MTAs still accept as an implicit MX.
 */
export async function domainHasMailExchange(domain: string): Promise<boolean> {
  try {
    const mx = await dns.resolveMx(domain);
    if (Array.isArray(mx) && mx.length > 0) return true;
  } catch {
    // fall through to A/AAAA
  }

  try {
    const a = await dns.resolve4(domain);
    if (Array.isArray(a) && a.length > 0) return true;
  } catch {
    // continue
  }

  try {
    const aaaa = await dns.resolve6(domain);
    if (Array.isArray(aaaa) && aaaa.length > 0) return true;
  } catch {
    // continue
  }

  return false;
}

export interface AssertEmailQualityOptions {
  /** When true (register/contact), DNS failure rejects. */
  requireMx: boolean;
}

/**
 * Validate format, denylist, and optionally MX before sending mail or creating
 * an account. Throws {@link EmailQualityError} on failure.
 */
export async function assertEmailQuality(
  email: string,
  options: AssertEmailQualityOptions,
): Promise<{ domain: string }> {
  const domain = extractEmailDomain(email);
  if (!domain) {
    throw new EmailQualityError('Invalid email address', 'email_invalid');
  }

  if (isDeniedEmailDomain(domain)) {
    throw new EmailQualityError(
      'This email domain is not allowed',
      'email_domain_denied',
    );
  }

  if (options.requireMx) {
    const ok = await domainHasMailExchange(domain);
    if (!ok) {
      throw new EmailQualityError(
        'This email domain cannot receive mail',
        'email_domain_unresolvable',
      );
    }
  }

  return { domain };
}

/**
 * Soft check for anti-enumeration paths (forgot / resend): returns false
 * instead of throwing when the address should not trigger outbound mail.
 */
export async function shouldSendAuthEmail(email: string): Promise<boolean> {
  try {
    await assertEmailQuality(email, { requireMx: true });
    return true;
  } catch {
    return false;
  }
}
