import { WebSocketServer, WebSocket } from 'ws';
import type { Server, IncomingMessage } from 'http';
import { getHostingSubscriptionForOrganization, getEnhanceWebsiteOrgId } from '../lib/hostingEnhanceOrg.js';
import { EnhanceService } from './enhanceService.js';
import { RoleService } from './roles.js';
import { authenticateWs, getTokenFromWsRequest, type WsAuthUser } from '../lib/wsAuth.js';
import {
  connectOpenclawGateway,
  GatewayClient,
  GatewayPairingRequiredError,
  type GatewayChatEvent,
  type GatewayUsageEvent,
} from './openclawGateway.js';

/**
 * Browser ⇄ SkyPanel WebSocket bridge for OpenClaw chat.
 *
 * The browser never sees the OpenClaw access token: this bridge authenticates
 * the browser via the HttpOnly auth cookie (wsAuth), authorizes the hosting
 * subscription, then proxies to the website's OpenClaw gateway over the
 * protocol client in openclawGateway.ts.
 *
 * Browser → bridge messages:
 *   {type:'ping'}
 *   {type:'input', text, sessionKey, agentId?}          — send a chat turn
 *   {type:'abort'}                                      — abort the active run
 *   {type:'rpc', id, method, params?}                   — whitelisted gateway RPC
 *
 * Bridge → browser messages:
 *   {type:'ready'}                                      — auth + install checks passed
 *   {type:'gateway', status, message?}                  — connecting|pairing|connected|error
 *   {type:'pong'}
 *   {type:'start', runId}                               — run acknowledged
 *   {type:'token', delta, replace?}                     — streamed assistant text
 *   {type:'done', aborted?}                             — terminal run event
 *   {type:'error', message}                             — turn or transport error
 *   {type:'usage', runId, input?, output?, total?, contextUsed?, contextLimit?} — per-run tokens
 *   {type:'rpc', id, ok, payload|error}                 — RPC response
 */

interface ChatIncomingMessage extends IncomingMessage {
  chatRequestId?: string;
  chatSiteId?: string;
}

interface ChatPathMatch {
  isChatPath: boolean;
  siteId: string | null;
  pathname: string;
}

type BrowserMessage =
  | { type: 'ping' }
  | { type: 'input'; text?: string; sessionKey?: string; agentId?: string }
  | { type: 'abort' }
  | { type: 'rpc'; id?: string; method?: string; params?: Record<string, unknown> };

type LogContext = Record<string, string | number | boolean | null | undefined>;

/**
 * Gateway RPCs the browser may invoke, with a param sanitizer per method so
 * only chat-management fields pass through (never config/exec/terminal/etc.).
 */
const RPC_WHITELIST: Record<string, (params: Record<string, unknown>) => Record<string, unknown>> = {
  'agents.list': () => ({}),
  'models.list': (p) => pick(p, ['view']),
  'sessions.list': (p) => pick(p, ['limit', 'agentId', 'search', 'includeDerivedTitles', 'includeLastMessage', 'archived']),
  'sessions.patch': (p) => pick(p, ['key', 'label', 'model']),
  'sessions.reset': (p) => pick(p, ['key', 'reason']),
  'sessions.delete': (p) => ({ ...pick(p, ['key']), deleteTranscript: true }),
  'chat.history': (p) => pick(p, ['sessionKey', 'limit', 'maxChars']),
};

