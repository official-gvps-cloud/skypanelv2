/**
 * Unit tests for support chat helpers (Z.AI URL, SSE parse, history, knowledge strip).
 */
import { describe, expect, it } from 'vitest';

import {
  buildEscalateTicketPayload,
  buildSystemPrompt,
  enabledPricingPageLinks,
  extractContentDeltaFromSseData,
  normalizeChatHistory,
  resolveZaiChatCompletionsUrl,
} from '../../api/services/supportChatService.js';
import {
  absolutePortalUrl,
  extractSearchTokens,
  formatKnowledgeForPrompt,
  isCheapIntentQuestion,
  isPricingQuestion,
  isReservedIpQuestion,
  stripHtml,
} from '../../api/services/supportKnowledgeService.js';

describe('resolveZaiChatCompletionsUrl', () => {
  it('appends /chat/completions to a paas/v4 base', () => {
    expect(resolveZaiChatCompletionsUrl('https://api.z.ai/api/paas/v4')).toBe(
      'https://api.z.ai/api/paas/v4/chat/completions',
    );
  });

  it('strips trailing slashes before appending', () => {
    expect(resolveZaiChatCompletionsUrl('https://api.z.ai/api/paas/v4/')).toBe(
      'https://api.z.ai/api/paas/v4/chat/completions',
    );
  });

  it('leaves a full chat/completions URL alone', () => {
    expect(
      resolveZaiChatCompletionsUrl(
        'https://api.z.ai/api/paas/v4/chat/completions',
      ),
    ).toBe('https://api.z.ai/api/paas/v4/chat/completions');
  });

  it('falls back when empty', () => {
    expect(resolveZaiChatCompletionsUrl('')).toContain('/chat/completions');
  });
});

describe('extractContentDeltaFromSseData', () => {
  it('returns content deltas and ignores [DONE]', () => {
    expect(extractContentDeltaFromSseData('[DONE]')).toBeNull();
    expect(
      extractContentDeltaFromSseData(
        JSON.stringify({
          choices: [{ delta: { content: 'Hello' }, finish_reason: null }],
        }),
      ),
    ).toBe('Hello');
  });

  it('ignores reasoning_content-only chunks', () => {
    expect(
      extractContentDeltaFromSseData(
        JSON.stringify({
          choices: [
            { delta: { reasoning_content: 'secret thoughts' }, finish_reason: null },
          ],
        }),
      ),
    ).toBeNull();
  });

  it('returns null on malformed JSON', () => {
    expect(extractContentDeltaFromSseData('{not-json')).toBeNull();
  });

  it('throws a generic marker when upstream error payload is present', () => {
    expect(() =>
      extractContentDeltaFromSseData(
        JSON.stringify({ error: { message: 'vendor secret detail' } }),
      ),
    ).toThrow('UPSTREAM_SSE_ERROR');
  });
});

describe('normalizeChatHistory', () => {
  it('drops system roles and empty content', () => {
    const out = normalizeChatHistory([
      { role: 'system', content: 'nope' } as any,
      { role: 'user', content: '  hi  ' },
      { role: 'assistant', content: '' },
      { role: 'assistant', content: 'hello' },
    ]);
    expect(out).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ]);
  });

  it('drops leading assistant turns', () => {
    const out = normalizeChatHistory([
      { role: 'assistant', content: 'orphan' },
      { role: 'user', content: 'question' },
    ]);
    expect(out[0].role).toBe('user');
  });
});

describe('buildEscalateTicketPayload', () => {
  it('builds subject from first user message and includes transcript', () => {
    const payload = buildEscalateTicketPayload([
      { role: 'user', content: 'How do I add a volume?' },
      { role: 'assistant', content: 'See the volumes docs.' },
    ]);
    expect(payload.subject).toBe('How do I add a volume?');
    expect(payload.category).toBe('general');
    expect(payload.message).toContain('Opened from AI support chat');
    expect(payload.message).toContain('Customer: How do I add a volume?');
    expect(payload.message.length).toBeGreaterThanOrEqual(10);
  });
});

