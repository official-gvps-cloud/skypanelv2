# Database Schema

Entity relationships, table definitions, and migration history.

> **Back to**: [Docs index](README.md)

---

## Entity Relationship Diagram

```text
DATABASE ENTITY OVERVIEW (selected tables)
-----------------------------------------------------------------------------
users (PK uuid)
  email (unique), password_hash, name, role, phone, timezone, preferences JSONB
  (notifications, displayCurrency, security),
  reset_token/expires, two_factor fields, active_organization_id (FK)

organizations (PK uuid)
  name, slug (unique), owner_id (FK), settings JSONB, website, address, tax_id,
  status (094), billing-override columns (095)

organization_members (PK uuid)
  organization_id (FK), user_id (FK), role (owner/admin/member), role_id (FK)

organization_roles (PK uuid)
  organization_id (FK), name, permissions JSONB, is_default

organization_invitations (PK uuid)
  organization_id, email, token (unique), role, status, invited_by

wallets (PK uuid)
  organization_id (unique — migration 119), balance DECIMAL(14,6) (migration 122), currency

coupons (PK uuid — 185)
  code unique (lower), percent or fixed, valid_from/until, max_uses, uses_count,
  max_uses_per_org, min_subtotal, applies_to (all/wallet/vps/hosting/platform), enabled

coupon_redemptions (PK uuid — 185)
  coupon_id, organization_id, user_id, order_kind, amounts, metadata JSONB

tax_rules (PK uuid — 185)
  country (ISO or *), optional region, rate, enabled, priority;
  unique (lower(country), lower(region))

checkout_quotes (PK uuid — 185)
  Wallet quote snapshot: credit_amount vs charge_amount, coupon reservation
  (PayPal-era table; the paypal_order_id column is retained for history)

vps_instances (PK uuid)
  organization_id, plan_id, provider_instance_id, label, status, ip_address,
  configuration JSONB, last_billed_at, provider_type, provider_id, backup_frequency,
  created_by

vps_plans (PK uuid)
  name, provider_plan_id, provider_id, base_price, markup_price, specifications JSONB,
  active flag, backup pricing/upcharge columns, type_class

vps_billing_cycles (PK uuid)
  vps_instance_id, organization_id, billing_period_start/end, hourly_rate,
  total_amount DECIMAL(14,6), status, payment_transaction_id, metadata JSONB

payment_transactions (PK uuid)
  organization_id, amount DECIMAL(14,6), currency, payment_method/provider, provider_transaction_id,
  provider_capture_id, status, description, metadata

support_tickets / support_ticket_replies
  ticket fields (subject, message, status, priority, category, has_staff_reply),
  assigned_to (093), due_by + SLA columns (099),
  department_id + CSAT + guest_access_token (187),
  hosting_subscription_id (FK), hosting_domain_snapshot, hosting_plan_name_snapshot,
  replies reference ticket_id + user_id with is_staff_reply and is_internal (096)

support_ticket_departments (PK uuid — 187)
  admin-managed queues: slug, name, description, is_active, display_order

support_ticket_attachments (PK uuid — 097)
  ticket_id/reply_id, filename, stored_path, size, md5_hash (kept for
  integrity/dedup; the scan_status / scan_source / scan_verdict / scanned_at
  columns added by 108/110 were dropped by 113 when BitNinja was removed)

support_ticket_macros (PK uuid — 098)
  canned admin replies: title, body, category

malware_scan_events (historical — table dropped by 113)
  Was the BitNinja attachment scan audit trail (hash, verdict, source). Removed
  alongside the BitNinja integration; admin uploads are now staff-trusted with
  MD5 hashing only.

network_shield_hits (historical — table dropped by 175)
  Was the audit log of Network Shield list matches (vpn/proxy/tor). Originally
  092, dropped 109, restored 113, dropped 123, restored 126, dropped by 175.

service_providers (PK uuid)
  name, type, encrypted API key, configuration JSONB, active flag, allowed_regions, display_order

activity_logs / activity_feed
  activity_log rows link to user_id (nullable), organization_id, event_type, entity, status, metadata

service_requests (PK uuid — 188)
  organization_id (FK CASCADE), service_type (vps|hosting|platform), service_id,
  kind (transfer|cancellation|upgrade|downgrade), status (pending|approved|rejected|completed),
  payload JSONB, requested_by, reviewed_by/reviewed_at/review_note, created_at.
  Staff work queue only — approve/reject does not execute provider lifecycle.

provisioning_jobs (PK uuid — 181)
  organization_id (FK CASCADE), provider, action, target_type, target_id (nullable
  until the local row exists), payload JSONB (non-sensitive; plaintext secrets
  stripped), result JSONB, status (pending|running|succeeded|failed), attempts,
  max_attempts, last_error, run_at, created_at, updated_at.

automation_tasks / automation_task_runs (PK uuid — 180)
  Named panel crons (`key` unique) with enabled flag, last-run status, and
  per-run history (status, trigger, duration, error, meta JSONB). Runs cascade
  on task delete.

user_ssh_keys / user_api_keys
  SSH keys scoped to organization; API keys scoped to user with hashed values + permissions JSONB

platform_settings & email_templates
  key/value JSONB pairs and template definitions

notification_queue (PK uuid — 182)
  organization_id (FK SET NULL), to_email, subject, template,
  payload JSONB (AES-GCM ciphertext at rest; redacted after send),
  status (pending/sending/sent/failed), attempts, max_attempts,
  last_error, sent_at, expires_at, lease_id, created_at, updated_at

invoices (PK uuid)
  organization_id, amount, status

hosting_plans (PK uuid)
  provider_plan_id, name, description, price_monthly, service_type,
  specifications JSONB, is_active, billing_cycle, disk_space, max_domains,
  max_websites, max_emails, max_databases, max_ftp_accounts

hosting_subscriptions (PK uuid)
  organization_id, plan_id (FK, ON DELETE SET NULL), enhance_customer_org_id,
  enhance_website_id, primary_domain, status, billing_amount,
  next_billing_date, cancelled_at, last_warning_sent_at, created_by

platform_integrations (PK uuid)
  type, configuration JSONB, is_active, display_name

hosting_wallets (PK uuid) — merged into wallets by migration 178; zeroed, kept for audit
  organization_id, balance DECIMAL(14,6), currency, low_balance_alert_threshold, last_alert_at

hosting_billing_cycles (PK uuid)
  organization_id, hosting_subscription_id, plan_id, plan_name, domain,
  cycle_type (initial/renewal/manual), period_start, period_end, amount,
  status (pending/paid/failed/refunded/cancelled), failure_reason,
  payment_transaction_id, invoice_id, refunded_amount, metadata JSONB

billing_invoices (PK uuid)
  organization_id, invoice_number, html_content, data JSONB,
  total_amount DECIMAL(14,6), currency,
  due_date, status (draft/issued/partial/paid/cancelled/overdue),
  tax_rate, discount_amount, subtotal, tax_amount, amount_paid, notes,
  issued_at, paid_at (184). Wallet hourly billing is unchanged — invoice
  edits and recorded payments never debit `wallets`.

billing_invoice_line_items (PK uuid — 184)
  invoice_id, organization_id, description, quantity, unit_price,
  amount, tax, discount, sort_order

billing_invoice_payments (PK uuid — 184)
  invoice_id, organization_id, amount, method
  (wallet/paypal/payram/manual/credit/bank/other — payram added in 199), reference, notes,
  recorded_by, payment_transaction_id, paid_at

fraud_checks (PK uuid)
  user_id, organization_id, check_type (registration/payment), ip_address, email,
  amount, currency, score, status, is_vpn/is_proxy/is_tor/is_disposable_email,
  raw_response, action_taken, initial_action (immutable), fraudlabspro_id,
  decision_reason, payment_order_id, reviewed_by, reviewed_at, review_reason

fraud_ip_decisions (PK uuid, UNIQUE ip_address — 176)
  ip_address, decision (trusted/blocked), origin (manual/fraudlabspro),
  reason, risk_category (manual/vpn/proxy/tor/high_score/fraud/disposable_email),
  fraud_check_id, created_by, expires_at (NULL = permanent). Trusted bypasses
  fraudGate and FLP screening; FLP writes cannot overwrite trusted rows.
  Enforced by fraudGate. Rate limiting no longer uses IP rules.

rate_limit_ip_rules (historical — table dropped by 176)
  Was a generic trusted/blocked IP table also used by smartRateLimit. Replaced
  by fraud_ip_decisions; rows were not migrated.

organization_rate_limit_overrides (PK uuid — 101)
  organization_id (FK), tier/window/max overrides, notes

api_key_rate_limit_overrides (PK uuid — 102)
  api_key_id (FK → user_api_keys), window/max overrides, notes

volume_pricing (singleton, WHERE id = TRUE)
  base_price_per_gb_month, markup_price_per_gb_month, min_size_gb, max_size_gb,
  max_volumes_per_provider (+ legacy max_volumes_per_linode, mirrored),
  is_active, notes. Seeded by migration 078; provider-neutral.

volumes (PK uuid)
  organization_id, vps_id (nullable — NULL when detached/portable),
  provider_volume_id, label, region, size_gb, storage_type, status
  (creating/active/deleted), encryption_enabled, filesystem_path,
  hourly_price (denormalized, recomputed on price change), last_billed_at
  (billing cursor), created_at, updated_at

volume_billing (PK uuid)
  volume_id (FK), organization_id, size_gb, price_per_gb_hour,
  hours_billed, total_amount, billing_period_start/end,
  status (billed/failed), payment_transaction_id (FK), metadata JSONB

reserved_ip_pricing (singleton, WHERE id = TRUE — 138, rebuilt 141)
  base_price_monthly, markup_price_monthly, is_active, notes, last_synced_at.
  Customer monthly = base + markup; hourly = /730.

reserved_ips (PK uuid — 138, rebuilt 141)
  organization_id, address, region, provider, vps_instance_id (nullable —
  set when chosen as primary public IPv4 at VPS create; cleared on VPS delete),
  status (active/releasing/released/suspended), hourly_price, last_billed_at.
  Partial unique on live (provider, address) — not on soft-released rows.

reserved_ip_billing (PK uuid — 138, rebuilt 141)
  reserved_ip_id (FK), organization_id, hourly_rate, hours_billed, total_amount,
  billing_period_start/end, status (billed/failed), payment_transaction_id, metadata

refunds (PK uuid)
  organization_id, user_id, original_transaction_id, original_billing_cycle_id,
  original_hosting_subscription_id, original_hosting_billing_cycle_id,
  paypal_capture_id (legacy PayPal-era column), amount DECIMAL(14,6), currency, reason,
  status (pending/processing/completed/failed/cancelled),
  initiated_by, initiated_by_type, provider_refund_id, provider_response, metadata

announcements (PK uuid)
  title, message, type, is_active, starts_at, expires_at, created_by

discord_webhooks (PK uuid)
  name, webhook_url_enc (AES-256-GCM encrypted via the 'webhook' key type in
  api/lib/crypto.ts — decrypted only at send time), event_types TEXT[] (raw
  activity_logs.event_type strings to match incoming notifications against),
  enabled, created_at, updated_at. Partial index on enabled=TRUE. Migration 087.
  Admin-configured Discord destinations; the URL is masked in every read response.

documentation_categories / documentation_articles
  Categories: slug, name, description, display_order, is_active
  Articles: category_id (FK), slug, title, content TEXT, is_published, author_id, display_order

blog_categories (PK uuid)
  name, slug (unique), description, display_order

blog_posts (PK uuid)
  title, slug, content, excerpt, cover_image_url, category_id (FK),
  status (draft/published), author_id (FK), meta_title, meta_description,
  og_image_url, published_year, published_at, deleted_at
  Unique constraint: (slug, published_year)

blog_tags (PK uuid)
  name (unique), slug (unique)

blog_post_tags
  post_id (FK), tag_id (FK) — junction table

notes (PK uuid)
  organization_id (nullable for personal), user_id, title, content,
  color, position, column, is_pinned, is_archived

user_api_keys (PK uuid)
  user_id, organization_id (FK, added 103), name, key_hash, key_prefix,
  permissions JSONB, last_used_at, expires_at, usage-tracking columns (103)

user_sessions (PK uuid — mirrors the JWT jti)
  user_id (FK → users, ON DELETE CASCADE), ip_address, user_agent, browser, os
  (parsed via ua-parser-js), last_active_at, expires_at (informational), revoked_at,
  created_at. Partial index on (user_id) WHERE revoked_at IS NULL. Each login
  inserts a row; revoking writes blacklist:<jti> (see migration 088 + features/session-management.md).

announcements_read (PK uuid)
  user_id, announcement_id, read_at

billing_disputes (PK uuid — 100)
  payment_transaction_id (FK), organization_id, status, reason, amount, resolution

changelog_entries (PK uuid — 091)
  commit sha, AI-generated summary, category, published_at — powers public /changelog

Relationship highlights
  • users own organizations and belong via organization_members
  • organizations link to wallets, vps_instances, tickets, payments, billing cycles, SSH keys, invoices
  • vps_plans define vps_instances; service_providers supply plans and host instances
  • tickets have many replies; users create activity_logs and user_api_keys
  • hosting_plans define hosting_subscriptions; organizations link to hosting_subscriptions (hosting_wallets merged into wallets in 178)
  • hosting_billing_cycles track each billing event for a hosting subscription, linked to billing_invoices
  • fraud_checks record each non-trusted FLP screen (register + wallet order create)
  • fraud_ip_decisions are unique per IP (trusted/blocked); FLP writes cannot overwrite trust
  • refunds link via original_transaction_id / original_billing_cycle_id /
    original_hosting_subscription_id / original_hosting_billing_cycle_id
    (paypal_capture_id remains for historical PayPal rows)
  • documentation_categories contain documentation_articles
  • blog_categories contain blog_posts; blog_posts link to blog_tags via blog_post_tags
  • notes are scoped to organizations (org notes) or users (personal notes)
  • platform_plans define platform_servers; the shared main wallet funds platform_billing_cycles;
    platform_apps/deployments/jobs/domains hang off platform_servers; GitHub installs are per-org

platform_plans (PK uuid — 144)
  name, slug, linode_type, vps_plan_id, specifications JSONB, price_monthly,
  min_ram_mb, is_active, display_order

platform_servers (PK uuid — 144)
  organization_id, plan_id, label, deploy_type (always docker after 152), status
  (`provisioning | installing | ready | degraded | stopped` (156) | `suspended | destroyed`),
  provider_instance_id, vps_instance_id, ipv4, ipv6 (151), rdns_hostname, region,
  period_start/end, cancel_at_period_end, agent_enrolled_at, last_heartbeat_at,
  agent_error, created_by. Hidden Linode lives in vps_instances with
  configuration.billingMode = platform_included and configuration.auth.
  stack_slug/stack_installed_at/stack_url, agent_version, metrics JSONB (147).
  firewall_id (150) — Linode Cloud Firewall created at provision.
  pending_install JSONB (150) — unused; create does not auto-install.

platform_apps (PK uuid — 144)
  server_id, organization_id, slug, kind (git/image/template), status,
  git_repo/git_branch, image, env_enc. Live unique (server_id, slug) WHERE
  status <> 'deleted' (146). web_service/web_port (resolved once at
  create/install time), extra_ports JSONB (150), restart_policy,
  resource_limits, metrics JSONB (147).

platform_deployments / platform_jobs / platform_app_domains (144)
  Unique hostname. Soft-deleted apps release their domain rows (155) so the
  same slug can be reinstalled. Jobs persist log_text (146). Only app.deploy
  flips app/deployment status.
  Custom domains track `dns_check_count` / `dns_last_checked_at` (161): live
  DNS on add, then every 5 minutes, auto-delete after 10 failures.
  Deployments already have log_text (144); newer agents fill it with the
  redacted deploy transcript and stream the same text live over SSE.
  Deployments: rollback_of (self-FK), image_ref — the requested rollback
  target, vs. image_digest — what the agent actually deployed (147).

platform_github_installations (144)
  organization_id, installation_id (unique as of 146), account_login.
  The GitHub App itself (app id / slug / encrypted PEM / webhook secret)
  is platform_settings key `github_app`, set from Admin → App Platform →
  Health — not a dedicated table. Env GITHUB_APP_* is seed/fallback.

platform_github_install_intents / platform_github_pending_installs (149)
  HMAC-signed single-use install `state` (nonce hashed, org + expiry in the
  signature). Webhook `installation.created` reserves `installation_id`
  until the authenticated callback claims it for that org.

platform_billing_cycles (144; wallet merged in 166)
  Monthly prepaid cycles debited from the shared main wallet (migration 166
  swept platform_wallets into wallets and zeroed it — table kept for audit).
  cycle_type initial/renewal; failed renewals are one row per period (146 ops).
  Unique paid `(server_id, period_start)` as of 149.

networking_config.rdns_base_domain
  Shared VPS PTR + App Platform hostname zone. **Admin → Networking** is
  the editor. App Platform Health shows the resolved zone + source
  (`database` | `environment` | `none`) read-only. resolveRdnsBaseDomain()
  reads this first, then RDNS_BASE_DOMAIN. Placeholders fail closed.

platform_templates (144, seeded 145)
  compose_yaml, env_schema, ports, min_ram_mb, featured. nginx/whoami bind
  127.0.0.1::80 so Caddy owns 80/443 (146). install_type (compose |
  host_script), web_service/web_port, extra_ports JSONB (150 — Caddy
  primary is first row), tags, install_script,
  claims_web_ports, admin_path, is_builtin/builtin_version — built-in catalog
  rows are synced from api/lib/platformStoreCatalog.ts, never hand-edited (147).
  Migration 154 deactivates every host_script / competitor-panel row.
  New catalog entries are compose-only; stack_slug on platform_servers is a
  grandfather lock for hosts that already ran a retired panel.

platform_app_crons (PK uuid — 147)
  app_id, organization_id, label, schedule (5-field cron), command, service,
  enabled, last_run_at, last_status. Synced to the agent as
  /etc/cron.d/skypanel-<appId> on every mutation.
```

