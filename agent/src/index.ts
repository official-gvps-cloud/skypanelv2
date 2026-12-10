/**
 * App Platform host agent.
 * Speaks the frozen contract in api/lib/platformAgentProtocol.ts.
 * Builder is the server's deploy_type — never autodetection.
 */
import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import {
  DEFAULT_WEB_PORT,
  DEFAULT_WEB_SERVICE,
  renderCompose,
} from '../../api/lib/platformCompose.js';
import {
  isSafeCaddyBasicAuthUser,
  isSafeCaddyfileToken,
  isSafeCaddyHostname,
} from '../../api/lib/caddyfileSafe.js';
import {
  FIRSTBOOT_LOG_PATH,
  FIRSTBOOT_MISSING_MESSAGE,
  HOST_LOG_DOWNLOAD_TAIL,
  HOST_LOG_SOURCES,
  clampHostLogTail,
} from '../../api/lib/platformHostLogs.js';
import { capPlatformLog, redactPlatformLog } from '../../api/lib/platformLogRedact.js';
import { isSafeDockerImageRef, isSafeDockerImageTarget } from '../../api/lib/platformDockerImage.js';

const AGENT_VERSION = '1.8.1';
const RECONNECT_MIN_MS = 3000;
const RECONNECT_MAX_MS = 30000;
const CONNECT_TIMEOUT_MS = 10000;
const INBOUND_IDLE_MS = 45000;
const PANEL_URL = (process.env.PANEL_URL || '').replace(/\/$/, '');
const SERVER_ID = process.env.SERVER_ID || '';
const DEVICE_TOKEN = process.env.DEVICE_TOKEN || '';
const DEPLOY_TYPE = 'docker';
const APPS_ROOT = '/var/lib/skypanel/apps';
const CADDYFILE = '/etc/caddy/Caddyfile';
const RUN_TIMEOUT_MS = 15 * 60 * 1000;

// App ids arrive from the panel as UUIDs, but every filesystem path (including
// recursive fs.rm targets) is derived from them, so refuse anything that could
// escape APPS_ROOT via traversal or an absolute component before it reaches
// path.join. Defense-in-depth: the panel never sends a customer-controlled id.
function assertAppId(appId) {
  if (typeof appId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(appId)) {
    throw new Error(`Invalid appId: ${JSON.stringify(appId)}`);
  }
  return appId;
}

function appDir(appId) {
  return path.join(APPS_ROOT, assertAppId(appId));
}

function wsUrl() {
  const u = new URL(PANEL_URL);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = '/api/platform/agent';
  u.search = '';
  return u.toString();
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: opts.stdin != null ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
      env: opts.env || process.env,
      cwd: opts.cwd,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
      reject(new Error(`${cmd} ${args.join(' ')} timed out`));
    }, opts.timeoutMs || RUN_TIMEOUT_MS);
    const onOutput = typeof opts.onOutput === 'function' ? opts.onOutput : null;
    child.stdout.on('data', (d) => {
      const chunk = d.toString();
      stdout += chunk;
      if (onOutput) onOutput(chunk);
    });
    child.stderr.on('data', (d) => {
      const chunk = d.toString();
      stderr += chunk;
      if (onOutput) onOutput(chunk);
    });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} ${args.join(' ')} failed (${code}): ${stderr || stdout}`));
    });
    if (opts.stdin != null) {
      child.stdin.write(String(opts.stdin));
      child.stdin.end();
    }
  });
}

function redact(text) {
  return redactPlatformLog(text);
}

function envFileLine(key, value) {
  const escaped = String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '');
  return `${key}="${escaped}"`;
}

function webServiceOf(payload) {
  return String(payload.webService || '').trim() || DEFAULT_WEB_SERVICE;
}

function webPortOf(payload) {
  const port = Number(payload.webPort);
  return Number.isInteger(port) && port > 0 ? port : DEFAULT_WEB_PORT;
}

/**
 * Normalize an admin- or repo-authored compose file: publish only the web
 * service on loopback, apply restart policy and limits. Shared with the
 * control plane so a template validated in the panel renders identically here.
 */
function normalizeCompose(yamlText, payload) {
  return renderCompose(yamlText, {
    webService: payload.webService || null,
    webPort: payload.webPort || null,
    extraPorts: Array.isArray(payload.extraPorts) ? payload.extraPorts : null,
    restartPolicy: payload.restartPolicy || null,
    resources: payload.resources || null,
  });
}

async function dockerOk() {
  try {
    await run('docker', ['info'], { timeoutMs: 20000 });
    return true;
  } catch {
    return false;
  }
}

async function caddyOk() {
  try {
    await run('caddy', ['version'], { timeoutMs: 10000 });
    return true;
  } catch {
    return false;
  }
}

/** Free bytes on the filesystem holding the app data, via `df -kP`. */
async function diskBytes() {
  try {
    const { stdout } = await run('df', ['-kP', APPS_ROOT], { timeoutMs: 10000 });
    const line = String(stdout).trim().split('\n').pop() || '';
    const cols = line.split(/\s+/);
    const totalKb = Number(cols[1]);
    const availKb = Number(cols[3]);
    if (!Number.isFinite(totalKb) || !Number.isFinite(availKb)) return {};
    return { diskTotalBytes: totalKb * 1024, diskFreeBytes: availKb * 1024 };
  } catch {
    return {};
  }
}

async function containerCounts() {
  try {
    const { stdout } = await run('docker', ['ps', '-a', '--format', '{{.State}}'], { timeoutMs: 20000 });
    const states = String(stdout).trim().split('\n').filter(Boolean);
    return {
      containersTotal: states.length,
      containersRunning: states.filter((s) => s === 'running').length,
    };
  } catch {
    return {};
  }
}

/**
 * `os.loadavg()[0]` normalised by core count is a good enough steady-state CPU
 * signal without sampling /proc/stat twice and holding the heartbeat open.
 */
function cpuPercentFromLoad() {
  const cores = Math.max(1, os.cpus()?.length || 1);
  return Math.min(100, Math.round((os.loadavg()[0] / cores) * 1000) / 10);
}

async function hostMetrics() {
  const [disk, counts] = await Promise.all([diskBytes(), containerCounts()]);
  return {
    cpuPercent: cpuPercentFromLoad(),
    memTotalBytes: os.totalmem(),
    memFreeBytes: os.freemem(),
    loadAvg1: Math.round(os.loadavg()[0] * 100) / 100,
    uptimeSeconds: Math.round(os.uptime()),
    ...disk,
    ...counts,
  };
}

async function writeCompose(appId, payload) {
  const dir = appDir(appId);
  await fs.mkdir(dir, { recursive: true });
  const envLines = Object.entries(payload.env || {})
    .map(([k, v]) => envFileLine(k, v))
    .join('\n');
  await fs.writeFile(path.join(dir, '.env'), envLines, { mode: 0o600 });

  let yamlText = payload.composeYaml;
  if (!yamlText) {
    // Generated single-service app: env_file injects the whole .env, which a
    // template cannot rely on (compose only interpolates ${VAR} from it).
    const image = payload.image || `skypanel/${payload.slug}:latest`;
    yamlText = `services:
  ${webServiceOf(payload)}:
    image: ${image}
    env_file: .env
    ports:
      - "127.0.0.1::${webPortOf(payload)}"
