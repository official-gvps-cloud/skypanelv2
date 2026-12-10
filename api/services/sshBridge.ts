import { WebSocketServer, WebSocket } from 'ws';
import type { Server, IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { config } from '../config/index.js';
import { query } from '../lib/database.js';
import { linodeService } from './linodeService.js';
import { decryptSecret } from '../lib/crypto.js';
import { Client as SSHClient } from 'ssh2';
import { getLishHostVerifier } from './sshHostKeys.js';
import { getTokenFromWsRequest, authenticateWs } from '../lib/wsAuth.js';
import { toSafeErrorMessage } from '../lib/errorHandling.js';
import { RoleService } from './roles.js';
import { isPlatformIncludedConfig, vpsSshAuthFromConfiguration } from '../lib/platformInstance.js';
import { toSsh2PrivateKey } from '../lib/rescueKey.js';

interface WSMessage {
  type: 'input' | 'resize' | 'ping';
  data?: string;
  rows?: number;
  cols?: number;
}

interface SshIncomingMessage extends IncomingMessage {
  sshRequestId?: string;
  sshInstanceId?: string;
}

interface SshPathMatch {
  isSshPath: boolean;
  instanceId: string | null;
  pathname: string;
}

type LogContext = Record<string, string | number | boolean | null | undefined>;

function safeErrorMessage(error: unknown): string {
  return toSafeErrorMessage(error, 'SSH bridge error');
}

function compactContext(context: LogContext = {}): LogContext {
  return Object.fromEntries(
    Object.entries(context).filter(([, value]) => value !== undefined),
  ) as LogContext;
}

function logInfo(message: string, context?: LogContext) {
  console.log(`[ssh-bridge] ${message}`, compactContext(context));
}

function logWarn(message: string, context?: LogContext) {
  console.warn(`[ssh-bridge] ${message}`, compactContext(context));
}

function makeRequestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function parsePath(url: string | undefined): SshPathMatch {
  if (!url) return { isSshPath: false, instanceId: null, pathname: '' };
  try {
    const u = new URL(url, 'http://localhost');
    const segments = u.pathname.split('/').filter(Boolean);
    if (segments.length === 4 && segments[0] === 'api' && segments[1] === 'vps' && segments[3] === 'ssh') {
      let instanceId = segments[2];
      try {
        instanceId = decodeURIComponent(instanceId);
      } catch {
        // Keep the encoded segment; the downstream lookup will fail safely.
      }

      return { isSshPath: true, instanceId, pathname: u.pathname };
    }
  } catch {
    // ignore
  }
  return { isSshPath: false, instanceId: null, pathname: url };
}

function rejectUpgrade(socket: Duplex, statusCode: number, reasonPhrase: string) {
  if (socket.destroyed) return;

  try {
    socket.write(
      `HTTP/1.1 ${statusCode} ${reasonPhrase}\r\n` +
        'Connection: close\r\n' +
        'Content-Length: 0\r\n' +
        '\r\n',
    );
  } catch {
    // ignore write failures while rejecting the upgrade
  } finally {
    socket.destroy();
  }
}

function closeReasonText(reason: Buffer): string | undefined {
  const text = reason.toString('utf8').trim();
  return text || undefined;
}

function send(ws: WebSocket, payload: any) {
  try {
    ws.send(JSON.stringify(payload));
  } catch (err) {
    console.warn('WS send error:', err);
  }
}

async function handleSshConnection(ws: WebSocket, req: SshIncomingMessage) {
  const url = req.url;
  const parsedPath = parsePath(url);
  const instanceId = req.sshInstanceId || parsedPath.instanceId;
  const requestId = req.sshRequestId || makeRequestId();
  const remoteAddress = req.socket.remoteAddress;
  let ssh: SSHClient | null = null;
  let shellStream: any = null;
  let resourcesClosed = false;

  const closeResources = () => {
    if (resourcesClosed) return;
    resourcesClosed = true;
    try { shellStream?.end(); } catch {}
    try { ssh?.end(); } catch {}
  };

  const closeAll = (code = 1000, reason = 'Session closed') => {
    closeResources();
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      try { ws.close(code, reason); } catch {}
    }
  };

  ws.on('close', (code, reason) => {
    logInfo('SSH websocket closed', {
      requestId,
      instanceId,
      closeCode: code,
      closeReason: closeReasonText(reason),
    });
    closeResources();
  });

  ws.on('error', (err) => {
    logWarn('SSH websocket error', {
      requestId,
      instanceId,
      error: safeErrorMessage(err),
    });
    closeAll(1011, 'ws-error');
  });

  try {
    if (!instanceId) {
      logWarn('SSH websocket missing instance id', { requestId, remoteAddress });
      send(ws, { type: 'error', message: 'Invalid SSH path' });
      closeAll(1008, 'invalid-ssh-path');
      return;
    }

    logInfo('SSH websocket connection accepted', {
      requestId,
      instanceId,
      remoteAddress,
      host: req.headers.host,
      origin: req.headers.origin,
    });

    const token = getTokenFromWsRequest(req);
    const user = await authenticateWs(token, req);
    if (!user || !user.organizationId) {
      logWarn('SSH websocket auth rejected', { requestId, instanceId, remoteAddress });
      send(ws, { type: 'error', message: 'Unauthorized' });
      closeAll(1008, 'unauthorized');
      return;
    }

    // Permission is checked after lookup so App Platform hidden rows can
    // accept platform_manage without changing the VPS vps_view path.
    let instRes;
    try {
      instRes =
        user.role === "admin"
          ? await query("SELECT * FROM vps_instances WHERE id = $1", [instanceId])
          : await query(
              "SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2",
              [instanceId, user.organizationId],
            );
    } catch (err) {
      logWarn('SSH instance lookup failed', {
        requestId,
        instanceId,
        error: safeErrorMessage(err),
      });
      send(ws, { type: 'error', message: 'Instance lookup failed' });
      closeAll(1011, 'instance-lookup-error');
      return;
    }

    if (instRes.rows.length === 0) {
      logWarn('SSH instance not found or not authorized', { requestId, instanceId });
      send(ws, { type: 'error', message: 'Instance not found' });
      closeAll(1008, 'instance-not-found');
      return;
    }
    const instanceRow = instRes.rows[0];

    if (user.role !== 'admin') {
      const platformRow = isPlatformIncludedConfig(instanceRow.configuration);
      const needed = platformRow ? 'platform_manage' : 'vps_view';
      const allowed = await RoleService.checkPermission(
        user.id,
        user.organizationId,
        needed,
      );
      if (!allowed) {
        logWarn('SSH websocket permission denied', { requestId, instanceId, remoteAddress, needed });
        send(ws, { type: 'error', message: 'Insufficient permissions' });
        closeAll(1008, 'forbidden');
        return;
      }
    }

    // Resolve IP
    let ip: string | null = instanceRow.ip_address || null;
    if (!ip) {
      try {
        const providerId = Number(instanceRow.provider_instance_id);
        if (Number.isFinite(providerId)) {
          const detail = await linodeService.getLinodeInstance(providerId);
          ip = Array.isArray(detail.ipv4) && detail.ipv4.length > 0 ? detail.ipv4[0] : null;
        }
      } catch (err) {
        logWarn('Failed to resolve IP for SSH', {
          requestId,
          instanceId,
          error: safeErrorMessage(err),
        });
      }
    }
    if (!ip) {
      // In rescue mode for Linode instances, the bridge may use the LISH SSH
      // gateway transport (which doesn't need the VPS public IP). Only bail
      // on missing IP for the direct-IP paths.
      const isLinodeRescue =
        Boolean((instanceRow as any).rescue_active) &&
        (instanceRow.provider_type ?? 'linode') === 'linode';
      if (!isLinodeRescue) {
        logWarn('SSH instance has no reachable IP address', { requestId, instanceId });
        send(ws, { type: 'error', message: 'IP address unavailable' });
        closeAll(1011, 'ip-unavailable');
        return;
      }
      // LISH transport will be attempted below; if LISH_SSH_* isn't
      // configured, the direct-IP rescue fallback will fail with a clearer
      // SSH connect error than a bare "IP unavailable".
    }

    const rowsDefault = 30;
    const colsDefault = 120;
    let initialRows = rowsDefault;
    let initialCols = colsDefault;
    try {
      const u = new URL(url || '', 'http://localhost');
      initialRows = parseInt(u.searchParams.get('rows') || String(rowsDefault), 10);
      initialCols = parseInt(u.searchParams.get('cols') || String(colsDefault), 10);
    } catch {}

    // Extract encrypted credential. In rescue mode, the platform injects a
    // known credential into the recovery environment via Lish-via-SSH: either
    // the customer-supplied password (rescue_password_enc) or a per-instance
    // ed25519 keypair (rescue_ssh_private_key_enc). Branch on rescue_active
    // so the bridge uses the rescue-specific credential.
    const isRescue = Boolean((instanceRow as any).rescue_active);
    const configObj = instanceRow.configuration || {};
    const sshAuth = vpsSshAuthFromConfiguration(configObj);
    const username = isRescue ? 'root' : sshAuth.user;
    let password: string | undefined = undefined;
    let privateKey: Buffer | undefined = undefined;

    // LISH-via-SSH transport. When the instance is in rescue mode and the
    // platform has LISH credentials configured, connect the terminal to the
    // Linode's serial console via the regional LISH SSH gateway instead of
    // SSHing to the VPS public IP. The LISH gateway uses public-key auth
    // (LISH_SSH_USERNAME + LISH_SSH_PRIVATE_KEY) and does not require the
    // customer to be logged into Linode. After the shell opens we write
    // `<linode-label>\n` to attach to the right Linode's serial console.
    let useLishTransport = false;
    let lishGatewayHost: string | null = null;
    let lishLabel: string | null = null;
    // Resolved Linode region for the LISH connection; hoisted to this scope so
    // the hostVerifier at the ssh.connect() call site can pin the gateway key.
    let lishRegion: string | null = null;

    if (isRescue && (instanceRow.provider_type ?? 'linode') === 'linode') {
      if (config.LISH_SSH_USERNAME && config.LISH_SSH_PRIVATE_KEY) {
        // Resolve region from the configuration JSONB (set at creation). Fall
        // back to a live Linode API lookup if missing — same pattern as
        // runLishBootstrap in linodeService.
        let region = String(configObj?.region || '').trim();
        let label = String(instanceRow.label || '').trim();
        const providerInstanceId = Number(instanceRow.provider_instance_id);
        if ((!region || !label) && Number.isFinite(providerInstanceId)) {
          try {
            const detail = await linodeService.getLinodeInstance(providerInstanceId);
            if (!region) region = String(detail.region || '').trim();
            if (!label) label = String(detail.label || '').trim();
          } catch (err) {
            logWarn('Failed to fetch Linode detail for LISH transport', {
              requestId,
              instanceId,
              error: safeErrorMessage(err),
            });
          }
        }
        const gateway = region ? linodeService.getLishGatewayHost(region) : null;
        if (gateway && label) {
          useLishTransport = true;
          lishGatewayHost = gateway;
          lishLabel = label;
          lishRegion = region;
        } else {
          logWarn('LISH transport requested but region/label unresolved', {
            requestId,
            instanceId,
            region,
            hasLabel: Boolean(label),
          });
        }
      } else {
        logWarn('Rescue mode active but LISH_SSH_* not configured; falling back to direct-IP rescue SSH', {
          requestId,
          instanceId,
        });
      }
    }

    if (useLishTransport) {
      // LISH transport: use the platform's LISH key, ignore rescue creds.
      try {
        privateKey = Buffer.from(toSsh2PrivateKey(config.LISH_SSH_PRIVATE_KEY!), 'utf8');
      } catch (err) {
        logWarn('Failed to convert LISH SSH private key', {
          requestId,
          instanceId,
          error: safeErrorMessage(err),
        });
      }
    } else if (isRescue) {
      const rescueEnc = (instanceRow as any).rescue_password_enc;
      const rescueKeyEnc = (instanceRow as any).rescue_ssh_private_key_enc;
      if (rescueEnc) {
        try {
          password = decryptSecret(String(rescueEnc));
        } catch (err) {
          logWarn('Failed to decrypt rescue SSH password', {
            requestId,
            instanceId,
            error: safeErrorMessage(err),
          });
        }
      } else if (rescueKeyEnc) {
        try {
          privateKey = Buffer.from(
            toSsh2PrivateKey(decryptSecret(String(rescueKeyEnc))),
            'utf8',
          );
        } catch (err) {
          logWarn('Failed to decrypt or convert rescue SSH private key', {
            requestId,
            instanceId,
            error: safeErrorMessage(err),
          });
        }
      }
      if (!password && !privateKey) {
        logWarn('SSH bridge opened in rescue mode without a usable credential', {
          requestId,
          instanceId,
        });
        send(ws, {
          type: 'error',
          message: 'No rescue SSH credential is set. Re-enter Rescue Mode with a password (or let the platform auto-generate one).',
        });
        closeAll(1011, 'no-rescue-credential');
        return;
      }
    } else {
      // Preferred over password when both exist (App Platform servers carry
      // both -- a per-server ed25519 key injected at boot via authorized_keys,
      // plus the Linode-required root password as a fallback). Stored keys may
      // still be PKCS#8 ed25519; toSsh2PrivateKey rewrites those for ssh2.
      if (sshAuth.privateKeyEnc) {
        try {
          privateKey = Buffer.from(
            toSsh2PrivateKey(decryptSecret(String(sshAuth.privateKeyEnc), 'ssh')),
            'utf8',
          );
        } catch (err) {
          logWarn('Failed to decrypt or convert stored SSH private key', {
            requestId,
            instanceId,
            error: safeErrorMessage(err),
          });
        }
      }
      if (!privateKey && sshAuth.passwordEnc) {
        try {
          password = decryptSecret(String(sshAuth.passwordEnc));
        } catch (err) {
          logWarn('Failed to decrypt stored SSH password', {
            requestId,
            instanceId,
            error: safeErrorMessage(err),
          });
        }
      }
    }

    ssh = new SSHClient();

    ssh.on('ready', () => {
      logInfo('SSH client ready', { requestId, instanceId });
      send(ws, { type: 'status', message: 'ssh-ready' });
      ssh?.shell({ term: 'xterm-256color', rows: initialRows, cols: initialCols }, (err, stream) => {
        if (err) {
          logWarn('SSH shell failed to start', {
            requestId,
            instanceId,
            error: safeErrorMessage(err),
          });
          send(ws, { type: 'error', message: 'Failed to start shell: ' + (err as Error).message });
          closeAll(1011, 'shell-error');
          return;
        }
        shellStream = stream;
        logInfo('SSH shell started', { requestId, instanceId });
        send(ws, { type: 'connected' });

        // LISH transport: write the Linode label as the first line so the
        // gateway attaches to the right Linode's serial console. The gateway
        // echoes its menu first, then attaches on the label match.
        if (useLishTransport && lishLabel) {
          try { stream.write(`${lishLabel}\n`); } catch {}
        }

        stream.on('close', () => {
          logInfo('SSH shell closed', { requestId, instanceId });
          send(ws, { type: 'close', message: 'Shell closed' });
          closeAll(1000, 'shell-closed');
        });
        stream.on('data', (data: Buffer) => {
          ws.send(JSON.stringify({ type: 'output', data: data.toString('utf8') }));
        });
        stream.stderr?.on('data', (data: Buffer) => {
          ws.send(JSON.stringify({ type: 'output', data: data.toString('utf8') }));
        });
      });
    }).on('error', (err) => {
      logWarn('SSH client error', {
        requestId,
        instanceId,
        error: safeErrorMessage(err),
      });
      send(ws, { type: 'error', message: 'SSH error: ' + (err as Error).message });
      closeAll(1011, 'ssh-error');
    }).on('end', () => {
      logInfo('SSH client ended', { requestId, instanceId });
      send(ws, { type: 'close', message: 'SSH ended' });
      closeAll(1000, 'ssh-ended');
    });

    try {
      const connectHost = useLishTransport ? lishGatewayHost! : ip;
      const connectUsername = useLishTransport ? config.LISH_SSH_USERNAME! : username;
      logInfo('Connecting SSH client', {
        requestId,
        instanceId,
        host: connectHost,
        username: connectUsername,
        transport: useLishTransport ? 'lish-gateway' : 'direct-ip',
        authMethod: password ? 'password' : privateKey ? 'privateKey' : 'none',
      });
      ssh.connect({
        host: connectHost,
        port: 22,
        username: connectUsername,
        password: useLishTransport ? undefined : password,
        privateKey,
        readyTimeout: 25000,
        keepaliveInterval: 15000,
        keepaliveCountMax: 6,
        // Pin the LISH gateway host key against configured fingerprints. When
        // no fingerprints are set, getLishHostVerifier logs a warning and
        // accepts (fail-closed only if LISH_HOST_KEYS_REQUIRED=true).
        hostVerifier: useLishTransport ? getLishHostVerifier(lishRegion) : undefined,
      });
    } catch (err) {
      logWarn('SSH connect threw synchronously', {
        requestId,
        instanceId,
        error: safeErrorMessage(err),
      });
      send(ws, { type: 'error', message: 'SSH connect failed: ' + (err as Error).message });
      closeAll(1011, 'connect-failed');
      return;
    }

    ws.on('message', (message: Buffer) => {
      let payload: WSMessage | null = null;
      try {
        payload = JSON.parse(message.toString('utf8')) as WSMessage;
      } catch {}
      if (!payload) return;
      if (payload.type === 'input') {
        const text = payload.data || '';
        if (shellStream) {
          try { shellStream.write(text); } catch {}
        }
      } else if (payload.type === 'resize') {
        const rows = payload.rows || initialRows;
        const cols = payload.cols || initialCols;
        try { shellStream?.setWindow(rows, cols, 0, 0); } catch {}
      }
    });
  } catch (err) {
    logWarn('SSH websocket setup failed', {
      requestId,
      instanceId,
      error: safeErrorMessage(err),
    });
    send(ws, { type: 'error', message: 'SSH websocket setup failed' });
    closeAll(1011, 'setup-error');
  }
}