function pick(source: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

/**
 * Correlate a gateway event's sessionKey with the one we sent. The gateway
 * echoes keys with an `agent:<agentId>:` prefix (and may add other prefixes),
 * so match if either side equals the other OR one ends with the other.
 */
function sessionKeyMatches(eventKey: string, activeKey: string): boolean {
  if (!eventKey || !activeKey) return false;
  if (eventKey === activeKey) return true;
  return eventKey.endsWith(activeKey) || activeKey.endsWith(eventKey);
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function compactContext(context: LogContext = {}): LogContext {
  return Object.fromEntries(
    Object.entries(context).filter(([, value]) => value !== undefined),
  ) as LogContext;
}

function logInfo(message: string, context?: LogContext) {
  console.log(`[openclaw-chat] ${message}`, compactContext(context));
}

function logWarn(message: string, context?: LogContext) {
  console.warn(`[openclaw-chat] ${message}`, compactContext(context));
}

function makeRequestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function parsePath(url: string | undefined): ChatPathMatch {
  if (!url) return { isChatPath: false, siteId: null, pathname: '' };
  try {
    const u = new URL(url, 'http://localhost');
    const segments = u.pathname.split('/').filter(Boolean);
    // Expect: /api/hosting/{siteId}/openclaw/chat
    if (
      segments.length === 5 &&
      segments[0] === 'api' &&
      segments[1] === 'hosting' &&
      segments[3] === 'openclaw' &&
      segments[4] === 'chat'
    ) {
      let siteId = segments[2];
      try {
        siteId = decodeURIComponent(siteId);
      } catch {
        // keep encoded; downstream lookup will fail safely
      }
      return { isChatPath: true, siteId, pathname: u.pathname };
    }
  } catch {
    // ignore
  }
  return { isChatPath: false, siteId: null, pathname: url };
}

function send(ws: WebSocket, payload: any) {
  try {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  } catch (err) {
    console.warn('[openclaw-chat] WS send error:', err);
  }
}

async function handleChatConnection(ws: WebSocket, req: ChatIncomingMessage) {
  const requestId = req.chatRequestId || makeRequestId();
  const siteId = req.chatSiteId;
  const remoteAddress = req.socket.remoteAddress;
  let closed = false;
  let gatewayClient: GatewayClient | null = null;
  let gatewayConnecting: Promise<GatewayClient> | null = null;
  let activeRunId: string | null = null;
  let activeSessionKey: string | null = null;

  const closeAll = (code = 1000, reason = 'Session closed') => {
    if (closed) return;
    closed = true;
    try { gatewayClient?.close(); } catch { /* ignore */ }
    gatewayClient = null;
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      try { ws.close(code, reason); } catch { /* ignore */ }
    }
  };

  ws.on('close', () => {
    logInfo('Chat websocket closed', { requestId, siteId });
    closed = true;
    try { gatewayClient?.close(); } catch { /* ignore */ }
    gatewayClient = null;
  });

  ws.on('error', (err) => {
    logWarn('Chat websocket error', { requestId, siteId, error: safeErrorMessage(err) });
    closeAll(1011, 'ws-error');
  });

  // Auth
  const token = getTokenFromWsRequest(req);
  const user: WsAuthUser | null = await authenticateWs(token, req);
  if (!user || !user.organizationId) {
    logWarn('Chat websocket auth rejected', { requestId, siteId, remoteAddress });
    send(ws, { type: 'error', message: 'Unauthorized' });
    closeAll(1008, 'unauthorized');
    return;
  }

  if (!siteId) {
    send(ws, { type: 'error', message: 'Invalid chat path' });
    closeAll(1008, 'invalid-path');
    return;
  }

  // Authorize: subscription must belong to the user's org, and OpenClaw must be installed.
  let subscription;
  try {
    subscription = await getHostingSubscriptionForOrganization(siteId, user.organizationId);
  } catch (err) {
    logWarn('Subscription lookup failed', { requestId, siteId, error: safeErrorMessage(err) });
    send(ws, { type: 'error', message: 'Subscription lookup failed' });
    closeAll(1011, 'lookup-error');
    return;
  }
  if (!subscription) {
    send(ws, { type: 'error', message: 'Service not found' });
    closeAll(1008, 'not-found');
    return;
  }

  // Permission: the caller must hold at least housing_view for this org.
  // Admins bypass. Without this, any org member (e.g. a vps_manager with no
  // hosting perms) could chat via the bridge's operator.admin gateway session.
  if (user.role !== 'admin') {
    const canViewHosting = await RoleService.checkPermission(
      user.id,
      user.organizationId,
      'hosting_view',
    );
    if (!canViewHosting) {
      logWarn('Chat websocket permission denied', { requestId, siteId, userId: user.id });
      send(ws, { type: 'error', message: 'Insufficient permissions' });
      closeAll(1008, 'forbidden');
      return;
    }
  }

  if (!subscription.enhance_website_id) {
    send(ws, { type: 'error', message: 'Website not yet provisioned' });
    closeAll(1008, 'not-provisioned');
    return;
  }

  const enhanceOrgId = getEnhanceWebsiteOrgId(subscription as any);
  const websiteId = String(subscription.enhance_website_id);

  // Confirm OpenClaw is installed on this website.
  try {
    const appsResult = await EnhanceService.getWebsiteApps(enhanceOrgId, websiteId);
    const appsList = Array.isArray(appsResult) ? appsResult : (appsResult as any)?.items ?? [];
    const hasOpenclaw = appsList.some((a: any) =>
      String(a?.app ?? a?.kind ?? '').toLowerCase() === 'openclaw',
    );
    if (!hasOpenclaw) {
      send(ws, { type: 'error', message: 'OpenClaw is not installed on this website' });
      closeAll(1008, 'openclaw-not-installed');
      return;
    }
  } catch (err) {
    logWarn('Failed to verify OpenClaw install', { requestId, siteId, error: safeErrorMessage(err) });
    send(ws, { type: 'error', message: 'Failed to verify OpenClaw installation' });
    closeAll(1011, 'verify-error');
    return;
  }

  send(ws, { type: 'ready' });

  const forwardChatEvent = (ev: GatewayChatEvent) => {
    // Only relay events for the run this browser is currently driving.
    //
    // The gateway echoes session keys with an `agent:<agentId>:` prefix
    // (e.g. we send `skypanel-<uuid>`, gateway emits `agent:main:skypanel-<uuid>`),
    // so we correlate by suffix match rather than strict equality.
    if (!activeSessionKey || !sessionKeyMatches(ev.sessionKey, activeSessionKey)) {
      return;
    }
    if (activeRunId && ev.runId !== activeRunId) {
      return;
    }
    switch (ev.state) {
      case 'delta':
        send(ws, { type: 'token', delta: ev.deltaText ?? '', replace: ev.replace === true || undefined });
        break;
      case 'final':
        activeRunId = null;
        send(ws, { type: 'done' });
        break;
      case 'aborted':
        activeRunId = null;
        send(ws, { type: 'done', aborted: true });
        break;
      case 'error':
        activeRunId = null;
        // Prefer errorMessage; fall back to a stringified message object (the
        // gateway sometimes puts detail in `message` rather than errorMessage).
        {
          const detail =
            ev.errorMessage ||
            (typeof ev.message === 'string'
              ? ev.message
              : ev.message && typeof ev.message === 'object'
                ? safeErrorMessage(ev.message)
                : '') ||
            'Gateway chat error';
          send(ws, { type: 'error', message: detail });
        }
        break;
    }
  };

  const forwardUsageEvent = (ev: GatewayUsageEvent) => {
    send(ws, {
      type: 'usage',
      runId: ev.runId,
      input: ev.inputTokens,
      output: ev.outputTokens,
      total: ev.totalTokens,
      contextUsed: ev.contextUsed,
      contextLimit: ev.contextLimit,
    });
  };

  /** Connect (or reuse) the gateway client, reporting status to the browser. */
  const ensureGateway = (): Promise<GatewayClient> => {
    if (gatewayClient?.isReady) return Promise.resolve(gatewayClient);
    if (gatewayConnecting) return gatewayConnecting;
    gatewayConnecting = connectOpenclawGateway(
      websiteId,
      { requestId, siteId },
      { onStatus: (status) => send(ws, { type: 'gateway', status }) },
      enhanceOrgId,
    )
      .then((client) => {
        if (closed) {
          client.close();
          throw new Error('Session closed');
        }
        gatewayClient = client;
        client.onChatEvent(forwardChatEvent);
        client.onUsageEvent(forwardUsageEvent);
        client.onClose(() => {
          if (gatewayClient === client) gatewayClient = null;
          if (!closed) send(ws, { type: 'gateway', status: 'error', message: 'Gateway connection lost' });
        });
        send(ws, { type: 'gateway', status: 'connected' });
        return client;
      })
      .catch((err) => {
        const message =
          err instanceof GatewayPairingRequiredError
            ? err.message
            : safeErrorMessage(err);
        send(ws, { type: 'gateway', status: 'error', message });
        throw err;
      })
      .finally(() => {
        gatewayConnecting = null;
      });
    return gatewayConnecting;
  };

  // Connect eagerly so the UI shows a real status before the first message.
  void ensureGateway().catch((err) => {
    logWarn('Eager gateway connect failed', { requestId, siteId, error: safeErrorMessage(err) });
  });

  ws.on('message', async (raw) => {
    if (closed) return;
    let msg: BrowserMessage;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      send(ws, { type: 'error', message: 'Invalid message' });
      return;
    }

    if (msg.type === 'ping') {
      send(ws, { type: 'pong' });
      return;
    }

    if (msg.type === 'abort') {
      const client = gatewayClient;
      if (client?.isReady && activeSessionKey) {
        const params: Record<string, unknown> = { sessionKey: activeSessionKey };
        if (activeRunId) params.runId = activeRunId;
        client.request('chat.abort', params).catch((err) => {
          logWarn('chat.abort failed', { requestId, siteId, error: safeErrorMessage(err) });
        });
      }
      return;
    }

    if (msg.type === 'rpc') {
      const rpcId = typeof msg.id === 'string' ? msg.id : null;
      const method = typeof msg.method === 'string' ? msg.method : '';
      if (!rpcId) return;
      const sanitize = RPC_WHITELIST[method];
      if (!sanitize) {
        send(ws, { type: 'rpc', id: rpcId, ok: false, error: `Method not allowed: ${method}` });
        return;
      }
      try {
        const client = await ensureGateway();
        const payload = await client.request(method, sanitize(msg.params ?? {}));
        send(ws, { type: 'rpc', id: rpcId, ok: true, payload });
      } catch (err) {
        send(ws, { type: 'rpc', id: rpcId, ok: false, error: safeErrorMessage(err) });
      }
      return;
    }

    if (msg.type === 'input') {
      const text = typeof msg.text === 'string' ? msg.text.trim() : '';
      const sessionKey = typeof msg.sessionKey === 'string' && msg.sessionKey ? msg.sessionKey : null;
      if (!text || !sessionKey) {
        send(ws, { type: 'error', message: 'Message text and sessionKey are required' });
        return;
      }

      let client: GatewayClient;
      try {
        client = await ensureGateway();
      } catch (err) {
        send(ws, { type: 'error', message: safeErrorMessage(err) });
        return;
      }

      // Abort any in-flight run before starting a new one.
      if (activeRunId && activeSessionKey) {
        client
          .request('chat.abort', { sessionKey: activeSessionKey, runId: activeRunId })
          .catch(() => { /* best-effort */ });
        activeRunId = null;
      }

      activeSessionKey = sessionKey;
      const idempotencyKey = makeRequestId();
      const params: Record<string, unknown> = {
        sessionKey,
        message: text,
        idempotencyKey,
      };
      if (typeof msg.agentId === 'string' && msg.agentId && msg.agentId !== 'main') {
        params.agentId = msg.agentId;
      }

      try {
        const ack = await client.request<any>('chat.send', params);
        activeRunId = typeof ack?.runId === 'string' ? ack.runId : null;
        send(ws, { type: 'start', runId: activeRunId ?? idempotencyKey });
        // Streamed chat events flow via forwardChatEvent; 'done' arrives with
        // the terminal event, not here.
      } catch (err) {
        logWarn('chat.send failed', { requestId, siteId, error: safeErrorMessage(err) });
        send(ws, { type: 'error', message: safeErrorMessage(err) });
      }
      return;
    }
  });
}

export function initOpenclawChatBridge(server: Server) {
  const wss = new WebSocketServer({ noServer: true });
  console.log('[openclaw-chat] WebSocket chat bridge initialized');

  server.on('upgrade', (req: ChatIncomingMessage, socket, head) => {
    const parsedPath = parsePath(req.url);
    if (!parsedPath.isChatPath || !parsedPath.siteId) {
      // Not our path — let another upgrade handler claim it.
      return;
    }

    req.chatRequestId = makeRequestId();
    req.chatSiteId = parsedPath.siteId;
    logInfo('Chat upgrade received', {
      requestId: req.chatRequestId,
      siteId: req.chatSiteId,
      remoteAddress: req.socket.remoteAddress,
    });

    try {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch (err) {
      logWarn('Chat upgrade failed', {
        requestId: req.chatRequestId,
        siteId: req.chatSiteId,
        error: safeErrorMessage(err),
      });
    }
  });

  wss.on('connection', (ws, req) => {
    void handleChatConnection(ws, req as ChatIncomingMessage);
  });
}
