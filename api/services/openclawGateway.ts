import crypto from 'node:crypto';
import tls from 'node:tls';
import { WebSocket, type ClientOptions } from 'ws';
import { config } from '../config/index.js';
import { EnhanceService } from './enhanceService.js';

/**
 * OpenClaw Gateway WebSocket client (protocol v4).
 *
 * Implements the documented handshake (docs.openclaw.ai/gateway/protocol):
 *   1. Server emits {type:"event", event:"connect.challenge", payload:{nonce}}.
 *   2. Client sends {type:"req", id, method:"connect", params:{minProtocol:4,
 *      maxProtocol:4, client, role:"operator", scopes, auth:{token}, device}}.
 *      `device` carries an Ed25519 identity signing the challenge nonce
 *      (payload v3 from packages/gateway-client/src/device-auth.ts).
 *   3. Server replies {type:"res", ok:true, payload:{type:"hello-ok", ...}}.
 *
 * client.id / client.mode are CLOSED enums on the gateway
 * (packages/gateway-protocol/src/client-info.ts) — we connect as the "cli"
 * client in "cli" mode: browser-shaped clients (webchat/ui modes) are
 * origin-gated against gateway.controlUi.allowedOrigins, which a server-side
 * bridge (no Origin header) can never satisfy; native clients aren't.
 *
 * New device identities require a one-time pairing approval (Enhance 12.25.8+
 * always requires this — token-only / device_auth_enabled=false is gone). The
 * pending request surfaces through Enhance `/openclaw/devices`; 
 * connectOpenclawGateway() auto-approves the bridge's own device via
 * PUT `/openclaw/approve`. Customer / CLI devices still need manual Approve
 * in the OpenClaw App Manager.
 */

const PROTOCOL_VERSION = 4;
const CLIENT_ID = 'cli';
const CLIENT_MODE = 'cli';
const CLIENT_VERSION = '1.0.0';
const CLIENT_PLATFORM = 'linux';
const USER_AGENT = 'skypanel-openclaw-bridge/1.0.0';
// operator.admin is required for session management writes (sessions.patch /
// reset / delete) and the model override. Browser-shaped clients are
// origin-gated; we connect as cli/cli so the server-side bridge can pair.
const OPERATOR_SCOPES = ['operator.read', 'operator.write', 'operator.admin'];
const CHALLENGE_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 30_000;

// ASN.1 prefixes for raw-seed Ed25519 keys (RFC 8410).
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export interface OpenclawDeviceIdentity {
  deviceId: string;
  publicKeyBase64Url: string;
  privateKey: crypto.KeyObject;
}

/**
 * Deterministic per-website Ed25519 device identity. The seed is derived from
 * JWT_SECRET so no key material needs persisting; the same website always
 * produces the same device id, and the gateway's pairing approval (stored
 * gateway-side, keyed by device id) survives SkyPanel restarts. Rotating
 * JWT_SECRET just re-triggers one pairing approval per website.
 */