export function initSSHBridge(server: Server) {
  const wss = new WebSocketServer({ noServer: true });
  console.log('[ssh-bridge] WebSocket SSH bridge initialized');

  server.on('upgrade', (req: SshIncomingMessage, socket, head) => {
    const parsedPath = parsePath(req.url);

    if (!parsedPath.isSshPath || !parsedPath.instanceId) {
      // Not an SSH upgrade — let other upgrade handlers (e.g. the OpenClaw
      // chat bridge) claim this path. Returning without destroying the socket
      // preserves the Node convention that multiple 'upgrade' listeners can
      // coexist; only the one that calls wss.handleUpgrade completes it.
      return;
    }

    req.sshRequestId = makeRequestId();
    req.sshInstanceId = parsedPath.instanceId;
    logInfo('SSH upgrade received', {
      requestId: req.sshRequestId,
      instanceId: req.sshInstanceId,
      remoteAddress: req.socket.remoteAddress,
      host: req.headers.host,
      origin: req.headers.origin,
    });

    try {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch (err) {
      logWarn('SSH upgrade failed', {
        requestId: req.sshRequestId,
        instanceId: req.sshInstanceId,
        error: safeErrorMessage(err),
      });
      rejectUpgrade(socket, 500, 'Internal Server Error');
    }
  });

  wss.on('connection', (ws, req) => {
    void handleSshConnection(ws, req as SshIncomingMessage);
  });
}