---

## Migration Authoring Conventions

Rules that apply to every file under `migrations/**`.

### Hard rules

- **Never modify an existing migration file.** Once applied, they are immutable — correct a mistake with a new forward-only migration instead.
- New migrations are sequential and zero-padded to three digits. Check the highest existing number before creating one (currently `191`).
- Keep migrations additive and idempotent where possible: `CREATE TABLE IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN IF NOT EXISTS`, and `UPDATE`s guarded by a `WHERE` clause that makes a re-run a no-op.
- Apply pending migrations with `node scripts/run-migration.js`.
- **Never run** `db:reset`, `db:fresh`, or `db:reset:confirm` — they destroy data.

### Naming

`NNN_short_snake_case_description.sql` — e.g. `111_fix_stale_docs_navigation.sql`.

### Schema conventions

- **Primary keys** — UUID with a `gen_random_uuid()` default.
- **Timestamps** — `created_at TIMESTAMPTZ DEFAULT NOW()`, `updated_at TIMESTAMPTZ DEFAULT NOW()`.
- **Soft deletes** — add a `deleted_at TIMESTAMPTZ` column rather than hard-deleting rows where audit history matters.
- **Flexible config/metadata** — `JSONB DEFAULT '{}'`, never varchar JSON strings.
- **Foreign keys** — always state `ON DELETE CASCADE` or `ON DELETE SET NULL` explicitly.