export function getOpenclawDeviceIdentity(websiteId: string): OpenclawDeviceIdentity {
  const seed = crypto
    .createHmac('sha256', config.JWT_SECRET)
    .update(`openclaw-device:${websiteId}`)
    .digest();
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([ED25519_PKCS8_PREFIX, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  const spki = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' }) as Buffer;
  const rawPublicKey = spki.subarray(spki.length - 32);
  if (!spki.subarray(0, ED25519_SPKI_PREFIX.length).equals(ED25519_SPKI_PREFIX)) {
    throw new Error('Unexpected Ed25519 SPKI encoding');
  }
  return {
    // Device id = sha256 hex fingerprint of the raw 32-byte public key
    // (src/infra/device-identity.ts in the gateway).
    deviceId: crypto.createHash('sha256').update(rawPublicKey).digest('hex'),
    publicKeyBase64Url: rawPublicKey.toString('base64url'),
    privateKey,
  };
}

/** Signed payload "v3" — must match buildDeviceAuthPayloadV3 byte-for-byte. */
function buildDeviceAuthPayloadV3(params: {
  deviceId: string;
  role: string;
  scopes: string[];
  signedAtMs: number;
  token: string;
  nonce: string;
}): string {
  return [
    'v3',
    params.deviceId,
    CLIENT_ID,
    CLIENT_MODE,
    params.role,
    params.scopes.join(','),
    String(params.signedAtMs),
    params.token,
    params.nonce,
    CLIENT_PLATFORM.toLowerCase(),
    '', // deviceFamily (unset)
  ].join('|');
}

export class GatewayPairingRequiredError extends Error {
  constructor(message = 'OpenClaw gateway pairing approval required') {
    super(message);
    this.name = 'GatewayPairingRequiredError';
  }
}

export class GatewayUnavailableError extends Error {
  constructor(
    message: string,
    public readonly retryAfterMs: number,
  ) {
    super(message);
    this.name = 'GatewayUnavailableError';
  }
}

export interface GatewayChatEvent {
  state: 'delta' | 'final' | 'aborted' | 'error';
  runId: string;
  sessionKey: string;
  deltaText?: string;
  replace?: boolean;
  message?: unknown;
  errorMessage?: string;
}

/**
 * Per-run token usage, surfaced from the gateway's `model.usage` diagnostic
 * event. Token counts are normalized by the gateway; `contextUsed` is the
 * current prompt/context snapshot (may be lower than `total` due to cached
 * input or tool-loop calls).
 */
export interface GatewayUsageEvent {
  runId: string;
  sessionKey?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  contextUsed?: number;
  contextLimit?: number;
}

type LogContext = Record<string, string | number | boolean | null | undefined>;

function logWarn(message: string, context: LogContext = {}) {
  console.warn(`[openclaw-gateway] ${message}`, context);
}

function makeFrameId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Extract a text delta from an `agent` event's `data` field. The field may be a
 * plain string, a `{text}` object, or an array of content blocks. Returns the
 * concatenated text, or '' if none.
 */
function extractAgentDeltaText(data: unknown): string {
  if (typeof data === 'string') return data;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text;
    if (typeof obj.content === 'string') return obj.content;
    if (typeof obj.delta === 'string') return obj.delta;
    if (Array.isArray(obj.blocks)) {
      return obj.blocks
        .map((b) => (typeof b === 'string' ? b : typeof b?.text === 'string' ? b.text : ''))
        .join('');
    }
  }
  return '';
}

/**
 * Extract the richest available error detail from an `agent` event payload. The
 * gateway puts the user-facing message in `errorMessage`/`error`/`message`, but
 * structured provider/model failures may carry additional detail in `data`,
 * `cause`, `details`, or `reason`. We surface the most informative field so the
 * UI can show *why* a run failed (e.g. invalid_api_key, model not found).
 */
function extractAgentErrorMessage(p: Record<string, unknown>): string {
  const candidates = [p.errorMessage, p.error, p.message, p.reason];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c;
  }
  // Structured detail under `data`, `cause`, `details`, or `payload`.
  for (const field of ['data', 'cause', 'details', 'payload']) {
    const v = p[field];
    if (typeof v === 'string' && v.trim()) return v;
    if (v && typeof v === 'object') {
      const obj = v as Record<string, unknown>;
      const innerMessage =
        (typeof obj.message === 'string' && obj.message) ||
        (typeof obj.error === 'string' && obj.error) ||
        (typeof obj.reason === 'string' && obj.reason) ||
        (typeof obj.code === 'string' && obj.code) ||
        '';
      if (innerMessage.trim()) return innerMessage;
    }
  }
  return '';
}

/**
 * One WebSocket connection to an OpenClaw gateway, authenticated with the
 * install's access token + the bridge's device identity. Exposes request()
 * RPCs and a stream of chat events. Not self-reconnecting — callers create a
 * fresh instance when the socket drops.
 */
