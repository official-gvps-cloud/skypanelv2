-- 154: retire App Platform competitor server stacks (EasyPanel, Dokploy,
-- Coolify, CapRover). App Platform does not install competing panels.
-- Schema from 147 stays (install_type / stack_slug are grandfather locks).
-- Idempotent: guarded UPDATEs are no-ops on a second run.

-- Hide every host_script catalog row, including the four built-in slugs
-- and any admin-authored takeover scripts.
UPDATE platform_templates
SET is_active = false,
    updated_at = now()
WHERE is_active = true
  AND (
    install_type = 'host_script'
    OR slug IN ('easypanel', 'dokploy', 'coolify', 'caprover')
  );

-- Soft-cancel leftover takeover jobs (queued or still running). Same
-- cancelled shape as cancelQueuedPlatformJobs; running jobs are retired
-- here because the product path is gone and they would otherwise pin
-- servers on status='installing' ("Installing agent").
UPDATE platform_jobs
SET status = 'cancelled',
    finished_at = COALESCE(finished_at, now()),
    error_message = COALESCE(error_message, 'Server stack installs were retired'),
    updated_at = now()
WHERE action = 'server.stack.install'
  AND status IN ('queued', 'running');

-- Unstick servers left on first-boot "installing" only because of those
-- jobs. Enrolled agents stay ready (or degraded if they already have an
-- error). Do not touch destroyed / suspended / a real first-boot that
-- never enrolled.
UPDATE platform_servers
SET status = CASE
      WHEN NULLIF(agent_error, '') IS NOT NULL THEN 'degraded'::platform_server_status
      ELSE 'ready'::platform_server_status
    END,
    updated_at = now()
WHERE status = 'installing'
  AND agent_enrolled_at IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM platform_jobs j
    WHERE j.server_id = platform_servers.id
      AND j.action = 'server.stack.install'
      AND j.status IN ('queued', 'running')
  );
