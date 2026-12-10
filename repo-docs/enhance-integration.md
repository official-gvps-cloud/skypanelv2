# Enhance Web Hosting Integration

## Overview

The Enhance integration adds managed web hosting capabilities to SkyPanelV2. It connects to the [Enhance](https://enhance.com) control panel API to provision websites, handle domain mappings, SSL certificates, email accounts, MySQL databases, FTP users, WordPress installations, and worker processes (persistent apps). Hosting is sold as a monthly subscription product alongside VPS instances, and renewals debit the same shared organization wallet as VPS billing (migration 178 merged the former dedicated hosting wallet).

Key capabilities:

- **Website lifecycle** — create, suspend, unsuspend, and cancel hosting subscriptions
- **Domain management** — primary domains, mapped domains, DNS zones, and forced SSL
- **Email hosting** — mailboxes, autoresponders, and client configuration
- **Database hosting** — MySQL/MariaDB databases, users, privileges, and SQL execution; PostgreSQL databases and users when the server offers it
- **Application hosting** — PHP (LSAPI), multi-runtime worker processes (Node.js, Laravel, PHP, or custom commands; Enhance 12.26 `PersistentAppKind`), and WordPress
- **Security** — SSL generation, mail SSL, and force-SSL toggles
- **File access** — FTP user management

---

## Effective Enablement Model

Enhance is **not** enabled by default. Three independent gates must all be `true` for the integration to be active:

| Gate | Source | Behavior |
|---|---|---|
| **Hard gate** | `ENHANCE_ENABLED` env var | Master on/off switch. If `false`, no hosting routes are available to users. |
| **Environment configured** | `ENHANCE_API_URL`, `ENHANCE_MASTER_ORG_ID`, `ENHANCE_API_KEY` | Runtime validation that required credentials are present. |
| **Runtime toggle** | `platform_integrations.enabled` (DB) | Per-environment runtime switch stored in PostgreSQL. Can be flipped by an admin without restarting the server. |

`effectiveEnabled = hardEnabled && envConfigured && runtimeEnabled`

- Admins can view the full breakdown via `GET /api/admin/enhance/status`.
- Admins can toggle the runtime state via `PATCH /api/admin/enhance/status`.
- Health checks validate API connectivity via `POST /api/admin/enhance/status/test`.

---

## Organization Mapping

Each SkyPanelV2 organization maps 1:1 to an Enhance customer:

- When a user purchases hosting for the first time, the system lazily creates an Enhance customer via `EnhanceService.createCustomer`.
- The resulting `enhance_customer_id` is persisted on the `organizations` row.
- All subsequent purchases for that organization reuse the same customer ID.
- Admins can manually sync an org to Enhance via `POST /api/admin/enhance/orgs/:orgId/sync-customer`.

---

## Plan Sync

Enhance plans are not automatically mirrored. An admin must trigger a sync:

1. Admin calls `POST /api/admin/enhance/plans/sync`.
2. The backend fetches plans from the Enhance API (`GET /orgs/{masterOrgId}/plans`).
3. Each plan is upserted into `hosting_plans` using `enhance_plan_id` as the unique key.
4. Plans that no longer exist remotely are marked `is_active = false` locally.
5. Admin can then edit local commercial fields (`price_monthly`, `is_active`, `service_type`) via `PUT /api/admin/enhance/plans/:id`.

---

## Purchase Flow

Purchasing a hosting subscription is a multi-step process with automatic rollback on failure:

1. **Validation** — `planId` and `domain` are required. The plan must be active.
2. **Trial check** — If the plan has `trial_days > 0` and the org has no prior subscription on that plan with `trial_ends_at` set (one trial per plan per org), the purchase is a **trial**: no wallet balance is required, nothing is debited, and `trial_ends_at` is set on the subscription. `GET /api/hosting/plans` returns this per-org verdict as `trial_eligible`, which the store uses to render "Start trial" vs "Purchase" and to decide whether wallet funds are needed at all.
3. **Wallet lock** — The organization's main `wallets` row is locked (`FOR UPDATE`) and balance verified (paid purchases only). Customers fund it directly through PayRam (card or crypto).
4. **Debit** — Plan price is deducted from the main wallet and a wallet debit transaction is recorded (skipped for trials).
5. **Provisional subscription** — A `hosting_subscriptions` row is inserted with `status = 'provisioning'`.
6. **Remote provisioning** (outside the DB transaction):
   - Ensure the org has an `enhance_customer_id`; create one if missing.
   - Create an Enhance customer subscription.
   - Create an Enhance website attached to the subscription.
   - Add the purchaser as an **Owner** member of the new customer org (see "Ownership transfer" below).
7. **Activation** — The local subscription is updated to `status = 'active'` with remote IDs and primary IP.
8. **Failure rollback** — If any remote step fails, the main wallet is credited back and a compensating transaction is recorded.

### Wallet gating (insufficient balance)

Wallet funds are only required once the org's trial eligibility for the selected plan is used up. The gate lives in two places:

- **Store page** (`/hosting/store`) — the CTA becomes **"Fund wallet"** and links to `/billing?reason=insufficient_hosting_funds&required=<amount>` when the wallet balance is below the order total (`Billing.tsx` surfaces the reason as a critical toast). The route-level `HostingStoreFundsRoute` guard applies the same rule coarsely before the page loads: it only redirects when **no** plan still offers the org a trial and the balance can't cover the cheapest plan.
- **Purchase endpoint** — a paid purchase with insufficient balance fails before any rows are inserted and returns `409` with `code: "insufficient_balance"`, which the store also turns into a redirect to the billing page. Trials never hit this path.

---

## Ownership transfer

Ownership of a customer org is set at member-create by passing `["Owner"]` in `roles` to `POST /orgs/{customerOrgId}/members` — the documented Enhance provisioning flow (see [community thread](https://community.enhance.com/d/3207-assign-an-email-to-an-org)). The full flow is:

1. `POST /logins?orgId={masterOrgId}` → loginId
2. `POST /orgs/{masterOrgId}/customers` → customerOrgId
3. `POST /orgs/{customerOrgId}/members` with body `{"loginId":"…","roles":["Owner"]}` → memberId (this sets ownership)

`Owner` is the top role, so the purchaser also gets full panel access. `EnhanceOnboardingService` re-fetches the member after creation to verify the `Owner` role took effect; if it somehow did not (e.g. an existing non-owner membership was matched), a soft warning is logged and surfaced.

Notes:
- `["Owner", "SuperAdmin"]` together is **rejected** with `400 invalid_argument: member_role` — send only `["Owner"]`.
- `PUT /orgs/{id}/owner` is **not** used: it returns `403 unauthorized` for API access tokens (bearerAuth) and only works for interactive login sessions. Ownership is assigned solely via the member-create `roles` above.

This requires only the existing `ENHANCE_API_KEY` and `ENHANCE_MASTER_ORG_ID`.

---

## Recurring Billing

A monthly billing scheduler checks all `hosting_subscriptions` where `status = 'active'` and `next_billing_at <= now()`:

1. Lock the organization's main wallet (`FOR UPDATE`).
2. Load the plan's `price_monthly`.
3. If balance is sufficient:
   - Debit the main wallet.
   - Record a wallet debit transaction.
   - Update `last_billed_at = now()` and `next_billing_at = now() + interval '1 month'`.
4. If balance is insufficient:
   - Suspend the remote website via `EnhanceService.updateWebsite(..., { status: 'suspended' })`.
   - Mark the local subscription `status = 'suspended'`.
   - Log a warning activity entry.

The scheduler silently skips all work when `EnhanceToggleService.isEffectivelyEnabled()` is `false`.

---

## Role Permissions

Hosting operations are gated by two permissions:

| Permission | View services / plans | Purchase / cancel / manage |
|---|---|---|
| `hosting_view` | ✅ | — |
| `hosting_manage` | ✅ | ✅ |

### Predefined role assignments

| Role | `hosting_view` | `hosting_manage` |
|---|---|---|
| `owner` | ✅ | ✅ |
| `admin` | ✅ | ✅ |
| `billing_manager` | ✅ | — |
| `member` | ✅ | ✅ |
| `vps_manager` | — | — |
| `hosting_manager` | ✅ | ✅ |
| `support_agent` | ✅ | — |
| `viewer` | ✅ | — |

Custom roles can be created with any combination of the two permissions.

---

## Environment Variables

### Required (when hosting is enabled)

| Variable | Purpose |
|---|---|
| `ENHANCE_ENABLED` | Master toggle (`true` / `false`). |
| `ENHANCE_API_URL` | Base URL of your Enhance panel — domain only, e.g. `https://panel.yourdomain.com`. **Do not** append `/api`; the application adds that path prefix automatically. |
| `ENHANCE_MASTER_ORG_ID` | Enhance organization ID that owns the plans and customers. |
| `ENHANCE_API_KEY` | Raw API token — **do not** include the `Bearer ` prefix. The application prepends it automatically. Example: `acc9d0f4-xxxx_xxxx`, not `Bearer acc9d0f4-xxxx_xxxx`. |

### Optional

| Variable | Purpose |
|---|---|
| `ENHANCE_DEFAULT_SERVER_GROUP_ID` | **Fallback only.** Sent to Enhance when the customer picks no region at checkout — and only when the plan allows server-group selection (see "Server-group (region) placement" below). If unset (or selection is not allowed), no `serverGroupId` is sent and Enhance applies its own placement defaults. |

---

## Server-group (region) placement

Enhance places each website into a **server group** (a set of physical servers in the cluster). SkyPanelV2 surfaces these to customers as **regions** via `GET /api/hosting/regions`, which proxies Enhance's `GET /servers/groups`. Each group exposes `{ id, name, serverCount, createdAt }` — the `name` is shown verbatim (so any flag emoji like 🇺🇸/🇪🇺 is part of the group name configured in the Enhance control panel).

### When the customer can choose a region

The region picker on `/hosting/store` is shown only when the selected plan offers a **real choice**: more than one region (its `features.serverGroupIds` matches 2+ server groups returned by `/api/hosting/regions`) **and** the Enhance plan flag `allowServerGroupSelection` is true. The dropdown then lists only the plan's own regions, so the catalog row badges and the checkout picker always agree.

- **One region** → no picker is rendered; the lone region is auto-selected (still shown on the order summary and recorded on the subscription).
- **Multiple regions but `allowServerGroupSelection` false** → no picker is rendered. Enhance rejects a customer-picked `serverGroupId` for such plans with `403 not_allowed/plan`, so the choice would be meaningless; Enhance places the website itself via the plan's defaults.

`allowServerGroupSelection` is snapshotted into `hosting_plans.features` by the plan sync (`POST /api/admin/enhance/plans/sync`) — re-sync after changing the flag in the Enhance control panel so picker visibility stays accurate.

To add regions to a plan:

1. In the Enhance control panel, edit the plan and set its server groups (`serverGroupIds`) — and a `defaultServerGroupId` if you want Enhance to prefer one. Enable `allowServerGroupSelection` if customers should pick a region at checkout.
2. Re-sync plans into SkyPanelV2: `POST /api/admin/enhance/plans/sync`. This refreshes `hosting_plans.features.serverGroupIds` and `allowServerGroupSelection`.

### Placement decision at purchase (`POST /api/hosting/purchase`)

The backend resolves an `effectiveServerGroupId` (customer-picked region, validated against the plan's `serverGroupIds` allowlist — a forged or stale `regionId` is rejected with 400 — else `ENHANCE_DEFAULT_SERVER_GROUP_ID`, else nothing). That group is passed to Enhance's `createWebsite` **only when the plan allows server-group selection**:

- **Selection allowed** → the effective group is sent. If Enhance still rejects it with `403 not_allowed/plan` (stale local feature snapshot or a misconfigured env default), the create is retried once **without** `serverGroupId` and Enhance applies its own layered defaults: `plan.defaultServerGroupId` → `plan.serverGroupIds` → generic placement rules.
- **Selection not allowed** (the default for single-group plans) → no `serverGroupId` is sent at all; Enhance places the website via its own defaults, which with one server group is that group.

Region selection is optional; the customer is never forced to pick.

The group recorded on `hosting_subscriptions.server_group_id` (nullable) is the group that was actually sent to Enhance; when none was sent but the plan has exactly one server group, that group is recorded (placement is deterministic). `NULL` means Enhance placed the site via its own defaults among multiple possible groups.

---

## API Routes

> **Curated subset.** The tables below cover the core lifecycle, plan/store,
> PHP, Node/app, WordPress, MySQL/PostgreSQL, FTP, and SSL routes plus all
> admin routes. Hosting is a large surface — the full, always-current route
> list lives in the generated OpenAPI spec and in [`api/routes/hosting/`](../api/routes/hosting/)
> (one file per concern: `store`, `web`, `apps`, `node`, `wordpress`, `mysql`,
> `postgresql`, `ftp`, `ssl`, `email`, `dns`, `backups`, `cron`, `joomla`,
> `ssh`, `public`). All authenticated routes are gated by `hosting_view` or
> `hosting_manage` (see [Role Permissions](#role-permissions)); `hosting_manage`
> is required for any state-changing operation.

### Public

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/hosting/status` | Public hosting platform status. |

### Authenticated (requires `hosting_view` or `hosting_manage`)

| Method | Route | Permission | Description |
|---|---|---|---|
| `GET` | `/api/hosting/plans` | — | List active hosting plans, with per-org `trial_eligible` (false once the org started a trial on that plan). |
| `GET` | `/api/hosting/regions` | `hosting_view` | List Enhance server groups as regions. |
| `GET` | `/api/hosting/services` | `hosting_view` | List org's hosting subscriptions. |
| `GET` | `/api/hosting/services/:id` | `hosting_view` | Get a single subscription detail. |
| `POST` | `/api/hosting/purchase` | `hosting_manage` | Purchase a new hosting subscription. Eligible first-time trials require no wallet balance and skip the debit; paid purchases with insufficient balance return `409 code:"insufficient_balance"`. |
| `POST` | `/api/hosting/services/:id/convert-trial` | `hosting_manage` | Charge the main wallet and convert an unconverted trial to a paid plan. |
| `POST` | `/api/hosting/services/:id/cancel` | `hosting_manage` | Cancel a hosting subscription. |
| `GET` | `/api/hosting/web/:id/php` | `hosting_view` | Get PHP settings for a website. |
| `PUT` | `/api/hosting/web/:id/php` | `hosting_manage` | Update PHP settings. |
| `POST` | `/api/hosting/web/:id/php/restart` | `hosting_manage` | Restart PHP for a website. |
| `GET` | `/api/hosting/apps/:id/installable` | `hosting_view` | List installable apps for a subscription. |
| `GET` | `/api/hosting/apps/:id/apps` | `hosting_view` | List installed apps on the website. |
| `POST` | `/api/hosting/apps/:id/apps` | `hosting_manage` | Install an app. |
| `DELETE` | `/api/hosting/apps/:id/apps/:appId` | `hosting_manage` | Delete an installed app. |
| `GET` | `/api/hosting/node/:id/persistent-apps` | `hosting_view` | List worker processes for the website (product label; API path remains `persistent-apps`). Each item carries `appKind` (runtime: `nodejs`, `generic` = Custom, `laravel`, `php`, …). |
| `POST` | `/api/hosting/node/:id/persistent-apps` | `hosting_manage` | Launch a worker process. Body `{ appKind?, command, startMode, nodeVersion?, workingDirectory?, proxyDetails? { path, port, allowWebSocketUpgrade? } }` is validated (`api/lib/persistentApps.ts`) then forwarded to Enhance. |
| `PATCH` | `/api/hosting/node/:id/persistent-apps/:appId` | `hosting_manage` | Update a worker process (command, startMode, nodeVersion, workingDirectory, proxyDetails). `appKind` is immutable after creation. |
| `GET` | `/api/hosting/wordpress/:id/wordpress` | `hosting_view` | List WordPress installations. |
| `GET` | `/api/hosting/wordpress/:id/wordpress/:appId/settings` | `hosting_view` | Get WordPress settings. |
| `PATCH` | `/api/hosting/wordpress/:id/wordpress/:appId/settings` | `hosting_manage` | Update WordPress settings. |
| `GET` | `/api/hosting/wordpress/:id/wordpress/:appId/users` | `hosting_view` | List WordPress users. |
| `GET` | `/api/hosting/mysql/:id/mysql-dbs` | `hosting_view` | List MySQL databases. |
| `POST` | `/api/hosting/mysql/:id/mysql-dbs` | `hosting_manage` | Create a MySQL database. |
| `DELETE` | `/api/hosting/mysql/:id/mysql-dbs/:dbName` | `hosting_manage` | Delete a MySQL database. |
| `GET` | `/api/hosting/mysql/:id/mysql-users` | `hosting_view` | List MySQL users. |
| `POST` | `/api/hosting/mysql/:id/mysql-users` | `hosting_manage` | Create a MySQL user. |
| `PUT` | `/api/hosting/mysql/:id/mysql-users/:username/privileges` | `hosting_manage` | Override a MySQL user's grants on a database (body `{ dbName, grants[] }`; PUT replaces existing grants). |
| `GET` | `/api/hosting/services/:id/database-capabilities` | `hosting_view` | Probe the website's `canUse` and report which DB flavors are offered plus per-flavor quotas. Returns `{ capabilities, connectionInfo, databaseLimits }`. Creating a DB beyond the limit returns `409 database_quota_exceeded`. |
| `GET` | `/api/hosting/postgresql/:id/postgresql-dbs` | `hosting_view` | List PostgreSQL databases. |
| `POST` | `/api/hosting/postgresql/:id/postgresql-dbs` | `hosting_manage` | Create a PostgreSQL database. |
| `DELETE` | `/api/hosting/postgresql/:id/postgresql-dbs/:dbName` | `hosting_manage` | Delete a PostgreSQL database. |
| `GET` | `/api/hosting/postgresql/:id/postgresql-users` | `hosting_view` | List PostgreSQL users. |
| `POST` | `/api/hosting/postgresql/:id/postgresql-users` | `hosting_manage` | Create a PostgreSQL user. |
| `PATCH` | `/api/hosting/postgresql/:id/postgresql-users/:username` | `hosting_manage` | Update a PostgreSQL user's password. |
| `DELETE` | `/api/hosting/postgresql/:id/postgresql-users/:username` | `hosting_manage` | Delete a PostgreSQL user. |
| `POST` | `/api/hosting/postgresql/:id/postgresql-users/:username/privileges` | `hosting_manage` | Grant a PostgreSQL user full admin on a database. |
| `DELETE` | `/api/hosting/postgresql/:id/postgresql-users/:username/privileges/:dbName` | `hosting_manage` | Revoke a PostgreSQL user's privileges on a database. |
| `GET` | `/api/hosting/ftp/:id/ftp-users` | `hosting_view` | List FTP users. |
| `POST` | `/api/hosting/ftp/:id/ftp-users` | `hosting_manage` | Create an FTP user. |
| `GET` | `/api/hosting/ssl/:id/domains/:domainId/ssl` | `hosting_view` | Get SSL status. |
| `POST` | `/api/hosting/ssl/:id/domains/:domainId/ssl` | `hosting_manage` | Generate SSL. |
| `POST` | `/api/hosting/ssl/:id/domains/:domainId/mail_ssl` | `hosting_manage` | Generate mail SSL. |
| `PUT` | `/api/hosting/ssl/:id/domains/:domainId/force_ssl` | `hosting_manage` | Toggle force SSL. |

### Admin

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/admin/enhance/status` | Full enablement breakdown. |
| `PATCH` | `/api/admin/enhance/status` | Toggle runtime enabled state. |
| `POST` | `/api/admin/enhance/status/test` | Run health check. |
| `POST` | `/api/admin/enhance/plans/sync` | Sync plans from Enhance. |
| `GET` | `/api/admin/enhance/plans` | List all local hosting plans. |
| `PUT` | `/api/admin/enhance/plans/:id` | Update local plan fields. |
| `DELETE` | `/api/admin/enhance/plans/:id` | Hard-delete a single plan (blocked if active subscriptions exist). |
| `DELETE` | `/api/admin/enhance/plans/purge-orphans` | Delete orphaned/inactive plans with no active subscriptions. |
| `GET` | `/api/admin/enhance/subscriptions` | List all subscriptions across orgs. |
| `POST` | `/api/admin/enhance/orgs/:orgId/sync-customer` | Manually sync org to Enhance customer. |
| `POST` | `/api/admin/enhance/subscriptions/:id/suspend` | Admin suspend subscription. |
| `POST` | `/api/admin/enhance/subscriptions/:id/unsuspend` | Admin unsuspend subscription. |
| `POST` | `/api/admin/enhance/subscriptions/:id/retry-billing` | Retry overdue hosting billing for a subscription. |
| `POST` | `/api/admin/enhance/subscriptions/:id/invoice` | Ensure an invoice exists for the latest paid cycle. |
| `POST` | `/api/admin/enhance/subscriptions/:id/refund` | Issue a wallet credit refund. |

---

## Failure Handling

- **Remote API failures** during purchase trigger automatic wallet rollback.
- **Insufficient balance** at initial purchase (paid, non-trial orders only) returns `409 code:"insufficient_balance"` before any rows are created; the store redirects to `/billing` to fund the wallet.
- **Insufficient balance** during recurring billing suspends the website locally and remotely.
- **Health check failures** are persisted in `platform_integrations.last_health_status` and surfaced in the admin status endpoint.
- **Missing env vars** are enumerated in the status response so admins know exactly what to configure.
