/**
 * Browser <-> agent console relay for App Platform apps (`docker compose exec`
 * into the app's web service). A second, independent WS bridge on the same
 * HTTP server — see git-docs "WebSocket bridges" for the shared upgrade-path
 * convention this follows (path mismatch returns without destroying the
 * socket so sshBridge / openclawChatBridge / platformAgentBridge still get a
 * turn).
 *
 * Browser auth is the normal cookie session (never a query-string token —
 * see api/lib/wsAuth.ts), gated the same way as SSH: `platform_manage` plus
 * the client already having done the `/api/auth/verify-password` re-confirm
 * before opening this connection.
 */
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server, IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { query } from '../lib/database.js';
import { getTokenFromWsRequest, authenticateWs } from '../lib/wsAuth.js';
import { RoleService } from './roles.js';
import {
  isAgentConnected,
  registerStreamListener,
  sendToAgent,
  unregisterStreamListener,
} from './platformAgentBridge.js';

function parsePath(url: string | undefined): {
  match: boolean;
  appId: string | null;
  service: string | null;
  cols: number | null;
  rows: number | null;
} {
  if (!url) return { match: false, appId: null, service: null, cols: null, rows: null };
  try {
    const u = new URL(url, 'http://localhost');
    const segments = u.pathname.split('/').filter(Boolean);
    // /api/platform/console/:appId
    if (segments.length === 4 && segments[0] === 'api' && segments[1] === 'platform' && segments[2] === 'console') {
      const serviceRaw = u.searchParams.get('service') || '';
      const service = /^[A-Za-z0-9_.-]{1,64}$/.test(serviceRaw) ? serviceRaw : null;
      const cols = Number(u.searchParams.get('cols'));
      const rows = Number(u.searchParams.get('rows'));
      return {
        match: true,
        appId: decodeURIComponent(segments[3]),
        service,
        cols: Number.isFinite(cols) ? cols : null,
        rows: Number.isFinite(rows) ? rows : null,
      };
    }
    return { match: false, appId: null, service: null, cols: null, rows: null };
  } catch {
    return { match: false, appId: null, service: null, cols: null, rows: null };
  }
}

function rejectUpgrade(socket: Duplex, statusCode: number, reason: string) {
  if (socket.destroyed) return;
  try {
    socket.write(`HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\n\r\n`);
  } catch {
    // ignore
  }
  socket.destroy();
}

export function initPlatformExecBridge(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req: IncomingMessage, socket, head) => {
    const parsed = parsePath(req.url);
    if (!parsed.match) return;
    try {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, parsed);
      });
    } catch (err) {
      console.warn('[platform-exec] upgrade failed', err);
      rejectUpgrade(socket, 500, 'Internal Server Error');
    }
  });

  wss.on('connection', async (ws: WebSocket, req: IncomingMessage, parsed: ReturnType<typeof parsePath>) => {
    const appId = parsed.appId as string;
    const token = getTokenFromWsRequest(req);
    const user = await authenticateWs(token, req);
    if (!user || !user.organizationId) {
      ws.close(4401, 'unauthorized');
      return;
    }
    const allowed = await RoleService.checkPermission(user.id, user.organizationId, 'platform_manage');
    if (!allowed) {
      ws.close(4403, 'forbidden');
      return;
    }

    // Admins may open a console on any organization's app, mirroring the SSH
    // bridge's documented admin carve-out (sshBridge); the platform_manage
    // permission check above already passes for admins. Regular users stay
    // strictly org-scoped.
    const appSql = `
      SELECT a.id, a.status, a.web_service, a.extra_ports, s.id AS server_id, s.status AS server_status
      FROM platform_apps a
      JOIN platform_servers s ON s.id = a.server_id`;
    const row = (
      user.role === 'admin'
        ? await query(`${appSql} WHERE a.id = $1 AND a.status <> 'deleted'`, [appId])
        : await query(`${appSql} WHERE a.id = $1 AND a.organization_id = $2 AND a.status <> 'deleted'`, [appId, user.organizationId])
    ).rows[0];
    if (!row) {
      ws.close(4404, 'app not found');
      return;
    }
    if (!isAgentConnected(row.server_id)) {
      ws.close(4503, 'agent offline');
      return;
    }

    const streamId = crypto.randomUUID();
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      unregisterStreamListener(streamId);
      sendToAgent(row.server_id, { type: 'exec.close', streamId });
    };

    registerStreamListener(streamId, row.server_id, (msg) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (msg.type === 'job.result' && msg.status === 'failed') {
        ws.send(JSON.stringify({ type: 'error', message: msg.error || 'Console failed to start' }));
        ws.close(1011, 'exec failed');
        return;
      }
      if (msg.type === 'exec.data') {
        ws.send(JSON.stringify({ type: 'data', data: msg.data }));
        return;
      }
      if (msg.type === 'exec.exit') {
        ws.send(JSON.stringify({ type: 'exit', code: msg.code, error: msg.error }));
        ws.close(1000, 'exec exited');
      }
    });

    const allowedServices = new Set<string>();
    if (row.web_service) allowedServices.add(String(row.web_service));
    if (Array.isArray(row.extra_ports)) {
      for (const port of row.extra_ports) {
        if (port?.service) allowedServices.add(String(port.service));
      }
    }
    const service = (parsed.service && allowedServices.has(parsed.service))
      ? parsed.service
      : (row.web_service || undefined);

    sendToAgent(row.server_id, {
      type: 'job',
      id: streamId,
      action: 'app.exec',
      payload: {
        appId,
        streamId,
        service,
        cols: parsed.cols || undefined,
        rows: parsed.rows || undefined,
      },
    });

    ws.on('message', (raw) => {
      let msg: { type?: string; data?: string; cols?: number; rows?: number };
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (msg.type === 'input' && typeof msg.data === 'string') {
        sendToAgent(row.server_id, { type: 'exec.stdin', streamId, data: msg.data });
      }
      if (msg.type === 'resize' && Number.isFinite(msg.cols) && Number.isFinite(msg.rows)) {
        sendToAgent(row.server_id, { type: 'exec.resize', streamId, cols: msg.cols, rows: msg.rows });
      }
    });

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });
}
