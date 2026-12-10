# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability, please email **security@gvps.cloud** with:
- A description of the issue and its impact
- Reproduction steps (if possible)
- Your suggested mitigation (if any)

Do **not** open a public GitHub issue for security problems.

We aim to respond within 72 hours and ship a fix or mitigation plan within 7 days for high-severity issues.

## Dependency Policy

### Audit Gate (local-only)

`npm run audit:security` runs `npm audit --audit-level=high` and exits non-zero on any **high** or **critical** finding. Run this manually before every merge to `main` and before every deploy.

The `npm run verify:prod` command bundles `audit:security` with type-check, lint, and docs audit as the final pre-release gate — run it locally as the last step before `git push` or `npm run pm2:start`.

> Security posture is enforced primarily via `audit:security` (npm audit, high+) and the aggregate `verify:prod` gate; deep code-level review is done with on-demand Mimosa security scans. A Vitest suite also exists (`npm test`, `npm run test:coverage`; config in `vitest.config.ts`) and covers security-relevant units directly — `fraudGate`, `fraudIpDecisionService`, `fraudLabsProService`, `bruteForceProtectionService`, `authSecurityHardening`, `scrubProviderErrorMessage`, `walletRace`, plus `auth.fraud` / `payments.fraud` / `admin.fraud-review` integration specs. It is **not** wired into `verify:prod`; run it alongside.

> We do **not** use hosted CI (GitHub Actions, Dependabot, etc.) on this project. Every security, lint, and test gate is a local command an operator must run before releasing. Treat the list below as a manual checklist.

### Override Strategy

We use the `overrides` block in `package.json` to force-patch transitive dependencies where a direct-dep upgrade would be breaking. All entries pin an **exact** version (no ranges), so a re-resolve cannot silently drift back to a vulnerable release. Current overrides (24):

| Package | Pinned | Reason |
|---|---|---|
| `esbuild` | `0.28.1` | Upstream CVE fix |
| `undici` | `6.28.0` | GHSA-8xcm-r25x-g524, GHSA-m8rv-5g2x-5cg5, GHSA-v3r7-h72x-cjcm (via `shadcn`) |
| `d3-color` | `3.1.0` | ReDoS fix |
| `axios` | `1.18.0` | CVE fix (transitive via the retired PayPal SDK) |
| `qs` | `6.16.0` | GHSA-x5fp-wj9c-mxmx, GHSA-4mjr-xmp4-gh2g array-limit / isBuffer DoS (via Express, body-parser, supertest) |
| `lodash` | `4.18.1` | Prototype-pollution fix |
| `serialize-javascript` | `7.0.5` | XSS via unsafe serialization |
| `ws` | `8.21.0` | DoS via unbounded header handling |
| `shell-quote` | `1.10.0` | GHSA-395f-4hp3-45gv quadratic DoS in `parse()` (via `concurrently`, `npm-run-all`) |
| `fast-uri` | `3.1.8` | GHSA-5jgf-p345-68v8, GHSA-f65p-4m7j-42xc, GHSA-fph4-wmhf-6fwf, GHSA-jqff-g426-hqxp host confusion / SSRF |
| `hono` | `4.13.8` | GHSA-gqvv-2mrq-wpjv, GHSA-g6gw-c38x-mqfc, GHSA-crvj-82cr-hjcx (via MCP SDK under `shadcn`; not on the Express request path) |
| `ip-address` | `10.4.0` | GHSA-mwp4-54f8-5fhr, GHSA-4xrf-jv44-h6hh, GHSA-22jq-vg5j-6vgg SSRF/trust-boundary parse bugs |
| `systeminformation` | `5.31.7` | Command-injection fix |
| `@babel/plugin-transform-modules-systemjs` | `7.29.4` | Upstream CVE fix |
| `basic-ftp` | `5.3.1` | Upstream CVE fix (transitive) |
| `form-data` | `4.0.6` | Unsafe boundary generation |
| `js-yaml` | `4.3.2` | GHSA-2883-xcg3-v3hh empty-merge CPU, plus GHSA-52cp-r559-cp3m, GHSA-5p4m-2wfm-xmqj (via `pm2`, eslint, cosmiconfig) |
| `markdown-it` | `14.2.0` | ReDoS fix |
| `@babel/core` | `7.29.7` | Upstream CVE fix |
| `@redocly/openapi-core` | `2.34.0` | Upstream CVE fix (transitive via `openapi-typescript`) |
| `nanoid` | `3.3.18` | GHSA-28wg-ghj8-5hjv, GHSA-2v37-7h3g-55p8 infinite loop on bad size (via postcss/vite) |
| `browserslist` | `4.29.0` | GHSA-c83g-rgw3-j3cx, GHSA-73wf-gq98-2v4g unbounded cache / prototype write (build-time) |
| `baseline-browser-mapping` | `2.11.0` | GHSA-w5vr-8v7q-w6rv process termination on invalid input (build-time, via browserslist) |
| `@humanfs/node` | `0.16.8` | GHSA-p498-v437-472g symlink copy outside source tree (eslint; stay on 0.16, not 0.17) |