`;
  }
  await fs.writeFile(path.join(dir, 'docker-compose.yml'), normalizeCompose(yamlText, payload));
  return dir;
}

/** hostnames.json entries are domain option objects; older writes may be bare strings. */
function normalizeDomainEntry(entry) {
  if (typeof entry === 'string') return { hostname: entry };
  return entry && typeof entry === 'object' ? entry : null;
}

async function rebuildCaddy() {
  const apps = await fs.readdir(APPS_ROOT).catch(() => []);
  const blocks = [];
  for (const appId of apps) {
    // readdir names cannot contain '/', but skip anything the panel would
    // never have created so a stray directory cannot break the rebuild.
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(appId)) continue;
    const hostFile = path.join(APPS_ROOT, appId, 'hostnames.json');
    const portFile = path.join(APPS_ROOT, appId, 'port');
    let domains = [];
    let port = '';
    try {
      const raw = JSON.parse(await fs.readFile(hostFile, 'utf8'));
      domains = (Array.isArray(raw) ? raw : []).map(normalizeDomainEntry).filter(Boolean);
      port = (await fs.readFile(portFile, 'utf8')).trim();
    } catch {
      continue;
    }
    if (!port) continue;
    for (const d of domains) {
      const host = String(d.hostname || '').trim().toLowerCase();
      if (!host || !isSafeCaddyHostname(host)) continue;
      // Caddy auto-provisions HTTPS + HTTP->HTTPS redirect for any real
      // hostname by default — no explicit tls/auto_https directive needed.
      const authUser = typeof d.basicAuthUser === 'string' ? d.basicAuthUser : '';
      const authHash = typeof d.basicAuthHash === 'string' ? d.basicAuthHash : '';
      const authBlock = isSafeCaddyBasicAuthUser(authUser) && isSafeCaddyfileToken(authHash)
        ? `\n  basic_auth {\n    ${authUser} ${authHash}\n  }`
        : '';
      blocks.push(`${host} {
  encode gzip${authBlock}
  reverse_proxy 127.0.0.1:${port}
}`);
      if (d.wwwRedirect) {
        // Whichever form the customer entered is canonical; the other form
        // (www <-> apex) redirects into it.
        const isWww = host.toLowerCase().startsWith('www.');
        const counterpart = isWww ? host.slice(4) : `www.${host}`;
        blocks.push(`${counterpart} {
  redir https://${host}{uri} permanent
}`);
      }
    }
  }
  const body = blocks.length ? blocks.join('\n\n') : ':80 {\n  respond "GVPS App Platform" 200\n}\n';
  await fs.writeFile(CADDYFILE, body);
  await run('systemctl', ['reload', 'caddy']).catch(async () => {
    await run('caddy', ['reload', '--config', CADDYFILE]);
  });
}

/** Local TLS handshake against Caddy's own listener to confirm it actually
 * holds a publicly-trusted certificate for this hostname, rather than
 * trusting the deploy status blindly. Caddy falls back to its own internal
 * CA when ACME issuance fails (e.g. DNS not pointed here yet), and Node
 * rejects that chain by default — exactly the signal we want. */
function checkDomainTls(hostname) {
  return new Promise((resolve) => {
    const socket = tls.connect({
      host: '127.0.0.1',
      port: 443,
      servername: hostname,
      rejectUnauthorized: true,
      timeout: 8000,
    }, () => {
      socket.end();
      resolve({ ok: true });
    });
    socket.on('error', (err) => resolve({ ok: false, error: err.message }));
    socket.on('timeout', () => { socket.destroy(); resolve({ ok: false, error: 'TLS handshake timed out' }); });
  });
}

async function tlsCheck(payload) {
  const hostname = String(payload.hostname || '').trim();
  if (!hostname) throw new Error('hostname is required');
  const result = await checkDomainTls(hostname);
  if (!result.ok) throw new Error(result.error || 'TLS handshake failed');
  return { log: 'certificate ok' };
}

/** Rewrite one app's domain options and reload Caddy, without touching containers. */
async function syncDomains(payload) {
  const appId = String(payload.appId || '');
  if (!appId) throw new Error('appId is required');
  const dir = appDir(appId);
  const domains = Array.isArray(payload.domains) ? payload.domains : [];
  await fs.writeFile(path.join(dir, 'hostnames.json'), JSON.stringify(domains));
  await rebuildCaddy();
  return { log: `synced ${domains.length} domain(s)` };
}

/**
 * Host port Caddy should proxy. Scoped to the declared web service — the
 * fallback scan is filtered by service name so a database sidecar can never
 * be mistaken for the web endpoint.
 */
async function detectPublishedPort(dir, service, containerPort) {
  try {
    const { stdout } = await run('docker', ['compose', 'port', service, String(containerPort)], { cwd: dir, timeoutMs: 30000 });
    const m = String(stdout).match(/:(\d+)\s*$/m);
    if (m) return m[1];
  } catch {
    // fall through to compose ps
  }
  const { stdout } = await run('docker', ['compose', 'ps', '--format', 'json'], { cwd: dir, timeoutMs: 30000 });
  const lines = stdout.trim().split('\n').filter(Boolean);
  for (const line of lines) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (String(row.Service || '') !== service) continue;
    if (Array.isArray(row.Publishers)) {
      for (const pub of row.Publishers) {
        if (pub && pub.PublishedPort && Number(pub.TargetPort) === Number(containerPort)) {
          return String(pub.PublishedPort);
        }
      }
      for (const pub of row.Publishers) {
        if (pub && pub.PublishedPort) return String(pub.PublishedPort);
      }
    }
    const blob = String(row.Ports || '');
    const m = blob.match(/127\.0\.0\.1:(\d+)/) || blob.match(/0\.0\.0\.0:(\d+)/) || blob.match(/:(\d+)->/);
    if (m) return m[1];
  }
  throw new Error(`Could not detect a published port for service "${service}"`);
}

function emitDeployLog(ws, streamId, appId, chunk) {
  if (!ws || !streamId || ws.readyState !== 1) return;
  const data = redact(chunk);
  if (!data) return;
  ws.send(JSON.stringify({ type: 'log.chunk', streamId, appId, data }));
}

async function deploy(payload, ws) {
  if (payload.deploy_type && payload.deploy_type !== DEPLOY_TYPE) {
    throw new Error(`Job deploy_type=${payload.deploy_type} does not match server ${DEPLOY_TYPE}`);
  }
  const streamId = String(payload.deploymentId || '');
  const appId = payload.appId;
  let captured = '';
  const note = (line) => {
    const text = redact(line.endsWith('\n') ? line : `${line}\n`);
    captured = capPlatformLog(captured + text);
    emitDeployLog(ws, streamId, appId, text);
  };
  const step = async (_label, cmd, args, opts = {}) => {
    note(`$ ${cmd} ${args.join(' ')}`);
    try {
      const result = await run(cmd, args, {
        ...opts,
        onOutput: (chunk) => {
          const safe = redact(chunk);
          captured = capPlatformLog(captured + safe);
          emitDeployLog(ws, streamId, appId, safe);
        },
      });
      return result;
    } catch (err) {
      note(err.message || String(err));
      throw err;
    }
  };

  try {
  note(`Starting ${payload.kind || 'app'} deploy`);
  const dir = await writeCompose(payload.appId, payload);

  if (payload.kind === 'image') {
    if (DEPLOY_TYPE !== 'docker') throw new Error('Image deploys require a docker server');
    if (!payload.image || typeof payload.image !== 'string') {
      throw new Error('Image deploy payload is missing an image reference');
    }
    if (payload.registryUser && payload.registryPassword) {
      await step('login', 'docker', ['login', '-u', payload.registryUser, '--password-stdin'], {
        stdin: payload.registryPassword,
        timeoutMs: 60000,
      });
    }
    await step('pull', 'docker', ['pull', payload.image], { cwd: dir });
  } else if (payload.kind === 'git' || payload.gitCloneUrl) {
    if (!payload.gitCloneUrl || typeof payload.gitCloneUrl !== 'string') {
      throw new Error('Git deploy payload is missing a clone URL');
    }
    const work = path.join(dir, 'src');
    await fs.rm(work, { recursive: true, force: true });
    const token = payload.gitToken;
    let cloneUrl = payload.gitCloneUrl;
    if (token && cloneUrl.startsWith('https://')) {
      cloneUrl = cloneUrl.replace('https://', `https://x-access-token:${token}@`);
    }
    const cloneArgs = ['clone', '--depth', '1'];
    if (payload.gitBranch) cloneArgs.push('--branch', payload.gitBranch);
    cloneArgs.push(cloneUrl, work);
    await step('clone', 'git', cloneArgs);
    if (payload.gitSha) {
      // Defense-in-depth: git parses a leading-`--` value as an option, so a
      // crafted gitSha (e.g. --upload-pack=<cmd>) would execute at fetch time.
      if (!/^[0-9a-f]{7,64}$/i.test(payload.gitSha)) {
        throw new Error('Refusing to deploy: gitSha is not a hexadecimal commit SHA');
      }
      await step('fetch', 'git', ['-C', work, 'fetch', '--depth', '1', 'origin', payload.gitSha]);
      await step('checkout', 'git', ['-C', work, 'checkout', payload.gitSha]);
    }
    const dockerfile = payload.dockerfilePath || 'Dockerfile';
    const hasDocker = await fs.access(path.join(work, dockerfile)).then(() => true).catch(() => false);
    const hasCompose = await fs.access(path.join(work, 'docker-compose.yml')).then(() => true).catch(() => false)
      || await fs.access(path.join(work, 'compose.yml')).then(() => true).catch(() => false);
    if (!hasDocker && !hasCompose) {
      throw new Error('Neither Dockerfile nor docker-compose.yml found');
    }
    if (hasCompose && !hasDocker) {
      const composeName = await fs.access(path.join(work, 'docker-compose.yml')).then(() => 'docker-compose.yml').catch(() => 'compose.yml');
      const repoCompose = await fs.readFile(path.join(work, composeName), 'utf8');
      await fs.writeFile(path.join(dir, 'docker-compose.yml'), normalizeCompose(repoCompose, payload));
      note(`Using repository ${composeName}`);
    } else {
      const img = `skypanel-${payload.slug}:latest`;
      await step('build', 'docker', ['build', '-f', path.join(work, dockerfile), '-t', img, work]);
      payload.image = img;
      await writeCompose(payload.appId, payload);
    }
  } else if (payload.kind === 'template') {
    if (DEPLOY_TYPE !== 'docker') throw new Error('Templates require a docker server');
  }

  // Pull first so a redeploy of a floating tag is an actual upgrade. Locally
  // built images have no registry to pull from, hence the tolerated failure.
  if (payload.kind === 'template' || payload.kind === 'image') {
    await step('pull', 'docker', ['compose', 'pull', '--ignore-pull-failures'], { cwd: dir, timeoutMs: 10 * 60 * 1000 })
      .catch((err) => { note(`compose pull failed, continuing: ${err.message}`); });
  }

  await step('up', 'docker', ['compose', 'up', '-d', '--remove-orphans'], { cwd: dir });
  const port = await detectPublishedPort(dir, webServiceOf(payload), webPortOf(payload));
  await fs.writeFile(path.join(dir, 'port'), port);
  const domainEntries = Array.isArray(payload.domains) && payload.domains.length
    ? payload.domains
    : (payload.hostnames || []).map((h) => ({ hostname: h }));
  await fs.writeFile(path.join(dir, 'hostnames.json'), JSON.stringify(domainEntries));
  note('Reloading Caddy');
  await rebuildCaddy();
  note('Deploy finished');
  return { digest: payload.image || `compose:${payload.appId}`, log: redact(captured) };
  } catch (err) {
    err.log = redact(captured);
    throw err;
  }
}

