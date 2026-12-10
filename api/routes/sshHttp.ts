import { Router, Response } from 'express';
import { authenticateToken, requireOrganization, AuthenticatedRequest } from '../middleware/auth.js';
import { requireLinodeProductForUsers } from '../middleware/vpsHosting.js';
import { config } from '../config/index.js';
import { query } from '../lib/database.js';
import { linodeService } from '../services/linodeService.js';
import { decryptSecret } from '../lib/crypto.js';
import { RoleService } from '../services/roles.js';
import { isPlatformIncludedConfig, vpsSshAuthFromConfiguration } from '../lib/platformInstance.js';
import { Client as SSHClient } from 'ssh2';
import crypto from 'crypto';
import { getLishHostVerifier } from '../services/sshHostKeys.js';
import { sendSafeErrorResponse } from '../lib/errorHandling.js';
import { toSsh2PrivateKey } from '../lib/rescueKey.js';

const router = Router();

router.use(authenticateToken, requireOrganization, requireLinodeProductForUsers);

interface SshSession {
  id: string;
  userId: string;
  instanceId: string;
  ssh: SSHClient;
  stream: any;
  sseResponses: Set<Response>;
  createdAt: number;
  lastActivity: number;
  outputBuffer: string[];
  outputBufferSize: number;
  rows: number;
  cols: number;
}

const sessions = new Map<string, SshSession>();
const MAX_SESSIONS_PER_USER = 3;
const MAX_BUFFER_SIZE = 512 * 1024;
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_TOTAL_SESSIONS = 100;

const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [sessionId, session] of sessions) {
    if (now - session.lastActivity > SESSION_TIMEOUT_MS) {
      cleanupSession(sessionId);
    }
  }
}, 60 * 1000);
cleanupInterval.unref();

function cleanupSession(sessionId: string) {
  const session = sessions.get(sessionId);
  if (!session) return;
  try { session.stream?.end(); } catch {}
  try { session.ssh?.end(); } catch {}
  for (const res of session.sseResponses) {
    try { res.end(); } catch {}
  }
  sessions.delete(sessionId);
}

function addOutput(session: SshSession, data: string) {
  session.outputBuffer.push(data);
  session.outputBufferSize += data.length;
  while (session.outputBufferSize > MAX_BUFFER_SIZE && session.outputBuffer.length > 1) {
    const removed = session.outputBuffer.shift()!;
    session.outputBufferSize -= removed.length;
  }
  for (const res of session.sseResponses) {
    try {
      res.write(`data: ${JSON.stringify({ type: 'output', data })}\n\n`);
    } catch {}
  }
}

function sendEvent(res: Response, event: Record<string, any>) {
  try {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  } catch {}
}

interface ConnectBody {
  rows?: number;
  cols?: number;
}

