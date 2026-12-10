import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('App Platform provision and agent safety', () => {
  it('keeps the live device token when issuing a reinstall enroll token', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformProvisionService.ts'),
      'utf8',
    );
    expect(src).toMatch(/keepDeviceSession/);
    expect(src).toMatch(/reinstallAgent[\s\S]*issueEnrollToken\(serverId, \{ keepDeviceSession: true \}\)/);
    expect(src).toMatch(/platform-\$\{opts\.serverId/);
  });

  it('heals leftover installing after enroll+heartbeat without waiting for a live socket', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformJobs.ts'),
      'utf8',
    );
    expect(src).toMatch(/reconcileStuckInstallingServers/);
    expect(src).toMatch(/agent_enrolled_at IS NOT NULL/);
    expect(src).toMatch(/last_heartbeat_at IS NOT NULL/);
    expect(src).toMatch(/action = 'server.stack.install'/);
  });

  it('ignores caddyOk on heartbeat when the server already has a stack_slug', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformAgentBridge.ts'),
      'utf8',
    );
    const heartbeat = src.slice(src.indexOf("msg.type === 'heartbeat'"));
    expect(heartbeat).toMatch(/stack_slug/);
    expect(heartbeat).toMatch(/stackManaged/);
    expect(heartbeat).toMatch(/stackManaged \? !msg\.dockerOk : \(!msg\.dockerOk \|\| !msg\.caddyOk\)/);
  });

  it('promotes first-boot installing to ready on agent hello unless a stack install or reinstall is in flight', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformAgentBridge.ts'),
      'utf8',
    );
    const hello = src.slice(src.indexOf("msg.type === 'hello'"), src.indexOf("msg.type === 'heartbeat'"));
    expect(hello).toMatch(/WHEN status IN \('provisioning', 'degraded', 'stopped', 'booting', 'rebooting'\) THEN 'ready'/);
    expect(hello).toMatch(/WHEN status = 'installing' AND NOT \$2::boolean THEN 'ready'/);
    expect(hello).toMatch(/action = 'server.stack.install'/);
    expect(hello).toMatch(/action IN \('agent\.reinstall', 'agent\.update'\)/);
    expect(hello).toMatch(/keepInstalling/);
  });

  it('sends a single-flight heartbeat without closing the socket on probe failure', () => {
    const agent = fs.readFileSync(
      path.join(process.cwd(), 'agent/src/index.ts'),
      'utf8',
    );
    expect(agent).toMatch(/beatInFlight/);
    expect(agent).toMatch(/void sendHeartbeat\(\)/);
    const beat = agent.slice(agent.indexOf('async function sendHeartbeat'));
    expect(beat).toMatch(/Probe failure must not tear the socket down/);
    const probeCatch = beat.slice(
      beat.indexOf('Probe failure must not tear the socket down'),
      beat.indexOf('} finally {'),
    );
    expect(probeCatch).not.toMatch(/ws\.close\(\)/);
    expect(probeCatch).toMatch(/dockerOk: false/);
    expect(probeCatch).toMatch(/caddyOk: false/);
  });

  it('pings live agent sockets and reconnects the agent with backoff', () => {
    const bridge = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformAgentBridge.ts'),
      'utf8',
    );
    const agent = fs.readFileSync(
      path.join(process.cwd(), 'agent/src/index.ts'),
      'utf8',
    );
    expect(bridge).toMatch(/ws\.ping\(\)/);
    expect(bridge).toMatch(/JSON\.stringify\(\{ type: 'ping' \}\)/);
    expect(agent).toMatch(/AGENT_VERSION = '1\.8\.1'/);
    expect(agent).toMatch(/'down', '--rmi', 'all', '--volumes', '--remove-orphans'/);
    expect(agent).toMatch(/server\.images\.list/);
    expect(agent).toMatch(/server\.images\.pull/);
    expect(agent).toMatch(/server\.images\.remove/);
    expect(agent).toMatch(/scheduleReconnect/);
    expect(agent).toMatch(/RECONNECT_MAX_MS/);
    expect(agent).toMatch(/INBOUND_IDLE_MS/);
  });

  it('reinstalls over SSH when the agent socket is down and rolls back installing on failure', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformProvisionService.ts'),
      'utf8',
    );
    expect(src).toMatch(/isAgentConnected\(serverId\)/);
    expect(src).toMatch(/runSshBootstrap/);
    expect(src).toMatch(/via: 'agent' \| 'ssh'/);
    expect(src).toMatch(/Agent is offline and SSH reinstall failed/);
    expect(src).toMatch(/SSH_REINSTALL_TIMEOUT_MS/);
  });

  it('meters App Platform transfer via the linked VPS plan, not as a zero-allowance VPS', () => {
    const hourly = fs.readFileSync(
      path.join(process.cwd(), 'api/services/egressHourlyBillingService.ts'),
      'utf8',
    );
    expect(hourly).toMatch(/LEFT JOIN platform_servers ps/);
    expect(hourly).toMatch(/LEFT JOIN platform_plans pp/);
    expect(hourly).not.toMatch(/billingMode','\) <> 'platform_included'/);

    const credits = fs.readFileSync(
      path.join(process.cwd(), 'api/services/egressCreditService.ts'),
      'utf8',
    );
    expect(credits).toMatch(/UPDATE platform_servers/);
    expect(credits).toMatch(/platform\.server\.suspended/);
  });

  it('refunds hung provisioning rows and does not requeue long deploys at 15 minutes', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformJobs.ts'),
      'utf8',
    );
    expect(src).toMatch(/refundStaleProvisioningServers/);
    expect(src).toMatch(/status = 'provisioning'/);
    expect(src).toMatch(/provider_instance_id IS NULL/);
    expect(src).toMatch(/interval '15 minutes'/);
    expect(src).toMatch(/interval '20 minutes'/);
    expect(src).toMatch(/action NOT IN \('app\.deploy', 'server\.stack\.install'\)/);
    expect(src).toMatch(/AND status = 'running'/);
  });

  it('clears last_heartbeat_at on agent reinstall so the enroll watchdog can fire', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformProvisionService.ts'),
      'utf8',
    );
    expect(src).toMatch(/last_heartbeat_at = NULL/);
  });

  it('fails closed on localhost CLIENT_URL before debiting the platform wallet', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/servers.ts'),
      'utf8',
    );
    const post = src.slice(src.indexOf("router.post('/servers'"));
    expect(post.indexOf('requirePublicPanelUrl')).toBeGreaterThan(-1);
    expect(post.indexOf('requirePublicPanelUrl')).toBeLessThan(post.indexOf('purchaseServer'));
    expect(post).toMatch(/creditUnfulfilledPurchase/);
  });

  it('takes a customer-set root password, strength-checked before any charge', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/servers.ts'),
      'utf8',
    );
    const post = src.slice(src.indexOf("router.post('/servers'"));
    expect(post).toMatch(/validateRootPassword/);
    expect(post).toMatch(/ROOT_PASSWORD_INVALID/);
    // Validation must run before the reserved-IP claim and the wallet debit,
    // so a bad password can never end in a charge-then-fail.
    expect(post.indexOf('validateRootPassword')).toBeLessThan(post.indexOf('claimReservedIpForCreate'));
    expect(post.indexOf('validateRootPassword')).toBeLessThan(post.indexOf('purchaseServer'));
    expect(post).toMatch(/rootPassword,/);
    expect(post).toMatch(/customerAuthorizedKeys,/);
  });

  it('injects customer keys after the platform key and uses the customer password at provision', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/platformProvisionService.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/generateRootPassword\(\)/);
    expect(src).toMatch(/rootPassword: string;/);
    expect(src).toMatch(/const rootPassword = opts\.rootPassword;/);
    expect(src).toMatch(/const authorizedKeys = \[\s*publicKeyOpenSsh,/);
    expect(src).toMatch(/authorized_keys: authorizedKeys,/);
  });

  it('resolves SSH keys org-scoped from user_ssh_keys, warn-and-drop on misses', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/lib/authorizedKeys.ts'),
      'utf8',
    );
    expect(src).toMatch(/FROM user_ssh_keys/);
    expect(src).toMatch(/WHERE organization_id = \$1/);
    expect(src).toMatch(/keyLookup\.set\(String\(row\.id\), row\.public_key\)/);
    expect(src).toMatch(/keyLookup\.set\(String\(row\.linode_key_id\), row\.public_key\)/);
    expect(src).toMatch(/console\.warn/);
  });

  it('does not navigate the store away when the server list fetch failed', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/AppServerStore.tsx'),
      'utf8',
    );
    expect(src).toMatch(/isError/);
    expect(src).toMatch(/if \(!isFetched \|\| isError\) return/);
  });

  it('shows not-found on missing server and app detail instead of hanging on Loading', () => {
    const server = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/AppServerDetail.tsx'),
      'utf8',
    );
    const app = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/AppDetailPage.tsx'),
      'utf8',
    );
    expect(server).toMatch(/Server not found/);
    expect(app).toMatch(/App not found/);
  });

  it('requires a web service for Git deploys and streams app log errors as logerror', () => {
    const appsTab = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/AppServerAppsTab.tsx'),
      'utf8',
    );
    const appsRoute = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/apps.ts'),
      'utf8',
    );
    const logs = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/appdetail/AppLogsTab.tsx'),
      'utf8',
    );
    expect(appsTab).toMatch(/kind === "git" && !webService\.trim\(\)/);
    expect(appsRoute).toMatch(/event: logerror/);
    expect(logs).toMatch(/openPlatformLogStream/);
    expect(logs).toMatch(/Agent is offline/);
  });

  it('strips env_enc from store install responses', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/platform/store.ts'),
      'utf8',
    );
    expect(src).toMatch(/omitEnvEnc\(result\.app\)/);
  });

  it('soft-deletes VPS rows on customer and admin destroy instead of DELETE FROM', () => {
    const customer = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/vps/instances.ts'),
      'utf8',
    );
    const admin = fs.readFileSync(
      path.join(process.cwd(), 'api/routes/admin/servers.ts'),
      'utf8',
    );
    // Customer destroy runs through the durable provisioning queue — the
    // soft-delete lives in the queue's linode.terminate handler.
    const handler = fs.readFileSync(
      path.join(process.cwd(), 'api/services/provisioningHandlers.ts'),
      'utf8',
    );
    expect(customer).toMatch(/action: "terminate"/);
    expect(handler).toMatch(/SET status = 'deleted'/);
    expect(admin).toMatch(/SET status = 'deleted'/);
    const customerDelete = customer.slice(customer.indexOf('router.delete("/:id"'));
    expect(customerDelete).not.toMatch(/DELETE FROM vps_instances/);
    expect(admin).not.toMatch(/DELETE FROM vps_instances/);
    expect(handler).not.toMatch(/DELETE FROM vps_instances/);
  });

  it('creates Linode instances with a fetch timeout so hung creates surface to the catch', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'api/services/linodeService.ts'),
      'utf8',
    );
    expect(src).toMatch(/AbortSignal\.timeout\(120_000\)/);
  });

  it('treats finished deploy SSE ends as terminal and keeps live tails reconnecting', () => {
    const helper = fs.readFileSync(
      path.join(process.cwd(), 'src/lib/platformLogStream.ts'),
      'utf8',
    );
    const viewer = fs.readFileSync(
      path.join(process.cwd(), 'src/components/AppServers/DeployLogViewer.tsx'),
      'utf8',
    );
    const appLogs = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/appdetail/AppLogsTab.tsx'),
      'utf8',
    );
    const serverLogs = fs.readFileSync(
      path.join(process.cwd(), 'src/pages/app-platform/AppServerLogsTab.tsx'),
      'utf8',
    );

    expect(helper).toMatch(/export function isTerminalEnd/);
    expect(helper).toMatch(/replay === true/);
    expect(helper).toMatch(/stopped = true/);
    expect(helper).toMatch(/closeSource\(\)/);
    expect(viewer).toMatch(/endedRef\.current = true/);
    expect(viewer).toMatch(/if \(endedRef\.current\) return/);
    expect(viewer).toMatch(/setStreamError\(null\)/);
    expect(viewer).toMatch(/prev\.length === 1 && prev\[0\] === chunk/);
    expect(appLogs).toMatch(/Agent is offline/);
    // Host logs: onOffline copy is connection-accurate (EventSource cannot
    // see the 503 body), and reconnects come from the wrapper's backoff
    // rather than the browser's native retry.
    expect(serverLogs).toMatch(/Connection lost — reconnecting…/);
    expect(serverLogs).toMatch(/onGiveUp/);
  });
});
