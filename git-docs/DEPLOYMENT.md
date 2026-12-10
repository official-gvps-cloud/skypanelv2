# Deployment

Production architecture, deployment checklists, PM2 workflow, and maintenance.

> **Back to**: [Docs index](README.md)

---

## Production Architecture

```text
PRODUCTION ARCHITECTURE
-----------------------------------------------------------------------------
Internet → HTTPS (port 443) → reverse proxy
  • Proxy forwards all frontend, API, SSE, and SSH WebSocket traffic to `skypanelv2-api` on port 3001

Backend integrations from skypanelv2-api:
  • PostgreSQL database
  • Linode API for infrastructure
  • PayRam self-hosted processor for payments (card + crypto)
  • Email providers (Resend / SMTP)
```

---

## Production Checklist

### Security

- Strong `JWT_SECRET` (32+ characters, randomly generated)
- Unique `SSH_CRED_SECRET` and `ENCRYPTION_KEY`
- `ENCRYPTION_KEY` generated via `node scripts/generate-encryption-key.js`
- Secure database password
- HTTPS/SSL configured via Caddy
- PayRam **live** project API key + base URL (fresh keys — never reuse a testnet instance's key)
- FraudLabsPro credentials if using fraud screening
- Enhance hosting credentials if using web hosting
- `NODE_ENV=production`
- Rate limiting configured appropriately
- Database backups enabled

### Configuration

- Linode production API token
- Production SMTP/Resend credentials
- `CLIENT_URL` set to production domain
- CORS origins configured for production domain
- `TRUST_PROXY=1` (single reverse proxy) or `2` (Cloudflare + proxy)
- Enhance hosting credentials (if enabled)
- FraudLabsPro API key (if enabled)
- PayRam webhook endpoint configured (`POST /api/payments/payram/webhook`, signed with the project API key)

### App Platform Configuration

If selling dedicated app servers (`/app-platform`):
1. `npm run build` already runs `agent:build`. Confirm `agent/dist/agent.mjs` exists on the API host (enroll 503s without it).
2. Set a real rDNS zone on **Admin → Networking** (Health shows it read-only). `.env` `RDNS_BASE_DOMAIN` is only a seed. The zone must resolve `{hyphenated-ipv4}.{zone}` — not `nip.io` in production.
3. Optional git deploys: create a GitHub App, set Setup URL `{CLIENT_URL}/app-platform/github/callback` and webhook `{CLIENT_URL}/api/platform/github/webhook`, then paste App ID / slug / PEM / webhook secret on Health. `.env` `GITHUB_APP_*` is seed/fallback. The legacy `/app-servers/github/callback` continues to work via an in-app redirect, so a GitHub App registered before the rename needs no change.
4. Optional: set `APP_PLATFORM_TAG` (Linode tag on new App Platform servers + firewalls; default `skypanel-app-platform`). The host systemd unit is hardcoded `gvpscloud-agent` and is **not** derived from this var.
5. Enable the product on **Feature Toggles** (the hard gate is an active Linode provider at **Admin → Compute → Providers**).
6. Reverse proxy must upgrade WebSockets for `/api/platform/agent` and `/api/platform/console/:appId` in addition to SSH.

See [`features/app-platform.md`](./features/app-platform.md).

### Enhance Hosting Configuration

If using the Enhance web hosting integration:
1. Set `ENHANCE_ENABLED=true` in `.env`
2. Configure `ENHANCE_API_URL` to your Enhance panel domain (no `/api` suffix)
3. Set `ENHANCE_API_KEY` to the raw token (no `Bearer ` prefix)
4. Set `ENHANCE_MASTER_ORG_ID` and `ENHANCE_DEFAULT_SERVER_GROUP_ID` from your Enhance panel

### Fraud Protection (Optional)

If using FraudLabsPro anti-fraud screening:
1. Set `FRAUDLABSPRO_ENABLED=true`
2. Configure `FRAUDLABSPRO_API_KEY` with your API key
3. Adjust `FRAUDLABSPRO_REJECT_SCORE` threshold (default: 80)
4. Configure VPN/proxy/TOR/disposable-email blocking as needed
5. After applying migration `176`, `fraud_ip_decisions` starts **empty** (old
   `rate_limit_ip_rules` rows are not copied). Re-add office/recovery trusted
   IPs under **Security Controls → FraudLabsPro → IP Decisions** before
   blocking your own admin IP. Login is not fraudGate-exempt.

### Production Considerations

- **Blog media uploads** require persistent storage for cover images — ensure the volume/path configured via `UPLOAD_PATH` is persisted across deployments and not inside ephemeral containers.
- **Hosting email templates** are seeded via migration `069_*`; verify the templates exist in the database after deployment by checking the `email_templates` table.
- **Hosting billing cycles** require `billingCronService` to be running — confirm the cron is active for monthly hosting billing to process on schedule.
- **PG LISTEN connections** use heartbeat keepalive for real-time notifications; ensure PostgreSQL `tcp_keepalives_idle` is set appropriately (e.g., `60s`) to avoid stale connections dropping silently.
- **Auth/CSRF cookie names** are project-prefixed (`skypanel_auth_token`, `skypanel_csrf_token`); the legacy unprefixed names (`auth_token`, `csrf_token`) are cleared on logout only. Users with active sessions at deploy time are issued the new cookies on their next auth-gated request — no user-facing action required. Cookie names are centralized in `api/lib/authCookies.ts`.

### Encryption Key Generation

```bash
node scripts/generate-encryption-key.js   # Generates ENCRYPTION_KEY
```

---

## Deployment with PM2

```bash
# Clone and setup
git clone https://github.com/gvps-cloud/skypanelv2.git
cd skypanelv2
# npm 12+: only packages in package.json allowScripts may run install/postinstall
# (esbuild, ssh2, cpu-features). Do not use --ignore-scripts on clean build hosts.
npm ci

# Configure environment
cp .env.example .env
# Edit .env with production values

# Setup database
node scripts/run-migration.js
node scripts/generate-encryption-key.js   # Generate ENCRYPTION_KEY if not already set
npm run seed:admin

# Build and start
npm run pm2:start

# Monitor
pm2 monit
pm2 logs skypanelv2-api
```

---

## Health Check

```bash
curl https://panel.gvps.cloud/api/health
```

---

## Deployment with Docker (Uncloud)

Production Docker deploys target [Uncloud](https://uncloud.run/). Uncloud
installs Docker on the machine, runs Caddy for HTTPS, and deploys this repo's
Compose stack (`app` + `db` + `redis`).

**Full runbook:** [Uncloud (Docker) Deploy Guide](UNCLOUD.md)

Summary:

- Only `app` is public (`x-ports: 3001/https`); Postgres and Redis stay on the Uncloud mesh.
- Configure secrets via `.env.docker` (from [`.env.docker.example`](../.env.docker.example)).
- Deploy with `uc deploy -f docker-compose.yml` (migrations run via Uncloud `x-pre_deploy` on `app`; see [UNCLOUD.md](UNCLOUD.md)).
- Do not use bare `docker compose up` for production, and never publish `5432`/`6379` publicly.

---

## Maintenance

```bash
# PM2 status
pm2 list
pm2 logs

# Database backup
pg_dump skypanelv2 > backup_$(date +%Y%m%d).sql

# Update deployment
git pull origin main
npm ci
npm run build
npm run pm2:reload

# Full pre-production verification
npm run verify:prod    # Runs: check, lint, docs:audit, audit, env check

# Environment verification
npm run verify:env     # Verify all required environment variables are set
```