describe('pricing intent', () => {
  it('detects pricing and comparison questions including empty-state chips', () => {
    expect(isPricingQuestion('Find the cheapest VPS')).toBe(true);
    expect(isPricingQuestion('What is the cheapest VPS?')).toBe(true);
    expect(isPricingQuestion('How much does hosting cost?')).toBe(true);
    expect(isPricingQuestion('Compare VPS and web hosting')).toBe(true);
    expect(isPricingQuestion('Compare web hosting plans')).toBe(true);
    expect(isPricingQuestion('VPS plan pricing')).toBe(true);
    expect(isPricingQuestion('How do reserved IPs work?')).toBe(true);
    expect(isPricingQuestion('What does a static IP cost?')).toBe(true);
    expect(isPricingQuestion('Do you offer dedicated IPv4?')).toBe(true);
    expect(isPricingQuestion('App Platform pricing')).toBe(true);
    expect(isPricingQuestion('How much is an App Server?')).toBe(true);
    expect(isPricingQuestion('Compare App Platform and VPS plans')).toBe(true);
  });

  it('detects reserved/static/dedicated IP phrasing', () => {
    expect(isReservedIpQuestion('How do reserved IPs work?')).toBe(true);
    expect(isReservedIpQuestion('static IP for my VPS')).toBe(true);
    expect(isReservedIpQuestion('dedicated ipv4 address')).toBe(true);
    expect(isReservedIpQuestion('How do I add funds to my wallet?')).toBe(false);
  });

  it('detects plan follow-up phrasings for card display', () => {
    expect(isPricingQuestion('okay but isnt there any better plans?')).toBe(true);
    expect(isPricingQuestion('what else do you have')).toBe(true);
    expect(isPricingQuestion('anything bigger')).toBe(true);
    expect(isPricingQuestion('any other plans')).toBe(true);
  });

  it('does not classify operational/how-to questions as pricing', () => {
    expect(isPricingQuestion('How do I rotate an SSH key?')).toBe(false);
    expect(isPricingQuestion('How do I add funds to my wallet?')).toBe(false);
    expect(isPricingQuestion('How do I create a VPS?')).toBe(false);
    expect(isPricingQuestion('How do I open a support ticket?')).toBe(false);
    expect(isPricingQuestion('How does hourly billing work?')).toBe(false);
  });

  it('detects cheap-intent language', () => {
    expect(isCheapIntentQuestion('Find the cheapest VPS')).toBe(true);
    expect(isCheapIntentQuestion('What is the cheapest VPS?')).toBe(true);
    expect(isCheapIntentQuestion('lowest cost hosting')).toBe(true);
    expect(isCheapIntentQuestion('How does hourly billing work?')).toBe(false);
  });
});

describe('prompt grounding (plan roster closed-set)', () => {
  const SAMPLE_ROSTER =
    'VPS (hourly): KVM Mini — $0.007123/hr\nHosting (monthly): Mini Hosting — $6.99/mo; Medium Hosting — $12.99/mo';

  /** Real incident transcript turns — roster must appear even when intent is false. */
  const INCIDENT_TURNS = [
    'whats the best hosting plan you offer for price?',
    'yeah thats good but i need to be able to actually host a website not openclaw openclaw isnt for websites... thats a service.',
    'okay but isnt there any better plans?',
    'NeonFang where the fucks that coming from? thats not part of gvps.cloud services or their docs?',
    'so fucked up you have access to the pricing and plans but yet your sitting there smoking crack mkaing shit up...',
  ];

  it('injects roster and closed-set rules on every incident turn', () => {
    for (const turn of INCIDENT_TURNS) {
      const prompt = buildSystemPrompt(
        'No matching knowledge.',
        isPricingQuestion(turn)
          ? 'Detailed pricing features…'
          : 'No detailed pricing features block for this turn (not a pricing query). Use the Official plan roster above for plan names and prices.',
        false,
        'https://gvps.cloud',
        { rosterBlock: SAMPLE_ROSTER },
      );

      expect(prompt).toContain('Official plan roster');
      expect(prompt).toContain(SAMPLE_ROSTER);
      expect(prompt).toContain('complete and exhaustive list of every plan sold');
      expect(prompt).toContain('Never invent a reserved-IP price');
      expect(prompt).toContain('[/reserved-ips](/reserved-ips)');
      expect(prompt).toContain('[/docs/vps-guide/reserved-ips](/docs/vps-guide/reserved-ips)');
      expect(prompt).toContain('Never state a plan name, price, spec, or feature that is not in the roster');
      expect(prompt).toContain('that was an error: correct it explicitly');
      expect(prompt).not.toContain('No live pricing context was loaded for this question');
      expect(prompt).not.toContain('NeonFang');
      expect(prompt).not.toContain('GhostClaw');
    }
  });

  it('fails closed when roster is unavailable', () => {
    const prompt = buildSystemPrompt(
      'No matching knowledge.',
      'Live pricing catalog unavailable; do not invent prices.',
      false,
      'https://gvps.cloud',
      {
        rosterBlock:
          'Live plan roster unavailable. Do not invent or name any plan, price, or product. Link the customer to the pricing pages only.',
      },
    );
    expect(prompt).toContain('Do not invent or name any plan');
    expect(prompt).toContain('complete and exhaustive list of every plan sold');
  });
});