> **Maintenance note:** Re-run `npm run audit:security` before each deploy. Override pins go **stale** when new advisories land against the pinned version — that is expected; bump the pin (same major line when possible) rather than removing the override. Add/update the `GHSA-…` reference when you touch an entry.

### Removed Dependencies

- **`@vercel/node`** (removed): brought in 6 high-severity CVEs via `@vercel/build-utils`, `@vercel/python-analysis`, `ajv`, `minimatch`, `smol-toml`. The `api/index.ts` Vercel serverless entry point retains type compatibility via a minimal local shim at `api/types/vercel.d.ts` — when deployed to Vercel, the runtime supplies its own `@vercel/node`. Primary deployment target is PM2 (`npm run pm2:start`), so this dev dependency was not needed locally.

## Accepted Risk Register

Vulnerabilities below the `audit:security` gate (`low` and `moderate` without fix) that are tracked and accepted:

| Package | Advisory | Severity | Why accepted | Plan |
|---|---|---|---|---|
| `pm2` | [GHSA-x5gf-qvw8-r2rm](https://github.com/advisories/GHSA-x5gf-qvw8-r2rm) — Regular Expression DoS | low | `pm2` is a dev/ops tool invoked from controlled scripts (`npm run pm2:*`), not exposed to user-supplied input. No upstream fix available. Attack surface limited to operators running `pm2 ls`, `pm2 start`, etc. on trusted configuration files. | Re-evaluate when upstream ships a patched release; consider alternative process manager (systemd, docker) if fix does not land within 90 days. |

Low/moderate findings without fixes should be reviewed quarterly against this table.

## Deployment

On deploy hosts, **always use**:

```bash
npm ci
```

Requires **npm ≥ 12** (pinned via `packageManager`: `npm@12.0.2`). This command:

1. Installs **exact versions** from `package-lock.json` (ignoring `package.json` ranges)
2. Runs lifecycle scripts **only** for packages listed in `package.json` → `allowScripts` (npm 12 default is block-all)
3. Ensures reproducible builds across all environments

**Never use** bare `npm install` on production deploy hosts when you need a lockfile-faithful tree — prefer `npm ci`.

### Install-script allowlist (`allowScripts`)

npm 12 blocks dependency `preinstall` / `install` / `postinstall` unless approved. Commit an explicit allowlist; do **not** run `npm install-scripts approve --all`.

Current allowlist (pinned):

| Package | Why allowed |
|---|---|
| `esbuild@0.28.1` | Vite production build needs platform binary wiring |
| `ssh2@1.17.0` | SSH terminal bridge native crypto |
| `cpu-features@0.0.10` | Optional native helper for `ssh2` |

```bash
npm install-scripts ls              # review blocked / allowed
npm install-scripts approve <pkg>   # add only after intentional review
```

Do **not** pair production installs with `npm ci --ignore-scripts` on clean build hosts — that skips even allowlisted scripts and can break `esbuild` / `ssh2` native setup. The allowlist is the supply-chain control.

## Supply-Chain Practices

- **Exact versions** — devDeps and deps avoid `^` where feasible; `package-lock.json` is committed. Install with `npm ci` under npm 12 so only `allowScripts` packages run install hooks.
- **Override audit** — every entry in the `overrides` block must cite an advisory or upstream issue in this file.
- **Pre-release verification** — `npm run verify:prod` is the operator-run gate before every release. Do not skip it.

## Software Bill of Materials (SBOM)

At every release, generate a Software Bill of Materials (SBOM) to maintain a complete inventory of all dependencies:

### Generation Procedure

1. **Run the SBOM generator** before tagging the release:

   ```bash
   npx @cyclonedx/cyclonedx-npm --output-file sbom.json
   ```

2. **Attach the SBOM to release notes** — Include the generated `sbom.json` file as an attachment in the release notes on GitHub or your release management system.

3. **Store for audit trail** — Consider committing the SBOM to a `docs/releases/` directory with version naming:

   ```bash
   mkdir -p docs/releases
   mv sbom.json docs/releases/sbom-vX.Y.Z.json
   ```

### Why SBOM Matters

- **Supply-chain transparency** — Know exactly what dependencies (including transitive) are in each release
- **Vulnerability response** — Quickly identify affected releases when a CVE is disclosed
- **Compliance** — Meet regulatory requirements for software provenance
- **Audit trail** — Maintain historical record of dependency changes across releases

### Weekly Dependency Review Task

Every week, an operator shall perform a manual dependency review:

1. **Check for outdated packages**: `npm outdated`
2. **Check for vulnerabilities**: `npm audit`
3. **Review changelogs** for any packages with updates available
4. **Create PRs** for high/critical severity advisories following the process in [Dependency Review](../dependency/review.md)

**Detailed checklist**: See [Dependency Review](../dependency/review.md) for the complete review process, including high-severity advisory handling, testing requirements, and prohibited automation.

**Prohibited automation**: No Dependabot, Renovate, Snyk, Socket.dev, or any hosted dependency automation service. All dependency updates require manual operator review.

This project intentionally does not use hosted CI (GitHub Actions / Dependabot / Renovate). Security responsibility lies with the operator running the verify commands before release.

## Linode OpenAPI Type Synchronization

The `api/types/linode-openapi.ts` file contains auto-generated types from Linode's official OpenAPI specification. These types should be used to replace hand-written types in `api/services/linodeService.ts` for improved type safety.

### Type Sync Procedure

1. **Re-sync after Linode API updates** — When Linode releases API changes:
   ```bash
   npm run linode:types:sync
   ```

   This regenerates `api/types/linode-openapi.ts` from the checked-in OpenAPI source at `repo-docs/linode-openapi.json` using `openapi-typescript`.

2. **Incremental wiring** — Replace hand-written types one interface at a time:
   - Replace `LinodeInstance` → `components['schemas']['Linode']`
   - Replace `LinodeType` → `components['schemas']['LinodeType']`
   - Replace `LinodeRegion` → `components['schemas']['Region']`
   - Replace `LinodeImage` → `components['schemas']['Image']`
   - Replace `LinodeVolume` → `components['schemas']['Volume']`
   - Run `npm run check` after each replacement

3. **Fallback pattern** — If a generated type doesn't match the actual API response shape, keep the hand-written type as a local alias with a comment explaining the deviation.

4. **Volume types** — Linode Volume types are at lines 20536–21000 and 102602–104060 in `linode-openapi.ts`.

### Why This Matters

- Hand-written types can drift from the actual Linode API as Linode releases updates
- Generated types are always in sync with Linode's official specification
- Type drift can cause runtime errors when Linode adds new fields or changes field types

## Runtime Security Controls

High-level summary (see [`../SECURITY.md`](../SECURITY.md) and `api/middleware/*.ts` for details):

- **Auth** — JWT in HttpOnly `skypanel_auth_token` cookie + CSRF double-submit (`X-CSRF-Token` header vs `skypanel_csrf_token` cookie). Names are project-prefixed so other local apps on `localhost:<port>` cannot clobber the jar (browsers ignore port for cookies). Token blacklist via Redis.
- **Rate limiting** — tiered per role (`anon`, `authenticated`, `admin`) with Redis-backed sliding windows.
- **CORS** — production allowlist only; dev fallback never emits `*`. See [CORS Configuration](#cors-configuration) for details.
- **CSP / HSTS** — applied via `helmet` + Caddy in production (see [Deployment](../DEPLOYMENT.md)).
- **SQL** — parameterized via `pg` only; no ORM DSL, no string interpolation.
- **Secrets** — rotated on any leak; generated by `scripts/generate-ssh-secret.js` and `scripts/generate-encryption-key.js`.
- **CSRF shadow mode** — refuses to start in production (`api/middleware/csrfProtection.ts`).

## CORS Configuration

The CORS (Cross-Origin Resource Sharing) configuration is designed to be secure by default:

### Production Requirements

**`CLIENT_URL` must be set to the exact production domain.** This environment variable defines the allowed origins for cross-origin requests. In production:

- The `CLIENT_URL` value is the only origin allowed (plus any comma-separated additional origins)
- Localhost origins are **NOT** automatically included in production
- The wildcard `*` is **NEVER** emitted as an allowed origin

Example production configuration:
```bash
CLIENT_URL=https://panel.example.com
# Or multiple origins:
CLIENT_URL=https://panel.example.com,https://admin.example.com
```

### Development Behavior

When `NODE_ENV` is not `production`, the following localhost origins are automatically allowed to prevent accidental lockouts during local development:

- `http://localhost:5173` / `https://localhost:5173` (Vite dev server)
- `http://127.0.0.1:5173` / `https://127.0.0.1:5173`
- `http://localhost:3001` / `https://localhost:3001` (Express server)
- `http://127.0.0.1:3001` / `https://127.0.0.1:3001`

These development origins are **never** allowed in production.

### Security Properties

1. **No wildcard in production** — The origin callback never returns `*`; each origin is explicitly validated against the allowlist.
2. **Graceful rejection** — Unknown origins receive `callback(null, false)` which omits CORS headers without throwing an error. This prevents information leakage and ensures clean request rejection.
3. **Logged rejections** — Rejected origins are logged via `console.warn("[Security] CORS rejected origin", { origin })` for monitoring and debugging.
4. **Credentials supported** — The `credentials: true` option allows cookies and authorization headers for authenticated requests, but only from allowed origins.

### Audit Findings (Task 4.1)

| Property | Status | Notes |
|---|---|---|
| Production never emits `*` | ✅ Verified | Origin callback explicitly checks allowlist |
| Unknown origins return `false` | ✅ Verified | `callback(null, false)` pattern used |
| Localhost only in development | ✅ Verified | `NODE_ENV !== "production"` guard in place |
| Rejected origins logged | ✅ Verified | `console.warn` for security monitoring |

## Verification Checklist (before release)

```
npm run verify:prod
```

This runs, in order: `check` (tsc) → `lint` → `docs:api:audit` → `audit:security` → `verify:env`. All must pass. Note that `verify:prod` does **not** include the Vitest suite — run `npm test` separately.