async function stopApp(appId) {
  const dir = appDir(appId);
  await run('docker', ['compose', 'stop'], { cwd: dir });
}

async function startApp(appId) {
  const dir = appDir(appId);
  await run('docker', ['compose', 'start'], { cwd: dir });
}

async function restartApp(appId) {
  const dir = appDir(appId);
  await run('docker', ['compose', 'restart'], { cwd: dir });
}

async function deleteApp(appId) {
  const dir = appDir(appId);
  await run('docker', ['compose', 'down', '--rmi', 'all', '--volumes', '--remove-orphans'], { cwd: dir }).catch(() => {});
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rm(path.join(CRON_DIR, `skypanel-${assertAppId(appId)}`), { force: true });
  await rebuildCaddy();
}

async function logsApp(appId, tail = 200) {
  const dir = appDir(appId);
  const { stdout } = await run('docker', ['compose', 'logs', '--tail', String(tail)], { cwd: dir });
  return redact(stdout);
}

async function reinstall(payload) {
  const panelUrl = String(payload.panelUrl || PANEL_URL).replace(/\/$/, '');
  const enrollToken = String(payload.enrollToken || '');
  if (!enrollToken) throw new Error('enrollToken required');
  const bootstrapUrl = `${panelUrl}/api/platform/agent/bootstrap.sh?serverId=${encodeURIComponent(SERVER_ID)}`;
  await run('bash', ['-lc', 'curl -fsSL -H "X-Platform-Enroll: $ENROLL_TOKEN" "$BOOTSTRAP_URL" | bash'], {
    env: { ...process.env, ENROLL_TOKEN: enrollToken, BOOTSTRAP_URL: bootstrapUrl },
    timeoutMs: 10 * 60 * 1000,
  });
  return { log: 'bootstrap complete' };
}