router.post('/:id/ssh/connect', async (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user?.id || !user.organizationId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const hasVpsViewPermission = await RoleService.checkPermission(user.id, user.organizationId, 'vps_view');
  const hasPlatformManagePermission = await RoleService.checkPermission(user.id, user.organizationId, 'platform_manage');
  if (!hasVpsViewPermission && !hasPlatformManagePermission) {
    return res.status(403).json({ error: 'Insufficient permissions' });
  }

  const instanceId = req.params.id;
  const { rows: requestedRows, cols: requestedCols } = (req.body || {}) as ConnectBody;
  const rows = requestedRows || 30;
  const cols = requestedCols || 120;

  const userSessionCount = Array.from(sessions.values()).filter(s => s.userId === user.id).length;
  if (userSessionCount >= MAX_SESSIONS_PER_USER) {
    return res.status(429).json({ error: 'Too many active SSH sessions. Please disconnect one first.' });
  }

  if (sessions.size >= MAX_TOTAL_SESSIONS) {
    return res.status(503).json({ error: 'Server is at maximum session capacity. Please try again later.' });
  }

  let instRes;
  try {
    instRes = user.role === 'admin'
      ? await query('SELECT * FROM vps_instances WHERE id = $1', [instanceId])
      : await query('SELECT * FROM vps_instances WHERE id = $1 AND organization_id = $2', [instanceId, user.organizationId]);
  } catch (err) {
    return res.status(500).json({ error: 'Instance lookup failed' });
  }

  if (instRes.rows.length === 0) {
    return res.status(404).json({ error: 'Instance not found' });
  }

  const instanceRow = instRes.rows[0];
  const platformRow = isPlatformIncludedConfig(instanceRow.configuration);
  if (user.role !== 'admin') {
    if (platformRow && !hasPlatformManagePermission) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    if (!platformRow && !hasVpsViewPermission) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
  }

  let ip: string | null = instanceRow.ip_address || null;
  if (!ip) {
    try {
      const providerId = Number(instanceRow.provider_instance_id);
      if (Number.isFinite(providerId)) {
        const detail = await linodeService.getLinodeInstance(providerId);
        ip = Array.isArray(detail.ipv4) && detail.ipv4.length > 0 ? detail.ipv4[0] : null;
      }
    } catch {}
  }

  // In rescue mode for Linode instances, the bridge may use the LISH SSH
  // gateway transport (which doesn't need the VPS public IP). Only bail on
  // missing IP for the direct-IP paths.
  const isLinodeRescuePre = Boolean((instanceRow as any).rescue_active) &&
    (instanceRow.provider_type ?? 'linode') === 'linode';
  if (!ip && !isLinodeRescuePre) {
    return res.status(400).json({ error: 'IP address unavailable' });
  }

  // In rescue mode, the platform injects a known credential into the recovery
  // environment via Lish-via-SSH: either the customer-supplied password
  // (rescue_password_enc) or a per-instance ed25519 keypair
  // (rescue_ssh_private_key_enc). Use whichever is present.
  const isRescue = Boolean((instanceRow as any).rescue_active);
  const configObj = instanceRow.configuration || {};
  const sshAuth = vpsSshAuthFromConfiguration(configObj);
  const username = isRescue ? 'root' : sshAuth.user;
  let password: string | undefined;
  let privateKey: Buffer | undefined;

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
      let region = String(configObj?.region || '').trim();
      let label = String(instanceRow.label || '').trim();
      const providerInstanceId = Number(instanceRow.provider_instance_id);
      if ((!region || !label) && Number.isFinite(providerInstanceId)) {
        try {
          const detail = await linodeService.getLinodeInstance(providerInstanceId);
          if (!region) region = String(detail.region || '').trim();
          if (!label) label = String(detail.label || '').trim();
        } catch {}
      }
      const gateway = region ? linodeService.getLishGatewayHost(region) : null;
      if (gateway && label) {
        useLishTransport = true;
        lishGatewayHost = gateway;
        lishLabel = label;
        lishRegion = region;
      }
    }
  }

  if (useLishTransport) {
    try {
      privateKey = Buffer.from(toSsh2PrivateKey(config.LISH_SSH_PRIVATE_KEY!), 'utf8');
    } catch {}
  } else if (isRescue) {
    const rescueEnc = (instanceRow as any).rescue_password_enc;
    const rescueKeyEnc = (instanceRow as any).rescue_ssh_private_key_enc;
    if (rescueEnc) {
      try {
        password = decryptSecret(String(rescueEnc));
      } catch {}
    } else if (rescueKeyEnc) {
      try {
        privateKey = Buffer.from(
          toSsh2PrivateKey(decryptSecret(String(rescueKeyEnc))),
          'utf8',
        );
      } catch {}
    }
    if (!password && !privateKey) {
      return res.status(400).json({
        error: 'No rescue SSH credential is set. Re-enter Rescue Mode with a password (or let the platform auto-generate one).',
      });
    }
  } else {
    if (sshAuth.privateKeyEnc) {
      try {
        privateKey = Buffer.from(
          toSsh2PrivateKey(decryptSecret(String(sshAuth.privateKeyEnc), 'ssh')),
          'utf8',
        );
      } catch {}
    }
    if (!privateKey && sshAuth.passwordEnc) {
      try {
        password = decryptSecret(String(sshAuth.passwordEnc));
      } catch {}
    }
  }

  const sessionId = crypto.randomUUID();

  const session: SshSession = {
    id: sessionId,
    userId: user.id,
    instanceId,
    ssh: null as any,
    stream: null,
    sseResponses: new Set(),
    createdAt: Date.now(),
    lastActivity: Date.now(),
    outputBuffer: [],
    outputBufferSize: 0,
    rows,
    cols,
  };

  sessions.set(sessionId, session);

  try {
    const ssh = new SSHClient();

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('SSH connection timed out'));
      }, 25000);

      ssh.on('ready', () => {
        clearTimeout(timeout);
        ssh.shell({ term: 'xterm-256color', rows, cols }, (err, stream) => {
          if (err) {
            reject(err);
            return;
          }
          session.ssh = ssh;
          session.stream = stream;

          // LISH transport: write the Linode label as the first line so the
          // gateway attaches to the right Linode's serial console. The gateway
          // echoes its menu first, then attaches on the label match.
          if (useLishTransport && lishLabel) {
            try { stream.write(`${lishLabel}\n`); } catch {}
          }

          stream.on('close', () => {
            for (const sseRes of session.sseResponses) {
              sendEvent(sseRes, { type: 'close', message: 'Shell closed' });
            }
            cleanupSession(sessionId);
          });

          stream.on('data', (data: Buffer) => {
            session.lastActivity = Date.now();
            addOutput(session, data.toString('utf8'));
          });

          stream.stderr?.on('data', (data: Buffer) => {
            session.lastActivity = Date.now();
            addOutput(session, data.toString('utf8'));
          });

          resolve();
        });
      });

      ssh.on('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });

      ssh.connect({
        host: useLishTransport ? lishGatewayHost! : ip,
        port: 22,
        username: useLishTransport ? config.LISH_SSH_USERNAME! : username,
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
    });
  } catch (err: any) {
    cleanupSession(sessionId);
    console.error('SSH connection failed:', err);
    return sendSafeErrorResponse(res, err, 500, {
      fallbackMessage: 'SSH connection failed',
    });
  }

  return res.json({ sessionId, status: 'connected' });
});