export class GatewayClient {
  private ws: WebSocket;
  private ready = false;
  private closed = false;
  private connectPromise: Promise<void> | null = null;
  private pendingRequests = new Map<
    string,
    { resolve: (p: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();
  private chatHandler: ((ev: GatewayChatEvent) => void) | null = null;
  private usageHandler: ((ev: GatewayUsageEvent) => void) | null = null;
  private closeHandler: (() => void) | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private tickIntervalMs = 30_000;

  constructor(
    private readonly wsUrl: string,
    private readonly token: string,
    private readonly identity: OpenclawDeviceIdentity,
    private readonly logCtx: LogContext = {},
    trustedHostnames: string[] = [],
  ) {
    this.ws = new WebSocket(wsUrl, {
      checkServerIdentity: (host, cert) => {
        const peer = cert as tls.PeerCertificate;
        const primary = tls.checkServerIdentity(host, peer);
        if (!primary) return undefined;
        for (const alt of trustedHostnames) {
          if (!tls.checkServerIdentity(alt, peer)) {
            logWarn('Gateway TLS matched app-server hostname, not site domain (site cert not issued yet)', {
              ...this.logCtx,
              host,
              alt,
            });
            return undefined;
          }
        }
        return primary;
      },
    } as unknown as ClientOptions);
    this.ws.on('message', (raw) => this.onMessage(raw));
    this.ws.on('error', (err) => {
      logWarn('Gateway socket error', { ...this.logCtx, error: err?.message });
      this.failPending(new Error(`Gateway socket error: ${err?.message || 'unknown'}`));
    });
    this.ws.on('close', (code, reason) => {
      const reasonText = reason?.toString() || '';
      // A pre-hello close with a pairing reason is how some gateway versions
      // report an unapproved device.
      const err = /pairing/i.test(reasonText)
        ? new GatewayPairingRequiredError()
        : new Error(`Gateway connection closed (${code}${reasonText ? `: ${reasonText}` : ''})`);
      this.failPending(err);
      this.clearIdleTimer();
      this.closed = true;
      this.closeHandler?.();
    });
  }

  get isReady(): boolean {
    return this.ready && !this.closed && this.ws.readyState === WebSocket.OPEN;
  }

  onChatEvent(handler: (ev: GatewayChatEvent) => void) {
    this.chatHandler = handler;
  }

  onUsageEvent(handler: (ev: GatewayUsageEvent) => void) {
    this.usageHandler = handler;
  }

  onClose(handler: () => void) {
    this.closeHandler = handler;
  }

  /**
   * Wait for the connect.challenge nonce, then perform the connect handshake.
   * Resolves on hello-ok; rejects with GatewayPairingRequiredError /
   * GatewayUnavailableError / Error.
   */
  connect(): Promise<void> {
    if (this.connectPromise) return this.connectPromise;
    this.connectPromise = new Promise<void>((resolve, reject) => {
      const challengeTimeout = setTimeout(() => {
        reject(new Error('Timed out waiting for gateway connect.challenge'));
        this.close();
      }, CHALLENGE_TIMEOUT_MS);

      this.challengeWaiter = (nonce: string) => {
        clearTimeout(challengeTimeout);
        this.sendConnect(nonce).then(resolve, reject);
      };
      // The challenge may have raced ahead of this connect() call.
      if (this.bufferedChallengeNonce) {
        const nonce = this.bufferedChallengeNonce;
        this.bufferedChallengeNonce = null;
        const waiter = this.challengeWaiter;
        this.challengeWaiter = null;
        waiter(nonce);
      }
      this.ws.once('error', (err) => {
        clearTimeout(challengeTimeout);
        reject(new Error(`Gateway connection failed: ${err?.message || 'unknown'}`));
      });
    });
    return this.connectPromise;
  }

  private challengeWaiter: ((nonce: string) => void) | null = null;
  private bufferedChallengeNonce: string | null = null;

  private async sendConnect(nonce: string): Promise<void> {
    const role = 'operator';
    const signedAtMs = Date.now();
    const payload = buildDeviceAuthPayloadV3({
      deviceId: this.identity.deviceId,
      role,
      scopes: OPERATOR_SCOPES,
      signedAtMs,
      token: this.token,
      nonce,
    });
    const signature = crypto
      .sign(null, Buffer.from(payload, 'utf8'), this.identity.privateKey)
      .toString('base64url');

    const params = {
      minProtocol: PROTOCOL_VERSION,
      maxProtocol: PROTOCOL_VERSION,
      client: {
        id: CLIENT_ID,
        displayName: `${config.COMPANY_BRAND_NAME} Chat`,
        version: CLIENT_VERSION,
        platform: CLIENT_PLATFORM,
        mode: CLIENT_MODE,
      },
      role,
      scopes: OPERATOR_SCOPES,
      auth: { token: this.token },
      device: {
        id: this.identity.deviceId,
        publicKey: this.identity.publicKeyBase64Url,
        signature,
        signedAt: signedAtMs,
        nonce,
      },
      locale: 'en-US',
      userAgent: USER_AGENT,
    };

    const helloOk = await this.request<any>('connect', params);
    if (helloOk?.type !== 'hello-ok') {
      throw new Error('Gateway connect did not return hello-ok');
    }
    const tick = helloOk?.policy?.tickIntervalMs;
    if (typeof tick === 'number' && tick > 0) this.tickIntervalMs = tick;
    this.ready = true;
    this.armIdleTimer();
  }

  /** Generic RPC over the gateway socket. */
  request<T = any>(method: string, params: Record<string, unknown> = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
    const frameId = makeFrameId();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(frameId);
        logWarn('Gateway request timed out', { ...this.logCtx, id: frameId, method });
        reject(new Error(`Gateway request timed out: ${method}`));
      }, timeoutMs);
      this.pendingRequests.set(frameId, { resolve, reject, timer });
      const send = () => {
        try {
          this.ws.send(JSON.stringify({ type: 'req', id: frameId, method, params }));
        } catch (err) {
          clearTimeout(timer);
          this.pendingRequests.delete(frameId);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      };
      if (this.ws.readyState === WebSocket.OPEN) send();
      else if (this.ws.readyState === WebSocket.CONNECTING) this.ws.once('open', send);
      else {
        clearTimeout(timer);
        this.pendingRequests.delete(frameId);
        reject(new Error('Gateway socket is closed'));
      }
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.clearIdleTimer();
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }

  private onMessage(raw: any) {
    let frame: any;
    try {
      frame = JSON.parse(raw.toString());
    } catch {
      logWarn('Unparseable gateway frame', { ...this.logCtx, rawHead: String(raw?.toString?.() ?? '').slice(0, 200) });
      return;
    }
    if (!frame || typeof frame !== 'object') return;

    // Liveness: any inbound frame means the gateway is alive.
    this.armIdleTimer();

    if (frame.type === 'res' && typeof frame.id === 'string') {
      const pending = this.pendingRequests.get(frame.id);
      if (!pending) return;
      this.pendingRequests.delete(frame.id);
      clearTimeout(pending.timer);
      if (frame.ok) {
        pending.resolve(frame.payload);
      } else {
        pending.reject(this.toError(frame.error));
      }
      return;
    }

    if (frame.type === 'event') {
      const event = frame.event;
      if (event === 'connect.challenge') {
        const nonce = typeof frame?.payload?.nonce === 'string' ? frame.payload.nonce : '';
        if (!nonce) return;
        if (this.challengeWaiter) {
          const waiter = this.challengeWaiter;
          this.challengeWaiter = null;
          waiter(nonce);
        } else {
          this.bufferedChallengeNonce = nonce;
        }
        return;
      }
      if (event === 'chat') {
        // Terminal chat state (final / aborted / error). The gateway sends
        // streamed deltas as `agent` events (handled below), then a final
        // `chat` event to mark the run complete.
        const p = frame.payload;
        if (
          p &&
          typeof p === 'object' &&
          typeof p.runId === 'string' &&
          typeof p.sessionKey === 'string' &&
          typeof p.state === 'string'
        ) {
          this.chatHandler?.({
            state: p.state as GatewayChatEvent['state'],
            runId: p.runId,
            sessionKey: p.sessionKey,
            deltaText: typeof p.deltaText === 'string' ? p.deltaText : undefined,
            replace: p.replace === true ? true : undefined,
            message: p.message,
            errorMessage: typeof p.errorMessage === 'string' ? p.errorMessage : undefined,
          });
        }
        return;
      }
      if (event === 'agent') {
        // The gateway streams assistant content as `agent` events. Payload
        // shape: { runId, sessionKey:'agent:<agentId>:<baseKey>', stream, data,
        // seq, agentId, sessionId, isHeartbeat }. `stream` distinguishes the
        // content channel from tool/metadata channels; `isHeartbeat` frames
        // carry no content and exist only to keep the run alive.
        const p = frame.payload;
        if (
          !p ||
          typeof p !== 'object' ||
          typeof p.runId !== 'string' ||
          typeof p.sessionKey !== 'string'
        ) {
          return;
        }
        if (p.isHeartbeat === true) return;

        const stream = typeof p.stream === 'string' ? p.stream : '';
        // Only forward the content channel to the UI. Other streams (tool,
        // reasoning, metadata) would need dedicated surfaces; keep them out of
        // the transcript for now.
        const isContentStream =
          stream === '' || stream === 'content' || stream === 'text' || stream === 'message';
        if (!isContentStream) return;

        // Terminal signals can arrive on the agent channel too — a state field
        // or an error field marks the end of the run.
        const stateRaw = typeof p.state === 'string' ? p.state : '';
        if (stateRaw === 'final' || stateRaw === 'done' || stateRaw === 'complete') {
          this.chatHandler?.({
            state: 'final',
            runId: p.runId,
            sessionKey: p.sessionKey,
          });
          return;
        }
        if (stateRaw === 'aborted' || stateRaw === 'cancelled') {
          this.chatHandler?.({
            state: 'aborted',
            runId: p.runId,
            sessionKey: p.sessionKey,
          });
          return;
        }
        if (stateRaw === 'error' || typeof p.errorMessage === 'string' || typeof p.error === 'string' || p.isError === true) {
          this.chatHandler?.({
            state: 'error',
            runId: p.runId,
            sessionKey: p.sessionKey,
            errorMessage: extractAgentErrorMessage(p) || 'Gateway agent error',
          });
          return;
        }

        // Content delta. The text may be under `data` (string or {text}),
        // `text`, `content`, or `delta`. `replace` (full snapshot) vs append
        // is sometimes signalled by `seq === 0` or an explicit `replace` flag.
        const deltaText = extractAgentDeltaText(p.data ?? p.text ?? p.content ?? p.delta);
        if (!deltaText) return;
        this.chatHandler?.({
          state: 'delta',
          runId: p.runId,
          sessionKey: p.sessionKey,
          deltaText,
          replace: p.replace === true ? true : undefined,
        });
        return;
      }
      if (event === 'model.usage' || event === 'usage') {
        // Per-run token/context usage. The gateway normalizes provider field
        // aliases; we accept a few shapes (usage nested or flat).
        const p = frame.payload;
        if (!p || typeof p !== 'object') return;
        const u = (p.usage && typeof p.usage === 'object' ? p.usage : p) as Record<string, unknown>;
        const num = (v: unknown): number | undefined =>
          (typeof v === 'number' && Number.isFinite(v)) ? v
          : (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : undefined);
        const runId = typeof p.runId === 'string' ? p.runId
          : typeof p.run === 'string' ? p.run : undefined;
        const sessionKey = typeof p.sessionKey === 'string' ? p.sessionKey : undefined;
        const ctx = (p.context && typeof p.context === 'object' ? p.context : undefined) as Record<string, unknown> | undefined;
        if (!runId) return;
        this.usageHandler?.({
          runId,
          sessionKey,
          inputTokens: num(u.input ?? u.inputTokens ?? u.promptTokens ?? u.prompt_tokens),
          outputTokens: num(u.output ?? u.outputTokens ?? u.completionTokens ?? u.completion_tokens),
          totalTokens: num(u.total ?? u.totalTokens),
          contextUsed: num(ctx?.used ?? p.contextUsed),
          contextLimit: num(ctx?.limit ?? p.contextLimit),
        });
        return;
      }
      // tick / presence / health etc. — liveness only.
    }
  }

  private toError(error: any): Error {
    const code = typeof error?.code === 'string' ? error.code : '';
    const message = typeof error?.message === 'string' ? error.message : 'Gateway request failed';
    if (code === 'PAIRING_REQUIRED' || /pairing required/i.test(message)) {
      return new GatewayPairingRequiredError(message);
    }
    if (code === 'UNAVAILABLE' && error?.retryable) {
      const retryAfterMs = typeof error?.retryAfterMs === 'number' ? error.retryAfterMs : 2000;
      return new GatewayUnavailableError(message, retryAfterMs);
    }
    return new Error(message);
  }

  private failPending(err: Error) {
    for (const [, pending] of this.pendingRequests) {
      clearTimeout(pending.timer);
      try {
        pending.reject(err);
      } catch {
        /* ignore */
      }
    }
    this.pendingRequests.clear();
  }

  private armIdleTimer() {
    this.clearIdleTimer();
    if (!this.ready) return;
    // The gateway emits tick events every tickIntervalMs; sustained silence
    // means the connection is dead even if TCP hasn't noticed.
    this.idleTimer = setTimeout(() => {
      logWarn('Gateway silent past tick window, closing', this.logCtx);
      this.close();
    }, this.tickIntervalMs * 2 + 5_000);
  }

  private clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
}

/**
 * Resolve the gateway origin + access token for a website. The origin comes
 * from the Enhance SSO redirect URL; the token from `/openclaw/info`.
 * When enhanceOrgId is given, also return the site's Enhance app-server
 * hostnames so TLS can accept the node's default cert before Let's Encrypt
 * issues one for the customer domain.
 */
export async function resolveOpenclawGateway(
  websiteId: string,
  enhanceOrgId?: string,
): Promise<{ wsUrl: string; token: string; trustedHostnames: string[] }> {
  const [ssoUrl, info, serverDomains] = await Promise.all([
    EnhanceService.getOpenclawSsoUrl(websiteId),
    EnhanceService.getOpenclawInfo(websiteId),
    enhanceOrgId
      ? EnhanceService.getWebsiteServerDomains(enhanceOrgId, websiteId).catch(() => null)
      : Promise.resolve(null),
  ]);
  if (!ssoUrl) throw new Error('OpenClaw SSO URL is empty');
  if (!info?.token) throw new Error('OpenClaw access token is missing');
  const origin = new URL(ssoUrl).origin;
  const u = new URL(origin);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  const rawDomains = Array.isArray(serverDomains?.appServerDomains)
    ? serverDomains.appServerDomains
    : [];
  const trustedHostnames: string[] = Array.from(new Set(
    rawDomains
      .map((h: unknown) => (typeof h === 'string' ? h.trim() : ''))
      .filter((h) => h.length > 0),
  ));
  return { wsUrl: u.toString(), token: info.token, trustedHostnames };
}

/**
 * Approve our own pending pairing request through the Enhance devices API.
 * Polls briefly — the pending row can lag the rejected connect (always true
 * after Enhance 12.25.8 removed token-only auth).
 * Returns true when an approval was submitted.
 */
async function approveOwnDevice(websiteId: string, deviceId: string): Promise<boolean> {
  const maxPolls = 8;
  for (let poll = 0; poll < maxPolls; poll++) {
    const devices = await EnhanceService.getOpenclawDevices(websiteId);
    const pending = Array.isArray(devices?.pending) ? devices.pending : [];
    const ours = pending.find((d: Record<string, unknown>) => {
      const id = d?.id ?? d?.deviceId ?? d?.device_id;
      return id != null && String(id) === deviceId;
    });
    const requestIdRaw = ours?.requestId ?? ours?.request_id;
    const requestId = typeof requestIdRaw === 'string' ? requestIdRaw : null;
    if (requestId) {
      await EnhanceService.approveOpenclawDevice(websiteId, requestId);
      return true;
    }
    if (poll < maxPolls - 1) {
      await new Promise((r) => setTimeout(r, 750));
    }
  }
  return false;
}

export interface ConnectGatewayCallbacks {
  onStatus?: (status: 'connecting' | 'pairing') => void;
}

/**
 * Connect to a website's OpenClaw gateway, transparently handling the
 * first-time device pairing (auto-approved via the Enhance devices API) and
 * retryable startup errors. Returns a ready GatewayClient.
 *
 * Pairing is always required on modern OpenClaw (Enhance 12.25.8+); there is
 * no token-only bypass. The bridge auto-approves only its own deterministic
 * Ed25519 device — customer devices still need manual Approve in the UI.
 */
export async function connectOpenclawGateway(
  websiteId: string,
  logCtx: LogContext = {},
  callbacks: ConnectGatewayCallbacks = {},
  enhanceOrgId?: string,
): Promise<GatewayClient> {
  const { wsUrl, token, trustedHostnames } = await resolveOpenclawGateway(websiteId, enhanceOrgId);
  const identity = getOpenclawDeviceIdentity(websiteId);

  const attemptConnect = async (): Promise<GatewayClient> => {
    const client = new GatewayClient(wsUrl, token, identity, { ...logCtx, websiteId }, trustedHostnames);
    try {
      callbacks.onStatus?.('connecting');
      await client.connect();
      return client;
    } catch (err) {
      client.close();
      throw err;
    }
  };

  const maxAttempts = 5;
  for (let attempt = 1; ; attempt++) {
    try {
      return await attemptConnect();
    } catch (err) {
      if (attempt >= maxAttempts) throw err;
      if (err instanceof GatewayPairingRequiredError) {
        callbacks.onStatus?.('pairing');
        try {
          const approved = await approveOwnDevice(websiteId, identity.deviceId);
          if (!approved) {
            logWarn('Bridge device not yet in pending list; will retry connect', {
              ...logCtx,
              websiteId,
              deviceId: identity.deviceId,
              attempt,
            });
          }
        } catch (approveErr) {
          logWarn('Auto-approval of bridge device failed', {
            ...logCtx,
            websiteId,
            error: approveErr instanceof Error ? approveErr.message : String(approveErr),
          });
          throw new GatewayPairingRequiredError(
            `Pairing approval required — approve the "${config.COMPANY_BRAND_NAME} Chat" device under OpenClaw → Devices`,
          );
        }
        await new Promise((r) => setTimeout(r, 1_500));
        continue;
      }
      if (err instanceof GatewayUnavailableError) {
        await new Promise((r) => setTimeout(r, Math.min(err.retryAfterMs, 10_000)));
        continue;
      }
      throw err;
    }
  }
}

/** Agent list entry normalized for UI selectors. */
export interface OpenclawAgentSummary {
  id: string;
  label: string;
}

/**
 * List configured agents via the gateway's `agents.list` RPC using a
 * short-lived connection. Throws on any failure — callers provide fallbacks.
 */
export async function listOpenclawAgents(websiteId: string, enhanceOrgId?: string): Promise<OpenclawAgentSummary[]> {
  const client = await connectOpenclawGateway(websiteId, { purpose: 'agents.list' }, {}, enhanceOrgId);
  try {
    const result = await client.request<any>('agents.list', {});
    const agents = Array.isArray(result?.agents) ? result.agents : [];
    const seen = new Set<string>();
    const list: OpenclawAgentSummary[] = [];
    for (const agent of agents) {
      const id = typeof agent?.id === 'string' ? agent.id : null;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const label =
        (typeof agent?.identity?.name === 'string' && agent.identity.name) ||
        (typeof agent?.name === 'string' && agent.name) ||
        id;
      list.push({ id, label });
    }
    if (list.length === 0) list.push({ id: 'main', label: 'Default agent' });
    return list;
  } finally {
    client.close();
  }
}