/**
 * Leftover handler for retired `server.stack.install` jobs (EasyPanel etc.
 * are no longer offered). Keep this so an already-shipped agent does not
 * crash if a queued job still arrives. New jobs are not enqueued.
 */
async function installStack(payload) {
  const script = String(payload.installScript || '').trim();
  if (!script) throw new Error('installScript is required');
  if (payload.claimsWebPorts) {
    await run('systemctl', ['disable', '--now', 'caddy']).catch(() => {});
  }
  const { stdout, stderr } = await run('bash', ['-lc', script], { timeoutMs: 20 * 60 * 1000 });
  return { log: redact(`${stdout}\n${stderr}`.trim()) };
}

async function statsSnapshot() {
  const metrics = await hostMetrics();
  let containers = [];
  try {
    const { stdout } = await run('docker', [
      'stats', '--no-stream', '--format',
      '{{json .}}',
    ], { timeoutMs: 20000 });
    containers = stdout.trim().split('\n').filter(Boolean).map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(Boolean);
  } catch {
    // docker stats unavailable; host metrics alone are still useful
  }
  return { log: JSON.stringify({ host: metrics, containers }) };
}

async function pruneHost() {
  const { stdout, stderr } = await run('docker', ['system', 'prune', '-af'], { timeoutMs: 5 * 60 * 1000 });
  return { log: redact(`${stdout}\n${stderr}`.trim()) };
}

function parseDockerImageRows(stdout) {
  const images = [];
  for (const line of String(stdout).trim().split('\n').filter(Boolean)) {
    try {
      const row = JSON.parse(line);
      images.push({
        id: String(row.ID || row.Id || ''),
        repository: String(row.Repository || ''),
        tag: String(row.Tag || ''),
        size: String(row.Size || ''),
        created: String(row.CreatedSince || row.CreatedAt || ''),
      });
    } catch {
      // skip a malformed docker json line
    }
  }
  return images;
}

async function listHostImages() {
  const { stdout } = await run('docker', ['images', '--format', '{{json .}}'], { timeoutMs: 30000 });
  return { log: JSON.stringify({ images: parseDockerImageRows(stdout) }) };
}

async function pullHostImage(payload) {
  const image = payload.image;
  if (!isSafeDockerImageRef(image)) throw new Error('Invalid image reference');
  const { stdout, stderr } = await run('docker', ['pull', image], { timeoutMs: 10 * 60 * 1000 });
  return { log: redact(`${stdout}\n${stderr}`.trim()) };
}

async function removeHostImage(payload) {
  const target = payload.id || payload.image;
  if (!isSafeDockerImageTarget(target)) throw new Error('Invalid image');
  const { stdout, stderr } = await run('docker', ['rmi', target], { timeoutMs: 2 * 60 * 1000 });
  return { log: redact(`${stdout}\n${stderr}`.trim()) };
}

async function updateHost() {
  const { stdout, stderr } = await run(
    'bash',
    ['-lc', 'DEBIAN_FRONTEND=noninteractive apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade'],
    { timeoutMs: 15 * 60 * 1000 },
  );
  return { log: redact(`${stdout}\n${stderr}`.trim()) };
}

/**
 * Container HEALTHCHECK state, not deploy status. `docker compose ps`'s
 * Health field is empty when the image defines no healthcheck at all —
 * reported as 'none' rather than a false healthy/unhealthy read.
 */