describe('stripHtml / extractSearchTokens / formatKnowledgeForPrompt', () => {
  it('strips tags and entities', () => {
    expect(stripHtml('<p>Hello&nbsp;<b>world</b></p>')).toBe('Hello world');
  });

  it('extracts tokens of length >= 3', () => {
    expect(extractSearchTokens('How do I resize a VPS?')).toEqual(
      expect.arrayContaining(['how', 'resize', 'vps']),
    );
    expect(extractSearchTokens('a to')).toEqual([]);
  });

  it('formats empty and non-empty knowledge blocks', () => {
    expect(formatKnowledgeForPrompt([])).toMatch(/No matching/i);
    expect(
      formatKnowledgeForPrompt(
        [
          {
            type: 'docs',
            title: 'Volumes',
            url: '/docs/storage/volumes',
            snippet: 'Attach a volume…',
          },
        ],
        'https://example.com',
      ),
    ).toContain('https://example.com/docs/storage/volumes');
  });

  it('absolutePortalUrl joins CLIENT_URL base with portal paths', () => {
    expect(absolutePortalUrl('/docs/a/b', 'https://example.com')).toBe(
      'https://example.com/docs/a/b',
    );
    expect(absolutePortalUrl('faq', 'https://example.com/')).toBe(
      'https://example.com/faq',
    );
    expect(absolutePortalUrl('/about', 'https://gvps.cloud')).toBe(
      'https://gvps.cloud/about',
    );
  });

  it('formatKnowledgeForPrompt uses Path: + Link: absolute URLs, not URL: placeholders', () => {
    const block = formatKnowledgeForPrompt(
      [
        {
          type: 'faq',
          title: 'What is billing?',
          url: '/faq',
          snippet: 'Hourly wallet…',
        },
      ],
      'https://example.com',
    );
    expect(block).toContain('Path: /faq');
    expect(block).toContain('Link: https://example.com/faq');
    expect(block).not.toMatch(/^URL:/m);
    expect(block).not.toContain('**URL**');
  });

  it('buildSystemPrompt prefers relative portal markdown links', () => {
    const prompt = buildSystemPrompt(
      'No matching knowledge.',
      'No detailed pricing.',
      false,
      'https://gvps.cloud',
      { rosterBlock: 'VPS: Mini' },
    );
    expect(prompt).toContain('prefer relative portal paths');
    expect(prompt).toContain('[title](/docs/...)');
    expect(prompt).toContain('[/pricing](/pricing)');
    expect(prompt).toContain('[/reserved-ips](/reserved-ips)');
    expect(prompt).toContain('Never invent a reserved-IP price');
    expect(prompt).not.toContain('Never emit relative-only paths');
  });
});

