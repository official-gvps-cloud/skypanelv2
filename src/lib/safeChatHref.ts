/**
 * Safe same-origin href normalization for assistant chat markdown.
 *
 * Allows:
 * - Relative portal paths: `/pricing`, `/docs/cat/slug`
 * - Absolute http(s) URLs whose origin matches `origin` (rewritten to path + search + hash)
 *
 * Rejects protocol-relative (`//…`), backslash-smuggled authorities, other
 * schemes, and external hosts so chat markdown cannot phish via clickable
 * outbound links.
 */

/**
 * Returns a same-origin path suitable for `<a href>`, or `null` if unsafe.
 *
 * @param href - Raw markdown link target
 * @param origin - Expected origin (e.g. `window.location.origin`); required for absolute URLs
 */
export function normalizeSafeChatHref(
  href: string | undefined | null,
  origin?: string | null,
): string | null {
  if (href == null) return null;
  const trimmed = href.trim();
  if (!trimmed) return null;

  // Browsers normalize backslashes in special URLs, so /\\host can become an
  // external authority instead of staying on the current origin.
  if (trimmed.includes("\\")) return null;

  // Relative portal path only (not protocol-relative //host).
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    if (trimmed.includes('://')) return null;
    return trimmed;
  }

  // Absolute http(s) same-origin → rewrite to path+search+hash.
  if (/^https?:\/\//i.test(trimmed)) {
    const base = (origin ?? '').trim();
    if (!base) return null;
    try {
      const url = new URL(trimmed);
      const expected = new URL(base);
      if (url.origin !== expected.origin) return null;
      return `${url.pathname}${url.search}${url.hash}` || '/';
    } catch {
      return null;
    }
  }

  return null;
}