async function appHealth(payload) {
  const appId = String(payload.appId || '');
  if (!appId) throw new Error('appId is required');
  const dir = appDir(appId);
  const service = webServiceOf(payload);
  const { stdout } = await run('docker', ['compose', 'ps', '--format', 'json'], { cwd: dir, timeoutMs: 20000 });
  for (const line of stdout.trim().split('\n').filter(Boolean)) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (String(row.Service || '') !== service) continue;
    return { log: JSON.stringify({ health: String(row.Health || '').toLowerCase() || 'none', state: row.State || 'unknown' }) };
  }
  return { log: JSON.stringify({ health: 'none', state: 'unknown' }) };
}

/** POSIX single-quote a value so the host cron shell (/bin/sh) performs no expansion on it. */
function shSingleQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

const CRON_DIR = '/etc/cron.d';

/** Rewrite this app's cron file from the declared job list (empty list removes it). */
async function syncCrons(payload) {
  const appId = assertAppId(String(payload.appId || ''));
  const file = path.join(CRON_DIR, `skypanel-${appId}`);
  const jobs = Array.isArray(payload.crons) ? payload.crons : [];
  if (jobs.length === 0) {
    await fs.rm(file, { force: true });
    return { log: 'no scheduled tasks' };
  }
  const dir = appDir(appId);
  const lines = jobs
    .filter((c) => c.enabled !== false && c.schedule && c.command)
    .map((c) => {
      const service = String(c.service || webServiceOf(payload)).replace(/[^A-Za-z0-9_.-]/g, '');
      const logFile = `/var/log/skypanel-cron-${appId}.log`;
      return `${c.schedule} root cd ${dir} && /usr/bin/docker compose exec -T ${service} sh -c ${shSingleQuote(c.command)} >> ${logFile} 2>&1`;
    });
  await fs.writeFile(file, `${lines.join('\n')}\n`, { mode: 0o644 });
  return { log: `wrote ${lines.length} cron line(s)` };
}

async function handleJob(job, ws) {
  const payload = job.payload || {};
  if (job.action === 'app.deploy') return deploy(payload, ws);
  if (job.action === 'app.stop') { await stopApp(payload.appId); return {}; }
  if (job.action === 'app.start') { await startApp(payload.appId); return {}; }
  if (job.action === 'app.restart') { await restartApp(payload.appId); return {}; }
  if (job.action === 'app.delete') { await deleteApp(payload.appId); return {}; }
  if (job.action === 'app.logs') { return { log: await logsApp(payload.appId, payload.tail) }; }
  if (job.action === 'server.logs.get') { return { log: await getHostLogs(payload) }; }
  if (job.action === 'app.cron.sync') { return syncCrons(payload); }
  if (job.action === 'app.health') { return appHealth(payload); }
  if (job.action === 'app.domains.sync') { return syncDomains(payload); }
  if (job.action === 'domain.tls_check') { return tlsCheck(payload); }
  if (job.action === 'caddy.reload') { await rebuildCaddy(); return {}; }
  if (job.action === 'health') {
    return { dockerOk: await dockerOk(), caddyOk: await caddyOk() };
  }
  if (job.action === 'agent.reinstall' || job.action === 'agent.update') {
    return reinstall(payload);
  }
  if (job.action === 'server.stack.install') { return installStack(payload); }
  if (job.action === 'server.stats') { return statsSnapshot(); }
  if (job.action === 'server.prune') { return pruneHost(); }
  if (job.action === 'server.images.list') { return listHostImages(); }
  if (job.action === 'server.images.pull') { return pullHostImage(payload); }
  if (job.action === 'server.images.remove') { return removeHostImage(payload); }
  if (job.action === 'server.update') { return updateHost(); }
  throw new Error(`Unknown action ${job.action}`);
}

// ---------------------------------------------------------------------------
// Multiplexed sub-streams: live logs and console. Each rides the one agent
// WSS connection, keyed by streamId instead of a job id, since they emit many
// frames rather than one result. Kept out of the job chain so a long-running
// stream never blocks queued jobs.
// ---------------------------------------------------------------------------

const activeStreams = new Map(); // streamId -> ChildProcess (app compose log tail)
const activeExecs = new Map(); // streamId -> ChildProcess (console)
let lastHostLogEpoch = 0; // newest host-log start epoch seen from the control plane

// ---------------------------------------------------------------------------
// Host log sessions. Exactly ONE session may be live at a time: a new start
// supersedes the previous one and hard-kills its children, so rapid source
// switching in the panel can never stack journalctl/tail processes on the
// host. A merged ('all') session spans one streamId with one child per
// source, each chunk tagged with its origin.
// ---------------------------------------------------------------------------

const HOST_LOG_FLUSH_MS = 100; // batch window for upstream frames
const HOST_LOG_FLUSH_BYTES = 8 * 1024; // flush early once a batch grows this big
const HOST_LOG_PAUSE_BYTES = 1024 * 1024; // socket unsent-queue high-water mark
const HOST_LOG_RESUME_BYTES = 512 * 1024; // socket unsent-queue low-water mark
const HOST_LOG_KILL_GRACE_MS = 2000; // SIGTERM -> SIGKILL escalation window

let hostLogSession = null;

function killChildSoon(child) {
  try { child.kill('SIGTERM'); } catch { /* already gone */ }
  // journalctl/tail occasionally ignore SIGTERM — escalate so a "stopped"
  // stream can never linger as a running process on the host.
  const escalate = setTimeout(() => {
    try { child.kill('SIGKILL'); } catch { /* already gone */ }
  }, HOST_LOG_KILL_GRACE_MS);
  escalate.unref?.();
  child.once('close', () => clearTimeout(escalate));
}

function endHostLogSession(ws, session, endFrame) {
  if (hostLogSession === session) hostLogSession = null;
  if (session.flushTimer) { clearInterval(session.flushTimer); session.flushTimer = null; }
  if (session.pressureTimer) { clearInterval(session.pressureTimer); session.pressureTimer = null; }
  for (const child of session.children.values()) killChildSoon(child);
  session.children.clear();
  if (ws && ws.readyState === 1 && endFrame) ws.send(JSON.stringify(endFrame));
}

