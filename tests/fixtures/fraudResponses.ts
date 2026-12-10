/**
 * Mocked FraudLabsPro + helpers for unit tests.
 *
 * These factories build the JSON shape returned by FraudLabsPro's v2
 * /order/screen endpoint so tests don't need the real API.
 */

export function flpApproveRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '20260621-APPROVE',
    fraudlabspro_score: '10',
    isVpn: 'N',
    isProxy: 'N',
    isTor: 'N',
    email_domain_blacklist: 'N',
    email_blacklist: 'N',
    ...overrides,
  };
}

export function flpVpnRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '20260621-VPN',
    fraudlabspro_score: '30',
    isVpn: 'Y',
    isProxy: 'N',
    isTor: 'N',
    email_domain_blacklist: 'N',
    email_blacklist: 'N',
    ...overrides,
  };
}

export function flpProxyRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return flpVpnRaw({
    id: '20260621-PROXY',
    isVpn: 'N',
    isProxy: 'Y',
    ...overrides,
  });
}

export function flpTorRaw(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return flpVpnRaw({
    id: '20260621-TOR',
    isVpn: 'N',
    isProxy: 'N',
    isTor: 'Y',
    ...overrides,
  });
}

export function flpHighScoreRaw(score = 95, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return flpApproveRaw({
    id: '20260621-HIGH',
    fraudlabspro_score: String(score),
    ...overrides,
  });
}

/**
 * Build a fetch mock that returns the supplied JSON body for any POST to the
 * screen endpoint. Captures the request body so tests can assert on it.
 */
export function makeFetchMock(
  responseBody: Record<string, unknown>,
  opts: { ok?: boolean; status?: number; feedbackOk?: boolean } = {},
): typeof fetch & { lastBody: any; lastUrl: string; feedbackCalls: any[] } {
  const feedbackCalls: any[] = [];
  let lastBody: any = undefined;
  let lastUrl = '';
  const ok = opts.ok ?? true;
  const status = opts.status ?? 200;
  const feedbackOk = opts.feedbackOk ?? true;

  const stub: any = async (input: any, init?: any) => {
    lastUrl = typeof input === 'string' ? input : input?.url ?? '';
    if (init?.body) {
      try {
        lastBody = JSON.parse(init.body);
      } catch {
        lastBody = init.body;
      }
    }
    // Feedback endpoint returns its own ok status.
    const isFeedback = lastUrl.includes('/v2/order/feedback');
    return {
      ok: isFeedback ? feedbackOk : ok,
      status: isFeedback ? (feedbackOk ? 200 : 400) : status,
      json: async () => (isFeedback ? { fraudlabspro_id: 'feedback-ack' } : responseBody),
    } as any;
  };
  stub.lastBody = undefined;
  stub.feedbackCalls = feedbackCalls;
  // Expose captured values via getters so they're always live.
  Object.defineProperty(stub, 'lastBody', { get: () => lastBody });
  Object.defineProperty(stub, 'lastUrl', { get: () => lastUrl });
  return stub as typeof fetch & { lastBody: any; lastUrl: string; feedbackCalls: any[] };
}

/**
 * Stub for the `api/lib/database.js` query() helper so recordCheck / fraud
 * service writes don't hit a real DB. Returns an empty result.
 */
export function makeDbQueryStub() {
  const calls: any[] = [];
  const stub = async (text: string, params?: any[]) => {
    calls.push({ text, params });
    return { rows: [] };
  };
  return { stub, calls };
}
