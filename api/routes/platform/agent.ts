import fs from 'fs';
import path from 'path';
import express, { type Request, type Response } from 'express';
import { query } from '../../lib/database.js';
import { config } from '../../config/index.js';
import { generateOpaqueToken, hashPlatformToken, tokensMatch } from '../../lib/platformTokens.js';
import { disconnectAgent } from '../../services/platformAgentBridge.js';

const router = express.Router();

function enrollFromReq(req: Request): string {
  return req.header('x-platform-enroll') || req.header('X-Platform-Enroll') || '';
}

async function loadValidEnroll(serverId: string, token: string) {
  const row = (await query(
    `SELECT c.*, s.deploy_type, s.status
     FROM platform_agent_credentials c
     JOIN platform_servers s ON s.id = c.server_id
     WHERE c.server_id = $1`,
    [serverId],
  )).rows[0];
  if (!row) return null;
  if (row.enroll_expires_at && new Date(row.enroll_expires_at).getTime() < Date.now()) return null;
  if (!tokensMatch(token, row.enroll_token_hash)) return null;
  return row;
}

router.get('/agent/bootstrap.sh', async (req: Request, res: Response) => {
  const serverId = String(req.query.serverId || '');
  const token = enrollFromReq(req);
  if (!serverId || !token) {
    return res.status(401).type('text/plain').send('enroll token required\n');
  }
  const cred = await loadValidEnroll(serverId, token);
  if (!cred) {
    return res.status(401).type('text/plain').send('invalid or expired enroll token\n');
  }
  const panelUrl = String(config.CLIENT_URL || '').replace(/\/$/, '');
  const script = `#!/bin/bash
set -euxo pipefail
PANEL_URL="${panelUrl}"
SERVER_ID="${serverId}"
ENROLL_TOKEN="${token}"
DEPLOY_TYPE="${cred.deploy_type}"
mkdir -p /opt/skypanel-agent /etc
curl -fsSL -H "X-Platform-Enroll: \${ENROLL_TOKEN}" "\${PANEL_URL}/api/platform/agent/bundle.js?serverId=\${SERVER_ID}" -o /opt/skypanel-agent/agent.mjs
curl -fsSL -H "X-Platform-Enroll: \${ENROLL_TOKEN}" "\${PANEL_URL}/api/platform/agent/unit?serverId=\${SERVER_ID}" -o /etc/systemd/system/gvpscloud-agent.service
curl -fsSL -H "X-Platform-Enroll: \${ENROLL_TOKEN}" "\${PANEL_URL}/api/platform/agent/enroll" \\
  -H "Content-Type: application/json" \\
  -d "{\\"serverId\\":\\"\${SERVER_ID}\\",\\"enrollToken\\":\\"\${ENROLL_TOKEN}\\"}" > /tmp/skypanel-enroll.json
DEVICE_TOKEN=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/skypanel-enroll.json','utf8')).deviceToken)")
cat > /etc/skypanel-agent.env <<EOF
PANEL_URL=\${PANEL_URL}
SERVER_ID=\${SERVER_ID}
DEVICE_TOKEN=\${DEVICE_TOKEN}
DEPLOY_TYPE=\${DEPLOY_TYPE}
EOF
chmod 600 /etc/skypanel-agent.env
# Start the new unit first. Reinstall runs as a child of the old unit
# (KillMode=control-group); disable --now skypanel-agent before this
# would kill bootstrap and leave gvpscloud-agent never started.
systemctl daemon-reload
systemctl enable gvpscloud-agent
# Never block on systemctl restart from inside gvpscloud-agent: systemd
# would SIGTERM this cgroup and deadlock with the bash waiting on restart.
# First boot (unit inactive) can start immediately. A live unit is bounced
# by a oneshot 2s later so this script can exit and emit job.result.
if systemctl is-active --quiet gvpscloud-agent; then
  systemd-run --no-block --collect --on-active=2s /bin/systemctl restart gvpscloud-agent
else
  systemctl restart gvpscloud-agent
fi
systemctl disable --now skypanel-agent || true
rm -f /etc/systemd/system/skypanel-agent.service
systemctl daemon-reload
rm -f /tmp/skypanel-enroll.json
`;
  res.type('text/plain').send(script);
});

router.get('/agent/bundle.js', async (req: Request, res: Response) => {
  const serverId = String(req.query.serverId || '');
  const token = enrollFromReq(req);
  const cred = serverId && token ? await loadValidEnroll(serverId, token) : null;
  if (!cred) return res.status(401).type('text/plain').send('unauthorized\n');
  const distPath = path.join(process.cwd(), 'agent', 'dist', 'agent.mjs');
  if (!fs.existsSync(distPath)) {
    return res.status(503).type('text/plain').send('agent bundle missing; run npm run agent:build\n');
  }
  res.type('application/javascript').send(fs.readFileSync(distPath, 'utf8'));
});

router.get('/agent/unit', async (req: Request, res: Response) => {
  const serverId = String(req.query.serverId || '');
  const token = enrollFromReq(req);
  const cred = serverId && token ? await loadValidEnroll(serverId, token) : null;
  if (!cred) return res.status(401).type('text/plain').send('unauthorized\n');
  const filePath = path.join(process.cwd(), 'agent', 'skypanel-agent.service');
  res.type('text/plain').send(fs.readFileSync(filePath, 'utf8'));
});

router.post('/agent/enroll', async (req: Request, res: Response) => {
  const serverId = String(req.body?.serverId || req.query.serverId || '');
  const token = String(req.body?.enrollToken || enrollFromReq(req) || '');
  if (!serverId || !token) {
    return res.status(400).json({ error: 'serverId and enrollToken required' });
  }
  const cred = await loadValidEnroll(serverId, token);
  if (!cred) {
    return res.status(401).json({ error: 'invalid or expired enroll token' });
  }
  const deviceToken = generateOpaqueToken(32);
  const rotated = await query(
    `UPDATE platform_agent_credentials
     SET enroll_used_at = now(),
         device_token_hash = $2,
         token_rotated_at = now(),
         updated_at = now()
     WHERE server_id = $1
       AND enroll_token_hash IS NOT NULL
       AND (enroll_expires_at IS NULL OR enroll_expires_at > now())
     RETURNING server_id`,
    [serverId, hashPlatformToken(deviceToken)],
  );
  if (rotated.rows.length === 0) {
    return res.status(409).json({ error: 'enroll token already used' });
  }
  disconnectAgent(serverId, 'enroll-rotated');
  await query(
    `UPDATE platform_servers
     SET agent_enrolled_at = now(), status = 'installing', updated_at = now()
     WHERE id = $1 AND status IN ('provisioning', 'installing', 'degraded', 'ready')`,
    [serverId],
  );
  res.json({
    deviceToken,
    panelUrl: String(config.CLIENT_URL || '').replace(/\/$/, ''),
    deployType: cred.deploy_type,
  });
});

export default router;