function ackJob(ws, id, extra = {}) {
  if (ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'job.result', id, status: 'succeeded', ...extra }));
}

function failJob(ws, id, err) {
  if (ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: 'job.result', id, status: 'failed', error: redact(err.message || String(err)) }));
}

function startLogStream(ws, job) {
  const payload = job.payload || {};
  const appId = String(payload.appId || '');
  const streamId = String(payload.streamId || '');
  if (!appId || !streamId) return failJob(ws, job.id, new Error('appId and streamId are required'));
  const dir = appDir(appId);
  const tail = Number(payload.tail) > 0 ? String(Number(payload.tail)) : '200';
  let child;
  try {
    child = spawn('docker', ['compose', 'logs', '-f', '--tail', tail], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    return failJob(ws, job.id, err);
  }
  activeStreams.set(streamId, child);
  ackJob(ws, job.id);
  const send = (data) => {
    if (ws.readyState !== 1) return;
    ws.send(JSON.stringify({ type: 'log.chunk', streamId, appId, data: redact(data.toString()) }));
  };
  child.stdout.on('data', send);
  child.stderr.on('data', send);
  child.on('close', () => {
    activeStreams.delete(streamId);
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'log.end', streamId }));
  });
  child.on('error', (err) => {
    activeStreams.delete(streamId);
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'log.end', streamId, error: redact(err.message) }));
  });
}

const LOG_SPAWN_OPTS = { stdio: ['ignore', 'pipe', 'pipe'] };

function startHostLogStream(ws, job, tail) {
  const payload = job.payload || {};
  const streamId = String(payload.streamId || '');
  const source = String(payload.source || '');
  if (!streamId) return failJob(ws, job.id, new Error('streamId is required'));
  // `tail` arrives pre-clamped to an integer by the dispatcher. The source
  // string only ever appears in equality comparisons below — argv arrays are
  // literal per allowlisted branch (keep in sync with hostLogCommand() in
  // api/lib/platformHostLogs.ts) and there is no shell, so no panel-supplied
  // value can inject command syntax.
  // A start whose epoch is not newer than the last one seen lost the
  // arrival-order race at the control plane (rapid source switching can
  // reorder concurrent requests there). Ack it and end its stream without
  // touching the running one — otherwise the stale start would kill the
  // live stream the browser is actually watching.
  const epoch = Number(payload.epoch) || 0;
  if (epoch && epoch <= lastHostLogEpoch) {
    ackJob(ws, job.id);
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'log.end', streamId, superseded: true }));
    return;
  }
  if (epoch) lastHostLogEpoch = epoch;
  // New start wins: supersede and hard-kill any previous session first.
  if (hostLogSession) {
    endHostLogSession(ws, hostLogSession, { type: 'log.end', streamId: hostLogSession.streamId, superseded: true });
  }
  const sources = source === 'all' ? HOST_LOG_SOURCES : [source];
  const session = {
    streamId,
    tagged: sources.length > 1,
    children: new Map(), // source -> ChildProcess
    buffers: new Map(), // source -> pending upstream text
    paused: false,
    flushTimer: null,
    pressureTimer: null,
  };
  const n = String(tail);
  let startError = null;
  let spawnFailed = false;
  for (const src of sources) {
    let child = null;
    try {
      if (src === 'agent') {
        child = spawn('journalctl', ['-u', 'gvpscloud-agent', '-u', 'skypanel-agent', '-n', n, '--no-pager', '-o', 'short-iso', '-f'], LOG_SPAWN_OPTS);
      } else if (src === 'caddy') {
        child = spawn('journalctl', ['-u', 'caddy', '-n', n, '--no-pager', '-o', 'short-iso', '-f'], LOG_SPAWN_OPTS);
      } else if (src === 'docker') {
        child = spawn('journalctl', ['-u', 'docker', '-n', n, '--no-pager', '-o', 'short-iso', '-f'], LOG_SPAWN_OPTS);
      } else if (src === 'firstboot') {
        child = spawn('tail', ['-F', '-n', n, FIRSTBOOT_LOG_PATH], LOG_SPAWN_OPTS);
      } else {
        spawnFailed = true;
        break;
      }
    } catch (err) {
      startError = err;
      break;
    }
    session.children.set(src, child);
  }
  if (spawnFailed || startError) {
    for (const child of session.children.values()) killChildSoon(child);
    return failJob(ws, job.id, startError || new Error('Unknown host log source'));
  }
  hostLogSession = session;
  ackJob(ws, job.id);

  const flushSource = (src) => {
    const text = session.buffers.get(src);
    if (!text) return;
    session.buffers.set(src, '');
    if (ws.readyState !== 1) return;
    const chunk = { type: 'log.chunk', streamId, data: text };
    if (session.tagged) chunk.source = src;
    ws.send(JSON.stringify(chunk));
  };

  // Batch child output: one frame per source per window instead of one frame
  // per OS pipe chunk — a journalctl tail replay lands as a couple of frames.
  const enqueue = (src, data) => {
    if (hostLogSession !== session) return; // superseded session: drop
    const next = (session.buffers.get(src) || '') + redact(data.toString());
    session.buffers.set(src, next);
    if (next.length >= HOST_LOG_FLUSH_BYTES) flushSource(src);
  };

  // Backpressure: when the socket's unsent queue passes the high-water mark,
  // stop reading child stdout so journald itself throttles; resume below the
  // low-water mark. Without this a slow panel turns into unbounded buffering.
  const applyBackpressure = () => {
    if (hostLogSession !== session) return;
    const queued = Number(ws.bufferedAmount || 0);
    if (!session.paused && queued >= HOST_LOG_PAUSE_BYTES) {
      session.paused = true;
      for (const child of session.children.values()) {
        if (child.stdout) child.stdout.pause();
        if (child.stderr) child.stderr.pause();
      }
    } else if (session.paused && queued <= HOST_LOG_RESUME_BYTES) {
      session.paused = false;
      for (const child of session.children.values()) {
        if (child.stdout) child.stdout.resume();
        if (child.stderr) child.stderr.resume();
      }
    }
  };
  session.flushTimer = setInterval(() => {
    if (hostLogSession !== session) return;
    for (const src of session.buffers.keys()) flushSource(src);
    applyBackpressure();
  }, HOST_LOG_FLUSH_MS);
  session.pressureTimer = setInterval(applyBackpressure, 250);

  for (const [src, child] of session.children) {
    if (src === 'firstboot' && !existsSync(FIRSTBOOT_LOG_PATH)) {
      enqueue(src, Buffer.from(`${FIRSTBOOT_MISSING_MESSAGE}\n`));
    }
    child.stdout.on('data', (d) => enqueue(src, d));
    child.stderr.on('data', (d) => enqueue(src, d));
    child.on('close', () => {
      session.children.delete(src);
      if (hostLogSession !== session) return;
      flushSource(src);
      if (session.children.size === 0) endHostLogSession(ws, session, { type: 'log.end', streamId });
    });
    child.on('error', (err) => {
      session.children.delete(src);
      if (hostLogSession !== session) return;
      enqueue(src, Buffer.from(`${err.message}\n`));
      flushSource(src);
      if (session.children.size === 0) {
        endHostLogSession(ws, session, { type: 'log.end', streamId, error: redact(err.message) });
      }
    });
  }
}

