/**
 * Unit tests for same-origin chat markdown href normalization.
 */
import { describe, expect, it } from 'vitest';

import { normalizeSafeChatHref } from '../../src/lib/safeChatHref';

const ORIGIN = 'https://gvps.cloud';

describe('normalizeSafeChatHref', () => {
  it('allows relative portal paths', () => {
    expect(normalizeSafeChatHref('/docs/x', ORIGIN)).toBe('/docs/x');
    expect(normalizeSafeChatHref('/pricing', ORIGIN)).toBe('/pricing');
    expect(normalizeSafeChatHref('/faq?q=1#top', ORIGIN)).toBe('/faq?q=1#top');
  });

  it('rewrites same-origin absolute http(s) URLs to path+search+hash', () => {
    expect(
      normalizeSafeChatHref('https://gvps.cloud/docs/support/ticket', ORIGIN),
    ).toBe('/docs/support/ticket');
    expect(
      normalizeSafeChatHref(
        'https://gvps.cloud/pricing?plan=vps#rates',
        ORIGIN,
      ),
    ).toBe('/pricing?plan=vps#rates');
    expect(normalizeSafeChatHref('https://gvps.cloud/', ORIGIN)).toBe('/');
    // Scheme mismatch is a different origin.
    expect(
      normalizeSafeChatHref('http://gvps.cloud/pricing', ORIGIN),
    ).toBeNull();
  });

  it('rejects external hosts', () => {
    expect(normalizeSafeChatHref('https://evil.com/x', ORIGIN)).toBeNull();
    expect(
      normalizeSafeChatHref('https://evil.com/docs/x', 'https://gvps.cloud'),
    ).toBeNull();
    expect(
      normalizeSafeChatHref('https://gvps.cloud.evil.com/docs', ORIGIN),
    ).toBeNull();
  });

  it('rejects protocol-relative and non-http schemes', () => {
    expect(normalizeSafeChatHref('//evil.com', ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('javascript:alert(1)', ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('data:text/html,hi', ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('mailto:a@b.com', ORIGIN)).toBeNull();
  });

  it('rejects backslash-based external authority smuggling', () => {
    expect(normalizeSafeChatHref('/\\evil.com', ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('/\\\\evil.com/path', ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('https://gvps.cloud/\\evil.com', ORIGIN)).toBeNull();
  });

  it('rejects empty / undefined / paths smuggling schemes', () => {
    expect(normalizeSafeChatHref(undefined, ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref(null, ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('', ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('   ', ORIGIN)).toBeNull();
    expect(normalizeSafeChatHref('/foo://bar', ORIGIN)).toBeNull();
  });

  it('rejects absolute URLs when origin is missing', () => {
    expect(
      normalizeSafeChatHref('https://gvps.cloud/docs/x', undefined),
    ).toBeNull();
    expect(normalizeSafeChatHref('https://gvps.cloud/docs/x', '')).toBeNull();
  });

  it('still allows relative paths without an origin', () => {
    expect(normalizeSafeChatHref('/support', null)).toBe('/support');
  });
});