### Checksum validation

`scripts/run-migration.js` stores a SHA256 checksum per applied migration. If a previously-applied file's checksum no longer matches, the runner logs a warning and **skips** that file rather than erroring out (`scripts/run-migration.js:100`). A silently skipped migration is the usual symptom of someone having edited an applied file.

### Editing in-app documentation

The `/documentation` article bodies live in `documentation_categories` / `documentation_articles` and are versioned through migrations, not edited by hand. Follow the pattern in `080_volumes_documentation.sql` and `111_fix_stale_docs_navigation.sql`: surgical `REPLACE()` updates scoped by `slug` and guarded with a `LIKE`/`ILIKE` check. Note that article bodies are stored with **CRLF** line endings, so multi-line needles must account for `\r\n`.

---

## Migration History

The database schema is managed through **sequential SQL migrations** in the `migrations/` directory (see table below; highest number is current):

| Migration | Description |
| --------- | ----------- |
| `001` | Initial schema — users, orgs, wallets, VPS, tickets, plans, payments, providers, activity logs, billing cycles, SSH keys, FAQ, contact, platform settings |
| `002` | Relax activity_logs constraint |
| `003` | Remove legacy container artifacts |
| `004` | Add VPS notes |
| `005` | Drop PaaS tables |
| `006` | Add 2FA columns to users |
| `007` | Add VPS plan type/class and regions |
| `008` | Add VPS category mappings (white-label) |
| `009–010` | Add VPS reference and snapshot to support tickets |
| `011–015` | Organization roles, invitations, activity feed, role assignments, default role seeding |
| `016–018` | Billing view permission adjustments, remove pending from payment_transactions, add created_by to VPS instances |
| `019–022` | Active organization for users, email templates, theme preset normalization, billing view admin role |
| `023–024` | Migrate SSH keys to org scope, add created_by |
| `025–033` | Egress billing system — tables, pricing, credits, permissions, config, adjustments |
| `034` | Region display labels |
| `035` | Egress FAQ items |
| `036–045` | Documentation system — creation, seeding, comprehensive docs, branding fixes, deduplication |
| `046` | Scrub Linode references from documentation |
| `047` | FAQ dedup and unique constraint |
| `048` | Add RLS to billing/egress tables |
| `049` | Fix org role migration for unknown roles |
| `050` | Create announcements system |
| `051` | Add low-balance email template |
| `052` | Add show_on_homepage flag to organizations |
| `053` | Create personal and organization notes system |
| `054` | Fix mark-all-notifications-read to respect org scope |
| `055` | Volume pricing system |
| `056` | Add member + hosting_manager roles, hosting/egress permissions, update seed function |
| `057` | Enhance hosting schema — platform_integrations, hosting_plans, hosting_subscriptions, RLS |
| `058` | Fraud checks table for FraudLabsPro integration |
| `059` | Refunds table with PayPal capture support |
| `060` | Hosting subscriptions FK ON DELETE SET NULL — allow plan deletion without blocking old subscriptions |
| `061` | Hosting cancel support + SSO — add hosting_subscription_id to support_tickets, enhance_member_id to organizations |
| `062` | Add cancelled_at timestamp to hosting_subscriptions |
| `063` | Add updated_at column to fraud_checks (fix admin override endpoint) |
| `064` | Dedicated hosting wallets — hosting_wallets table, RLS, seed functions, balance alerts |
| `065` | Enhance hosting FAQ and documentation content |
| `066` | Hosting billing cycles — billing_invoices table, hosting_billing_cycles table with status enum, invoice linkage, hosting billing refund FK on refunds |
| `067` | Customer egress credit refunds — add `customer_refund` adjustment type to egress_credit_packs |
| `068` | Support tickets hosting snapshots — hosting_domain_snapshot and hosting_plan_name_snapshot columns on support_tickets |
| `069` | Hosting email templates — seed templates for credentials, welcome, suspended, recovered, cancelled, renewal, suspension warning, admin action |
| `070` | Hosting subscription last warning — last_warning_sent_at column on hosting_subscriptions for balance warning deduplication |
| `071` | Blog system — blog_categories, blog_posts (with slug+year unique, soft delete), blog_tags, blog_post_tags junction table |
| `072` | Linode platform integration — add Linode as a managed platform integration with configuration and API token storage |
| `073` | Persistent rate limit IP rules — trusted and blocked IP table |
| `074` | Activity logs IP address index for admin queries |
| `075` | User account status — status, status_reason, status_updated_at columns |
| `076` | Reconcile predefined organization roles and permissions for billing, egress, and Enhance hosting access |
| `077` | Add os_disk_id to vps_instances |
| `078` | Volumes global pricing — singleton `volume_pricing` config row |
| `079` | Volume pricing provider-neutral — rename to `max_volumes_per_provider`, keep legacy column in sync |
| `080` | Volumes documentation — seed auto-mount/customer docs |
| `081` | Fix volumes auto-mount documentation |
| `082` | VPS rescue mode — rescue state columns on vps_instances |
| `083` | VPS rescue SSH key storage |
| `084` | VPS rescue mode KB article |
| `085` | Email verification — verification token/sent-at/verified-at columns on users |
| `086` | Fraud source-block — add `source_category` column to `rate_limit_ip_rules` (manual/vpn/proxy/tor/high_score/fraud) + partial index |
| `087` | Discord webhooks — `discord_webhooks` table (encrypted webhook URLs + event_types matching) + partial index on enabled |
| `088` | User sessions — `user_sessions` table (id mirrors JWT `jti`, browser/OS parsed, last_active, revoked_at) + partial index on active sessions for the Settings → Security → Sessions list/revoke feature |
| `089` | Remove ROW LEVEL SECURITY for backup compatibility — drop RLS policies/enforcement that blocked logical backups |
| `090` | Hosting subscriptions server group — `server_group_id` on `hosting_subscriptions` for Enhance region selection |
| `091` | Changelog entries — `changelog_entries` table for AI-summarized commits powering public `/changelog` |
| `092` | Network Shield hit audit (historical; table dropped by `109`) |
| `093` | Support ticket assignment — `assigned_to` column on `support_tickets` |
| `094` | Organization status — `status` enum on `organizations` |
| `095` | Organization billing overrides — custom billing configuration columns on `organizations` |
| `096` | Ticket internal replies — `is_internal` flag on `support_ticket_replies` for staff-only notes |
| `097` | Support ticket attachments — `support_ticket_attachments` table with MD5 hash tracking |
| `098` | Support ticket macros — `support_ticket_macros` table for quick replies |
| `099` | Ticket SLA tracking — `due_by` column on `support_tickets` |
| `100` | Billing disputes — `billing_disputes` table |
| `101` | Organization rate limit overrides — `organization_rate_limit_overrides` table |
| `102` | API key rate limit overrides — `api_key_rate_limit_overrides` table |
| `103` | API key usage tracking — `organization_id` and usage tracking columns on `user_api_keys` |
| `104` | Security settings seed — seed BitNinja and FraudLabsPro config into `platform_settings` (BitNinja keys later removed by `113`) |
| `105` | Blog scheduling & archive — `published_at` and `is_archived` support for `blog_posts` |
| `106` | Contact methods order — `display_order` column for contact methods |
| `107` | Harden ticket status notify — improved PG NOTIFY trigger logic for ticket status changes |
| `108` | Attachment scan hold — `scan_status` / `md5` / `scan_verdict` / `scan_source` / `scanned_at` columns on `support_ticket_attachments` + `malware_scan_events` table (columns and table later dropped by `113`; `md5` kept) |
| `109` | Drop Network Shield — fully drop legacy `network_shield_hits` and related functions (table later re-created by `113`) |
| `110` | Attachment scan API verdict — BitNinja cloud hash scan verdict columns on `support_ticket_attachments` (later dropped by `113`) |
| `111` | Fix stale docs navigation — repair documentation article navigation links |
| `112` | Tidy firewalls article whitespace — whitespace cleanup in the firewalls documentation article |
| `113` | Drop BitNinja, restore Network Shield — drop `malware_scan_events` + the `scan_*` columns on `support_ticket_attachments` (keep `md5`), delete BitNinja `platform_settings` keys, re-create `network_shield_hits` + `network_shield` platform_setting (later dropped by `123`) |
| `114` | Ticket lifecycle columns |
| `115` | Fix timestamp timezone |
| `116` | VPS suspension tracking |
| `117` | Seed launch blog post |
| `118` | Billing correctness hardening |
| `119` | Unique `wallets.organization_id` |
| `120` | Egress pack unique `payment_transaction_id` (non-null) — prevent double-credit on purchase complete |
| `121` | Egress credit refund provenance — `egress_credit_packs.refund_rate_usd_per_gb` + backfill |
| `122` | Six-decimal billing precision — `DECIMAL(14,6)` on wallets, hosting_wallets, payment_transactions, billing_invoices, vps_billing_cycles.total_amount, refunds.amount |
| `123` | Drop Network Shield permanently — drop `network_shield_hits`, delete `network_shield` platform_setting; BitNinja server-side + FraudLabsPro register/payment; no in-app ASN→IP |
| `124` | Retire API docs links |
| `125` | Restore API docs links |
| `126` | Restore Network Shield — recreate `network_shield_hits` + `network_shield` platform_setting (iptoasn combined ASN→IP + Tor; migration 123 phishing rationale was a false positive) |
| `138` | Reserved IP pricing + inventory + billing tables (create-time product; superseded structurally by `141`) |
| `139` | Activity notify filter includes reserved IP lifecycle events |
| `140` | Partial unique index on live reserved IP `(provider, address)` |
| `141` | Rebuild reserved IP schema for create-time primary IPv4 — drop/recreate pricing/inventory/billing; `ip.bound`/`ip.unbound` notify events |
| `142` | Reserved IP `claiming` status — short-lived hold during VPS create so concurrent creates cannot bind the same unused address |
| `143` | Reserved Public IPv4 customer docs + FAQ — VPS Guide article, FAQ items, and surgical links in creating-your-first-vps / billing-overview (support chat knowledge base) |
| `144` | App Platform — `platform_*` tables, wallets, GitHub installations, permissions (`platform_view`/`platform_manage`), `platform_integrations` slug `app_platform` |
| `145` | App Platform email templates (`platform_welcome`, `platform_renewal_failed`, `platform_cancelled` with no refund) + nginx/whoami store templates |
| `146` | App Platform ops — rewrite `platform_included` SSH `configuration.auth`, template ports off host `:80`, `platform_jobs.log_text`, indexes on `period_end`/`git_repo`, unique GitHub `installation_id`, live-slug uniqueness, `platform_manager` `billing_manage` |
| `147` | App Platform store ops — `platform_templates.install_type`/`web_service`/`web_port`/`tags`/`install_script`/`claims_web_ports`/`is_builtin` (compose vs. server-stack catalog), `platform_servers.stack_slug`/`metrics`/`agent_version`, `platform_apps.web_service`/`web_port`/`restart_policy`/`metrics`, `platform_deployments.rollback_of`/`image_ref`, new `platform_app_crons` table |
| `148` | App Platform SSH keys + per-domain Caddy options (`ssh_public_key`/`ssh_private_key_enc`, `basic_auth_*`, `www_redirect`) |
| `149` | App Platform GitHub install intents + pending installation ids; unique paid `platform_billing_cycles (server_id, period_start)` |
| `150` | App Platform extra published ports + dedicated firewall id |
| `151` | App Platform `platform_servers.ipv6` — persist Linode SLAAC for AAAA / domain verify |
| `152` | App Platform Docker-only — backfill `platform_servers.deploy_type='nixpacks'` to `'docker'` (enum still includes `nixpacks`; do not edit 144) |
| `153` | App Platform store — flip 145-seeded `nginx`/`whoami` templates to `is_builtin = true` (accurate source badge; reset-builtin can manage them) |
| `154` | Retire App Platform competitor stacks — deactivate `host_script` / EasyPanel / Dokploy / Coolify / CapRover templates, cancel leftover `server.stack.install` jobs, unstick enrolled servers left on `installing`. `stack_slug` stays as a grandfather lock |
| `155` | Release App Platform hostnames held by soft-deleted apps — delete leftover `platform_app_domains` rows so the same slug can be reinstalled |
| `156` | App Platform `stopped` status (customer Power Off; not `suspended`), backfill `vps_instances.configuration.region` from `platform_servers`, and add `platform.server.boot` / `.shutdown` / `.reboot` to `notify_new_activity()` |
| `157` | App Platform backups add-on, plan resize, domain verification — `backups_enabled`, `pending_plan_id`, `migrating`, `cycle_type='adjustment'` |
| `158` | Narrow paid-period unique index to `initial`/`renewal` so mid-period backup/resize `adjustment` cycles can share `period_start` |
| `159` | App Platform transitional power states — `booting` / `rebooting` set by power actions, finalized by agent heartbeat or the power-transition poller |
| `160` | First-class `reserved_ips.platform_server_id` link so a reserved IPv4 can bind an App Platform server at create without pointing at the hidden `platform_included` vps row |
| `161` | App Platform custom-domain DNS attempts — `dns_check_count` / `dns_last_checked_at` on `platform_app_domains`; `platform.domain.removed` on `notify_new_activity()` |
| `162` | Org-scoped Cloud Firewall registry (`organization_firewalls`) — unattached firewalls and multi-device attachment per org |
| `163` | `vps_instances.deleted_at` to cap active-hours calculations for soft-deleted VPS (backfilled from `updated_at`) |
| `164` | App Platform customer docs — `app-platform` documentation category, 7 articles, FAQ category + 5 items, billing-overview cross-links |
| `165` | Per-app deploy webhook — SHA-256-hashed deploy token columns on `platform_apps` + `'webhook'` deployment source |
| `166` | Merge the App Platform wallet into the main org wallet — sweep `platform_wallets` balances into `wallets` with an auditable ledger row; `platform_wallets` zeroed, kept for audit only |
| `167` | App Platform doc rewording after the wallet merge — surgical updates to 164-seeded articles/FAQs (shared-wallet wording, 12-char root-password floor) |
| `168` | Canonical user IP/device ledger — `user_ip_events` append-only sighting table (register/verify_email/login/payment/session) + `users.signup_ip`/`signup_user_agent`, backfilled from `user_sessions`, `fraud_checks`, and `activity_logs` |
| `169` | Dedupe the `user_ip_events` backfill — rebuild `source='backfill'` rows so overlapping 168 sources collapse to one sighting per event (activity_logs canonical, fraud registrations gap-fill, sessions fallback-only) |
| `175` | Drop Network Shield — drop `network_shield_hits`, delete `network_shield` platform_setting |
| `176` | Rebuild FraudLabsPro — `fraud_ip_decisions`; extend `fraud_checks` with FLP id, initial_action, payment_order_id, review columns; drop `rate_limit_ip_rules` without copying rows |
| `178` | Merge the Enhance hosting wallet into the main org wallet — sweep `hosting_wallets` balances into `wallets` with an auditable ledger row; `hosting_wallets` zeroed, kept for audit only |
| `179` | Hosting content rewording after the wallet merge — phrase-guarded updates to 069/173-seeded email templates, 065 FAQ items, and 065/174 articles (single main-wallet wording) |
| `180` | Automation catalog — `automation_tasks` + `automation_task_runs` for pausable panel crons and run history |
| `181` | Durable provisioning job queue — `provisioning_jobs` for Linode/Enhance create/terminate/suspend/unsuspend with attempt counts, backoff `run_at`, and handler `result` jsonb |
| `182` | Durable outbound email notification queue — `notification_queue` (encrypted payload, attempts, lease, expiry) |
| `183` | Per-staff admin dashboard widget layout — `admin_dashboard_widgets` (user_id unique, JSONB layout of `{ id, visible, order }`) |
| `184` | Real invoicing — `billing_invoices` due date / status / tax rate / discount / paid amount; `billing_invoice_line_items` and `billing_invoice_payments`. Wallet remains the source of truth for hourly billing |
| `185` | Coupons + tax rules — `coupons`, `coupon_redemptions`, `tax_rules`, `checkout_quotes`. First-order promo/tax at wallet top-up, VPS create, hosting purchase, and App Platform purchase |
| `186` | Reserved for Client 360 (no schema; trust score is computed) |
| `187` | Support desk parity — `support_ticket_departments`, ticket `department_id` / CSAT columns / `guest_access_token` for email-link return |
| `188` | Service work queues — `service_requests` table for staff-mediated transfer / cancellation / upgrade / downgrade requests (approve/reject/complete; does not execute provider actions) |
| `189` | Security parity — seed `platform_settings.security_parity` (require_2fa_clients/admins default false, empty admin_ip_allowlist, panel backup disabled) so 2FA/IP lockdown is opt-in |
| `190` | Per-staff admin cockpit items — `admin_dashboard_items` for reminders, tasks, and notes (`item_type`, optional due date, optional ticket/client link) |
| `191` | Checkout coupon/tax kill switches — `platform_integrations` rows `checkout_coupons` and `checkout_tax` (enabled by default) |