describe('buildSystemPrompt product visibility gating', () => {
  const KNOWLEDGE = 'No matching knowledge.';
  const PRICING = 'No detailed pricing.';

  it('omits VPS and App Platform lines when both products are disabled', () => {
    const prompt = buildSystemPrompt(
      KNOWLEDGE,
      PRICING,
      false,
      'https://gvps.cloud',
      {
        rosterBlock: 'Hosting (monthly): Mini Hosting — $6.99/mo',
        productVisibility: { vps: false, hosting: true, appPlatform: false },
      },
    );

    expect(prompt).toContain('Products currently offered: web hosting.');
    expect(prompt).toContain(
      'VPS and App Platform are not currently offered',
    );
    expect(prompt).not.toContain('Reserved public IPv4 addresses');
    expect(prompt).not.toContain('VPS prices are shown as hourly');
    expect(prompt).not.toContain('App Platform is monthly prepaid');
    expect(prompt).not.toContain('[/pricing](/pricing)');
    expect(prompt).not.toContain('[/platform](/platform)');
    expect(prompt).not.toContain('[/reserved-ips](/reserved-ips)');
    expect(prompt).toContain('[/web-hosting](/web-hosting)');
    expect(prompt).not.toContain('GET /api/pricing/vps');
    expect(prompt).not.toContain('GET /api/pricing/platform');
    expect(prompt).toContain('GET /api/pricing/hosting');
    // Navigation line must not name a disabled product
    expect(prompt).not.toContain('billing, VPS,');
  });

  it('uses singular grammar when only one product is disabled', () => {
    const prompt = buildSystemPrompt(
      KNOWLEDGE,
      PRICING,
      false,
      'https://gvps.cloud',
      {
        rosterBlock: 'VPS: Mini',
        productVisibility: { vps: true, hosting: true, appPlatform: false },
      },
    );

    expect(prompt).toContain(
      'Products currently offered: VPS and web hosting.',
    );
    expect(prompt).toContain('App Platform is not currently offered');
    expect(prompt).toContain('it is not currently available');
    expect(prompt).not.toContain('[/platform](/platform)');
    expect(prompt).not.toContain('App Platform is monthly prepaid');
  });

  it('keeps every product line when all products are enabled', () => {
    const prompt = buildSystemPrompt(
      KNOWLEDGE,
      PRICING,
      false,
      'https://gvps.cloud',
      {
        rosterBlock: 'VPS: Mini',
        productVisibility: { vps: true, hosting: true, appPlatform: true },
      },
    );

    expect(prompt).not.toContain('not currently offered');
    expect(prompt).toContain('VPS prices are shown as hourly');
    expect(prompt).toContain('App Platform is monthly prepaid');
    expect(prompt).toContain('Reserved public IPv4 addresses');
    expect(prompt).toContain('Link pricing answers to [/pricing](/pricing), [/web-hosting](/web-hosting), and [/platform](/platform)');
  });

  it('scopes backup billing per product — hosting backups are included', () => {
    const hostingOnly = buildSystemPrompt(
      KNOWLEDGE,
      PRICING,
      false,
      'https://gvps.cloud',
      {
        rosterBlock: 'Hosting (monthly): Bronze — $1.49/mo',
        productVisibility: { vps: false, hosting: true, appPlatform: false },
      },
    );
    expect(hostingOnly).toContain(
      'web hosting backups are included in the plan price',
    );
    expect(hostingOnly).toContain('never claim a separate backup charge for hosting');
    expect(hostingOnly).not.toContain('optional add-on charged separately');

    const allProducts = buildSystemPrompt(
      KNOWLEDGE,
      PRICING,
      false,
      'https://gvps.cloud',
      {
        rosterBlock: 'VPS: Mini',
        productVisibility: { vps: true, hosting: true, appPlatform: true },
      },
    );
    expect(allProducts).toContain(
      'VPS and App Platform backups are an optional add-on charged separately from the plan price',
    );
    expect(allProducts).toContain(
      'web hosting backups are included in the plan price',
    );
  });

  it('falls back to a generic cheapest-plan nudge when VPS is disabled', () => {
    const prompt = buildSystemPrompt(
      KNOWLEDGE,
      PRICING,
      false,
      'https://gvps.cloud',
      {
        rosterBlock: 'Hosting (monthly): Mini Hosting — $6.99/mo',
        cheapIntent: true,
        productVisibility: { vps: false, hosting: true, appPlatform: true },
      },
    );

    expect(prompt).toContain(
      'single cheapest plan from the Official pricing block',
    );
    expect(prompt).not.toContain('cheapest VPS');
  });

  it('enabledPricingPageLinks lists only enabled product pages', () => {
    expect(
      enabledPricingPageLinks('https://gvps.cloud', {
        vps: true,
        hosting: true,
        appPlatform: true,
      }),
    ).toBe(
      'https://gvps.cloud/pricing, https://gvps.cloud/web-hosting, https://gvps.cloud/platform',
    );
    expect(
      enabledPricingPageLinks('https://gvps.cloud', {
        vps: false,
        hosting: true,
        appPlatform: false,
      }),
    ).toBe('https://gvps.cloud/web-hosting');
    // Nothing enabled — generic pricing page fallback
    expect(
      enabledPricingPageLinks('https://gvps.cloud', {
        vps: false,
        hosting: false,
        appPlatform: false,
      }),
    ).toBe('https://gvps.cloud/pricing');
  });
});