// One-shot full log dump for the download endpoint. Runs in the job chain —
// quick, non-following, and capped before the result frame is built so a
// huge journal cannot become a giant WSS payload. Literal argv per
// allowlisted source (keep in sync with hostLogDownloadCommand() in
// api/lib/platformHostLogs.ts); no shell.
async function getHostLogs(payload) {
  const source = String(payload.source || '');
  const n = String(HOST_LOG_DOWNLOAD_TAIL);
  let cmd = null;
  let args = null;
  if (source === 'agent') {
    cmd = 'journalctl';
    args = ['-u', 'gvpscloud-agent', '-u', 'skypanel-agent', '-n', n, '--no-pager', '-o', 'short-iso'];
  } else if (source === 'caddy') {
    cmd = 'journalctl';
    args = ['-u', 'caddy', '-n', n, '--no-pager', '-o', 'short-iso'];
  } else if (source === 'docker') {
    cmd = 'journalctl';
    args = ['-u', 'docker', '-n', n, '--no-pager', '-o', 'short-iso'];
  } else if (source === 'firstboot') {
    cmd = 'tail';
    args = ['-n', n, FIRSTBOOT_LOG_PATH];
  } else {
    throw new Error('Unknown host log source');
  }
  const { stdout, stderr } = await run(cmd, args, { timeoutMs: 60 * 1000 });
  const text = redact(`${stdout}${stderr ? `\n${stderr}` : ''}`.trim());
  return capPlatformLog(text);
}

function stopLogStream(ws, job) {
  const streamId = String((job.payload || {}).streamId || '');
  if (hostLogSession && hostLogSession.streamId === streamId) {
    // Panel-initiated stop (SSE closed, or the panel is tearing this stream
    // down because a newer one superseded it). Mark it superseded so the
    // client treats the end as final instead of reconnecting into a dead
    // stream.
    endHostLogSession(ws, hostLogSession, { type: 'log.end', streamId, superseded: true });
  }
  const child = activeStreams.get(streamId);
  if (child) { killChildSoon(child); activeStreams.delete(streamId); }
  ackJob(ws, job.id);
}

function clampExecSize(value, fallback, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
}

function startExec(ws, job) {
  const payload = job.payload || {};
  const appId = String(payload.appId || '');
  const streamId = String(payload.streamId || '');
  if (!appId || !streamId) return failJob(ws, job.id, new Error('appId and streamId are required'));
  const dir = appDir(appId);
  const service = String(payload.service || webServiceOf(payload)).replace(/[^A-Za-z0-9_.-]/g, '') || webServiceOf(payload);
  const cols = clampExecSize(payload.cols, 120, 20, 300);
  const rows = clampExecSize(payload.rows, 30, 5, 120);
  const inner = `docker compose exec -it ${service} sh -c 'command -v sh >/dev/null && exec sh || command -v bash >/dev/null && exec bash || command -v ash >/dev/null && exec ash || { echo This app image has no shell. >&2; exit 127; }'`;
  let child;
  try {
    child = spawn('script', ['-qefc', inner, '/dev/null'], {
      cwd: dir,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, TERM: 'xterm-256color', COLUMNS: String(cols), LINES: String(rows) },
    });
  } catch (err) {
    return failJob(ws, job.id, err);
  }
  activeExecs.set(streamId, child);
  ackJob(ws, job.id);
  const send = (data) => {
    if (ws.readyState !== 1) return;
    ws.send(JSON.stringify({ type: 'exec.data', streamId, data: data.toString('utf8') }));
  };
  child.stdout.on('data', send);
  child.stderr.on('data', send);
  const finish = (code, err) => {
    activeExecs.delete(streamId);
    if (ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'exec.exit', streamId, code, error: err ? redact(err.message) : undefined }));
    }
  };
  child.on('close', (code) => finish(code, null));
  child.on('error', (err) => finish(null, err));
}

function resizeExec(msg) {
  const child = activeExecs.get(String(msg.streamId || ''));
  if (!child || child.stdin.destroyed) return;
  const cols = clampExecSize(msg.cols, 120, 20, 300);
  const rows = clampExecSize(msg.rows, 30, 5, 120);
  try { child.stdin.write(`stty cols ${cols} rows ${rows} 2>/dev/null\n`); } catch { /* ignore */ }
}

function writeExecStdin(msg) {
  const child = activeExecs.get(String(msg.streamId || ''));
  if (!child || child.stdin.destroyed) return;
  try { child.stdin.write(String(msg.data ?? '')); } catch { /* ignore */ }
}

function closeExec(msg) {
  const streamId = String(msg.streamId || '');
  const child = activeExecs.get(streamId);
  if (child) { try { child.kill('SIGTERM'); } catch { /* ignore */ } activeExecs.delete(streamId); }
}