interface StreamRequest extends AuthenticatedRequest {
  params: { id: string; sessionId: string };
}

router.get('/:id/ssh/:sessionId/stream', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user?.id) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { sessionId } = req.params as { sessionId: string };
  const session = sessions.get(sessionId);

  if (!session || session.userId !== user.id) {
    return res.status(404).json({ error: 'Session not found' });
  }

  if (!session.ssh || !session.stream) {
    return res.status(410).json({ error: 'Session expired' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');

  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);

  for (const buffered of session.outputBuffer) {
    res.write(`data: ${JSON.stringify({ type: 'output', data: buffered })}\n\n`);
  }

  session.sseResponses.add(res);
  session.lastActivity = Date.now();

  const heartbeatInterval = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeatInterval);
    }
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeatInterval);
    session.sseResponses.delete(res);
    session.lastActivity = Date.now();
  });

  res.on('close', () => {
    clearInterval(heartbeatInterval);
    session.sseResponses.delete(res);
    session.lastActivity = Date.now();
  });
});

interface InputBody {
  type: 'input' | 'ping';
  data?: string;
}

router.post('/:id/ssh/:sessionId/input', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user?.id) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { sessionId } = req.params as { sessionId: string };
  const session = sessions.get(sessionId);

  if (!session || session.userId !== user.id) {
    return res.status(404).json({ error: 'Session not found' });
  }

  if (!session.stream) {
    return res.status(410).json({ error: 'Session expired' });
  }

  const body = req.body as InputBody;
  if (body?.type === 'input' && typeof body.data === 'string') {
    try {
      session.stream.write(body.data);
      session.lastActivity = Date.now();
    } catch {
      return res.status(500).json({ error: 'Failed to write to SSH stream' });
    }
  }

  return res.json({ ok: true });
});

interface ResizeBody {
  rows: number;
  cols: number;
}

router.post('/:id/ssh/:sessionId/resize', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user?.id) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { sessionId } = req.params as { sessionId: string };
  const session = sessions.get(sessionId);

  if (!session || session.userId !== user.id) {
    return res.status(404).json({ error: 'Session not found' });
  }

  if (!session.stream) {
    return res.status(410).json({ error: 'Session expired' });
  }

  const { rows, cols } = req.body as ResizeBody;
  const newRows = Math.max(1, Math.min(200, Math.floor(rows || session.rows)));
  const newCols = Math.max(1, Math.min(500, Math.floor(cols || session.cols)));

  try {
    session.stream.setWindow(newRows, newCols, 0, 0);
    session.rows = newRows;
    session.cols = newCols;
    session.lastActivity = Date.now();
  } catch {}

  return res.json({ ok: true });
});

router.post('/:id/ssh/:sessionId/disconnect', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user;
  if (!user?.id) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { sessionId } = req.params as { sessionId: string };
  const session = sessions.get(sessionId);

  if (!session || session.userId !== user.id) {
    return res.status(404).json({ error: 'Session not found' });
  }

  cleanupSession(sessionId);
  return res.json({ ok: true });
});

export default router;