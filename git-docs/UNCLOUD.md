# Uncloud (Docker) Deploy Guide

How to run SkyPanelV2 in production with [Uncloud](https://uncloud.run/). Uncloud installs and controls Docker on your server, deploys the Compose stack, and terminates HTTPS with Caddy.

> **Back to**: [Docs index](README.md) · [Deployment overview](DEPLOYMENT.md)

For local development without Uncloud, see [Development Setup](DEVELOPMENT.md).

---

## What Uncloud does here

Uncloud is the production path for Docker in this repo. You do **not** run bare `docker compose up` for production.

| Piece | Who owns it |
| --- | --- |
| Docker Engine on the server | Uncloud (`uc machine init`) |
| HTTPS on ports 80/443 + Let's Encrypt | Uncloud's global Caddy service |
| App container, Postgres, Redis | This repo's [`docker-compose.yml`](../docker-compose.yml) via `uc deploy` |
| Public URL | Uncloud managed `*.uncld.dev` (or your custom domain) |

Traffic flow:

```text
Browser → HTTPS :443 (Uncloud Caddy)
       → HTTP :3001 on the Uncloud mesh (app)
       → db:5432 / redis:6379 (internal only)
```

---

## Services

| Service | Role | Public? | Placement |
| --- | --- | --- | --- |
| `app` | SkyPanel SPA + API + SSE + SSH/OpenClaw WebSockets on port `3001` | Yes — `x-ports` HTTPS | `x-machines: server1, server2`; `replicas: 2` |
| `db` | Postgres 16 (DNS name `db`) | No — mesh only | `x-machines: server1, server2`; **`replicas: 1`** |
| `redis` | Redis 7 with AOF + password (DNS name `redis`) | No — mesh only | `x-machines: server1, server2`; **`replicas: 1`** |

Do **not** publish Postgres `5432` or Redis `6379` with `@host` unless you intentionally want a public database. This Compose file does not.

### Multi-machine placement (`x-machines`)

Live cluster machine names come from `uc machine ls` (this cluster: **`server1`**, **`server2`** — no hyphens). Compose uses Uncloud’s `x-machines` extension as a placement allowlist; with multiple replicas, Uncloud spreads them across those machines.

- **`app`**: two replicas for HA behind Caddy. Named volumes (`skypanel_uploads`) still pin containers to the machine(s) that hold those volumes — today they live on `server1`, so both app replicas may land there until matching volumes exist on `server2` (local Docker volumes are **not** shared across nodes; uploads would diverge).
- **`db` / `redis`**: keep **one** replica each. Two independent Postgres or Redis instances behind mesh DNS would split data. Volume-backed services stay on the machine that has `skypanel_pgdata` / `skypanel_redis`.

---

## Prerequisites

1. A Linux server (Ubuntu/Debian) with a public IP and SSH access.
2. [Uncloud CLI](https://uncloud.run/docs/getting-started/install-cli) installed locally (`uc`).
3. Machine initialized once:

   ```bash
   uc machine init root@<your-server-ip>
   ```

4. This repository cloned on the machine where you run `uc deploy` (usually your laptop or a CI host).
5. A filled `.env.docker` (never commit it).

Official Uncloud walkthrough: [Deploy demo app](https://uncloud.run/docs/getting-started/deploy-demo-app).

---

## Configure environment

```bash
cp .env.docker.example .env.docker
# Edit .env.docker — set every REQUIRED value listed at the top of that file
```

### Must set before first deploy

The app refuses to boot in production if these are missing or still placeholders (`validateConfig` exits 1):

| Variable | Notes |
| --- | --- |
| `JWT_SECRET` | 32+ chars — `openssl rand -hex 32` |
| `SSH_CRED_SECRET` | 32+ chars — same |
| `ENCRYPTION_KEY` | 32+ chars — same |
| `POSTGRES_PASSWORD` | Also paste into `DATABASE_URL` |
| `DATABASE_URL` | `postgresql://skypanel:PASSWORD@db:5432/skypanelv2?sslmode=disable` |
| `REDIS_PASSWORD` | Also paste into `REDIS_URL` |
| `REDIS_URL` | `redis://:PASSWORD@redis:6379` |
| Linode API token | Not an env var — add at `/admin/compute/providers` after first boot |
| `PAYRAM_BASE_URL` / `PAYRAM_API_KEY` | Live PayRam instance + project key in production |
| `CLIENT_URL` / `CORS_ORIGINS` | Public HTTPS origin Uncloud serves |
| Email | `RESEND_API_KEY` **or** `SMTP_*` + `FROM_EMAIL` |

Also set:

- `TRUST_PROXY=1` — required behind Uncloud Caddy so `X-Forwarded-*` is honored.
- `HOST=0.0.0.0` / `PORT=3001` / `IN_DOCKER=true` — already defaulted in the example and Compose.

### Password sync

- `POSTGRES_PASSWORD` must match the password inside `DATABASE_URL`.
- `REDIS_PASSWORD` must match the password inside `REDIS_URL`.

### Compose variable sources

Values in `.env.docker` are loaded into containers at runtime via `env_file:`. They are **not** used for `${VAR}` interpolation or build args in `docker-compose.yml`. Those resolve from a project-dir `.env` or the shell at `uc deploy` time.

- Default ingress needs no interpolation (`x-ports: - 3001/https`).
- To brand the SPA at build time, export `VITE_COMPANY_NAME` / `COMPANY_NAME` / `COMPANY_BRAND_NAME` in the shell (or a project `.env`) before deploying. Never put secrets in build args.

Full template: [`.env.docker.example`](../.env.docker.example).

---

## Deploy

From the repo root, with Uncloud CLI pointed at your cluster:

```bash
uc deploy -f docker-compose.yml
uc ls
uc logs app -f
```

Confirm:

- `app` has an HTTPS endpoint mapping to `:3001`.
- `db` and `redis` have **no** public endpoints.

Health check (use the URL from `uc ls`):

```bash
curl https://<your-uncloud-endpoint>/api/health
```

First deploy may take a few seconds while Caddy obtains a Let's Encrypt certificate.

---

## Custom domain

1. Edit `x-ports` in [`docker-compose.yml`](../docker-compose.yml):

   ```yaml
   x-ports:
     - panel.yourdomain.com:3001/https
   ```

2. Point DNS (A to the server IP, or CNAME to the managed Uncloud hostname).
3. Redeploy:

   ```bash
   uc deploy -f docker-compose.yml
   ```

4. Set `CLIENT_URL` and `CORS_ORIGINS` in `.env.docker` to `https://panel.yourdomain.com` and redeploy so cookies/CORS match.

---

## Migrations and seed

### What runs automatically on `uc deploy`

`docker-compose.yml` defines an Uncloud **`x-pre_deploy`** hook on `app` that runs:

```text
node scripts/run-migration.js
```

before rolling out new app containers. The hook **inherits** the service’s `env_file` (`.env.docker`) and `environment` — no `--env-file` flag on the CLI.

On a **brand-new** cluster, if the first deploy races Postgres first-boot, pre-deploy may fail once. Fix: wait until `uc ls` shows `db` healthy, then `uc deploy -f docker-compose.yml` again (migrations are append-only / idempotent).

**Deploy does not run admin seed or branding.** Those are optional one-shots below.

On first migrate only, migration `001` may insert a default `admin@example.com` (once, while that migration is pending). After that, schema tracking skips it. Day-to-day deploys do not re-seed users.

### One-shot rules (`uc run`) — read this before seeding

`uc run` creates a **named service** on the cluster. It is **not** fire-and-forget.

1. Run the command once.
2. **Always** clean up: `uc rm <name>`.
3. Confirm: `uc ls` must **not** list that name anymore.

If you skip `uc rm`, Uncloud typically **restarts** the exited container forever. The script runs again every ~minute (e.g. `npm run seed:admin` recreates or resets `admin@example.com`). That is easy to mistake for “deploy keeps creating the user.”

Healthy long-lived services: `app`, `db`, `redis`, `caddy`. Anything like `skypanel-seed`, `skypanel-seed-admin`, `skypanel-migrate`, or `skypanel-branding` left in `uc ls` (especially status `Restarting`) is a leftover one-shot — remove it.

### Manual migrate one-shot

`uc run` does **not** support `--env-file`. Use `-e VAR` (reads from your **local shell**) or `-e VAR=value`. Prefer the automatic `x-pre_deploy` path; use this only if you need a manual migrate.

```bash
# Load only the vars migrations need from .env.docker into the shell (never commit secrets).
set -a
# shellcheck disable=SC1091
source <(grep -E '^(DATABASE_URL|NODE_ENV|IN_DOCKER)=' .env.docker)
set +a

uc run --name skypanel-migrate --pull never skypanelv2:latest \
  -e DATABASE_URL -e NODE_ENV -e IN_DOCKER=true \
  -- node scripts/run-migration.js

# REQUIRED
uc rm skypanel-migrate
uc ls
```

### Manual admin seed (optional, first boot / recovery only)

Runs `npm run seed:admin` → `scripts/ensure-admin-user.js`. Use when you need an admin account with credentials you control (or recovery). **Do not** run this on every deploy.

Set real values in `.env.docker` first (uncomment / fill):

```bash
# .env.docker
DEFAULT_ADMIN_EMAIL=you@yourdomain.com
DEFAULT_ADMIN_PASSWORD=ChangeMeImmediately
```

Then:

```bash
set -a
# shellcheck disable=SC1091
source <(grep -E '^(DATABASE_URL|NODE_ENV|IN_DOCKER|DEFAULT_ADMIN_)' .env.docker)
set +a

# Pass admin env into the container (-e NAME reads from your shell after source).
# Without DEFAULT_ADMIN_*, the script defaults to admin@example.com / Admin123#.
uc run --name skypanel-seed --pull never skypanelv2:latest \
  -e DATABASE_URL -e NODE_ENV -e IN_DOCKER=true \
  -e DEFAULT_ADMIN_EMAIL -e DEFAULT_ADMIN_PASSWORD \
  -- npm run seed:admin

# REQUIRED — if you skip this, the seed service restart-loops and keeps re-seeding
uc rm skypanel-seed
uc ls   # skypanel-seed must be gone
```

If you used a different `--name` (e.g. `skypanel-seed-admin`), remove **that** name: `uc rm skypanel-seed-admin`.

### Manual branding seed (optional)

```bash
set -a
# shellcheck disable=SC1091
source <(grep -E '^(DATABASE_URL|NODE_ENV|IN_DOCKER)=' .env.docker)
set +a

uc run --name skypanel-branding --pull never skypanelv2:latest \
  -e DATABASE_URL -e NODE_ENV -e IN_DOCKER=true \
  -- node scripts/seed-branding.js

# REQUIRED
uc rm skypanel-branding
uc ls
```

**⛔ Never** run `npm run db:fresh`, `npm run db:reset`, `npm run db:reset:confirm`, or `node scripts/reset-database.js` against a real environment.

---

## Updates

```bash
uc deploy -f docker-compose.yml
uc ls
curl https://<your-uncloud-endpoint>/api/health
```

Compose defaults to **two** `app` replicas across `server1`/`server2`. With `STARTUP_SIDE_EFFECTS_ENABLED=true`, extra replicas can duplicate schedulers (billing uses a DB advisory lock). If you need a single instance, set `deploy.replicas: 1` on `app` and redeploy. Keep `db` and `redis` at one replica unless you introduce real HA (streaming / Sentinel / external managed).

---

## Persistent volumes

| Volume | Contents |
| --- | --- |
| `skypanel_uploads` | Blog, branding, docs, ticket uploads |
| `skypanel_pgdata` | Postgres data |
| `skypanel_redis` | Redis AOF |

Do not delete these on update. Back them up as part of normal ops (especially `skypanel_pgdata`). Uncloud pins volume-backed services to one machine.

To use an external Postgres/Redis later: change `DATABASE_URL` / `REDIS_URL` and remove (or stop deploying) the `db` / `redis` services.

---

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `uc deploy` fails at `npm run build` with TS2769 on `api/server.ts` / `PORT` | Port must be a **number** for `listen(port, host)`. Use `config.PORT` (not bare `process.env.PORT \|\| 3001`). |
| `app` Unhealthy / restart loop; `MaxRetriesPerRequestError` (ioredis) | Redis not ready or auth wrong at cold start. Rate limiting falls back to memory and must not crash the process; rebuild with current `rateLimiting.ts`. Confirm `REDIS_URL=redis://:PASSWORD@redis:6379` and `REDIS_PASSWORD` match redis `--requirepass`. |
| `uc run --env-file …` → unknown flag | Uncloud has no `--env-file` on `uc run`. Use `x-pre_deploy` or `-e VAR` after sourcing keys from `.env.docker` into the shell. |
| Container exits; `CONFIGURATION VALIDATION FAILED` in `uc logs app` | Missing or placeholder secrets in `.env.docker` |
| HTTPS works but login/CORS fails | `CLIENT_URL` / `CORS_ORIGINS` must be the full public HTTPS origin from `uc ls` (e.g. `https://app.xxxxx.uncld.dev`), not a bare hostname |
| App cannot reach Postgres | `DATABASE_URL` host not `db`, or password mismatch with `POSTGRES_PASSWORD` |
| Redis / rate-limit / session errors | `REDIS_URL` must be `redis://:PASSWORD@redis:6379` (colon before password). Form `redis://PASSWORD@host` sets username only and auth fails. Keep in sync with `REDIS_PASSWORD`. |
| Pre-deploy migrate fails on first deploy | Postgres not accepting connections yet. Wait for `db` healthy, redeploy. |
| `admin@example.com` keeps reappearing after you delete it | Leftover seed one-shot still on the cluster. Check `uc ls` for `skypanel-seed`, `skypanel-seed-admin`, or similar with status `Restarting`. Fix: `uc rm <name>`. Confirm with `uc logs <name>` (you will see `ensure-admin-user.js` / “Admin user created” looping). **Not** caused by `uc deploy` or `x-pre_deploy` migrations. |
| No public URL for `app` | Missing `x-ports: 3001/https` (or custom domain line) |
| Certificate not ready | Wait for Let's Encrypt; check Caddy / `uc logs` |

Day-one Node hosting (`npm run start` on a host with local/external Postgres/Redis) is unchanged by this Compose path — Uncloud only adds mesh DNS (`db` / `redis`), Caddy, and container lifecycle.

Useful commands:

```bash
uc ls
uc inspect app
uc logs app -f
uc logs db -f
uc logs redis -f
```

---

## Related docs

| Doc | Purpose |
| --- | --- |
| [Uncloud documentation](https://uncloud.run/docs) | Install CLI, machine init, Compose extensions |
| [`.env.docker.example`](../.env.docker.example) | Full env template for this stack |
| [`docker-compose.yml`](../docker-compose.yml) | Compose definition |
| [Deployment](DEPLOYMENT.md) | Broader production / PM2 notes |
| [Development](DEVELOPMENT.md) | Local `npm run dev` (not Uncloud) |
| [Environment variables](../repo-docs/ENVIRONMENT_VARIABLES.md) | Full env reference |