let reconnectDelayMs = RECONNECT_MIN_MS;
let reconnectTimer = null;

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, reconnectDelayMs);
  reconnectDelayMs = Math.min(reconnectDelayMs * 2, RECONNECT_MAX_MS);
}

function connect() {
  if (!PANEL_URL || !SERVER_ID || !DEVICE_TOKEN) {
    console.error('PANEL_URL, SERVER_ID, DEVICE_TOKEN required');
    process.exit(1);
  }
  const WS = globalThis.WebSocket;
  if (!WS) {
    console.error('Node 22+ with global WebSocket is required');
    process.exit(1);
  }
  const ws = new WS(wsUrl());
  let jobChain = Promise.resolve();
  let lastInbound = Date.now();
  let beatInFlight = false;
  async function sendHeartbeat() {
    if (ws.readyState !== 1) {
      try { ws.close(); } catch { /* ignore */ }
      return;
    }
    if (beatInFlight) return;
    beatInFlight = true;
    try {
      const metrics = await hostMetrics();
      const docker = await dockerOk();
      const caddy = await caddyOk();
      if (ws.readyState !== 1) return;
      ws.send(JSON.stringify({
        type: 'heartbeat',
        dockerOk: docker,
        caddyOk: caddy,
        agentVersion: AGENT_VERSION,
        diskFreeBytes: metrics.diskFreeBytes,
        memFreeBytes: metrics.memFreeBytes,
        metrics,
      }));
    } catch {
      // Probe failure must not tear the socket down — send a degraded beat.
      if (ws.readyState === 1) {
        try {
          ws.send(JSON.stringify({
            type: 'heartbeat',
            dockerOk: false,
            caddyOk: false,
            agentVersion: AGENT_VERSION,
          }));
        } catch { /* ignore */ }
      }
    } finally {
      beatInFlight = false;
    }
  }
  const connectTimeout = setTimeout(() => {
    try { ws.close(); } catch { /* ignore */ }
  }, CONNECT_TIMEOUT_MS);
  ws.addEventListener('open', () => {
    clearTimeout(connectTimeout);
    reconnectDelayMs = RECONNECT_MIN_MS;
    lastInbound = Date.now();
    ws.send(JSON.stringify({ type: 'hello', serverId: SERVER_ID, token: DEVICE_TOKEN, agentVersion: AGENT_VERSION }));
    void sendHeartbeat();
  });
  ws.addEventListener('message', (event) => {
    lastInbound = Date.now();
    let msg;
    try { msg = JSON.parse(String(event.data)); } catch { return; }

    if (msg.type === 'ping') {
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'pong' }));
      return;
    }

    // Multiplexed sub-streams bypass the job chain: a live tail or an open
    // console session must not block the next queued deploy.
    if (msg.type === 'exec.stdin') return writeExecStdin(msg);
    if (msg.type === 'exec.close') return closeExec(msg);
    if (msg.type === 'exec.resize') return resizeExec(msg);
    if (msg.type === 'job' && msg.action === 'app.logs.stream') return startLogStream(ws, msg);
    if (msg.type === 'job' && msg.action === 'app.logs.stop') return stopLogStream(ws, msg);
    if (msg.type === 'job' && msg.action === 'server.logs.stream') {
      // Tail is sanitized to a clamped integer here, before it reaches the
      // stream starter; the source is allowlisted inside the command builder.
      return startHostLogStream(ws, msg, clampHostLogTail(msg.payload && msg.payload.tail));
    }
    if (msg.type === 'job' && msg.action === 'server.logs.stop') return stopLogStream(ws, msg);
    if (msg.type === 'job' && msg.action === 'app.exec') return startExec(ws, msg);

    jobChain = jobChain.then(async () => {
      if (msg.type !== 'job') return;
      try {
        const result = await handleJob(msg, ws);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            type: 'job.result',
            id: msg.id,
            status: 'succeeded',
            log: result.log,
            digest: result.digest,
          }));
        }
      } catch (err) {
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({
            type: 'job.result',
            id: msg.id,
            status: 'failed',
            error: redact(err.message || String(err)),
            log: err.log ? redact(err.log) : undefined,
          }));
        }
      }
    }).catch((err) => {
      console.error('job chain error', err);
    });
  });
  const beat = setInterval(() => { void sendHeartbeat(); }, 15000);
  const idleWatch = setInterval(() => {
    if (Date.now() - lastInbound > INBOUND_IDLE_MS) {
      try { ws.close(); } catch { /* ignore */ }
    }
  }, 5000);
  const teardown = () => {
    clearTimeout(connectTimeout);
    clearInterval(beat);
    clearInterval(idleWatch);
    // Streams and consoles captured this socket; the reconnect opens a fresh
    // session, so their children must die or journalctl -f / tail -F / script
    // leak as forever-running processes on the host.
    if (hostLogSession) endHostLogSession(null, hostLogSession, null);
    for (const child of activeStreams.values()) killChildSoon(child);
    for (const child of activeExecs.values()) killChildSoon(child);
    activeStreams.clear();
    activeExecs.clear();
    scheduleReconnect();
  };
  ws.addEventListener('close', teardown);
  ws.addEventListener('error', () => {
    try { ws.close(); } catch { /* ignore */ }
  });
}

// systemd stops this unit with KillMode=process, so only the agent process
// receives the signal — without this handler, journalctl/tail children
// survive restarts as orphans. Only stream/console children are killed;
// reinstall/deploy bash children are not in these registries and must be
// left alone to finish their work after the unit restarts.
function shutdownStreams() {
  if (hostLogSession) endHostLogSession(null, hostLogSession, null);
  for (const child of activeStreams.values()) killChildSoon(child);
  for (const child of activeExecs.values()) killChildSoon(child);
  activeStreams.clear();
  activeExecs.clear();
}
process.on('SIGTERM', () => { shutdownStreams(); process.exit(0); });
process.on('SIGINT', () => { shutdownStreams(); process.exit(0); });

connect();
