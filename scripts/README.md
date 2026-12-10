# SkyPanelV2 Database Scripts

This directory contains utility scripts for managing the SkyPanelV2 database.

## Database Setup & Migration

> **⛔ Database resets are FORBIDDEN — never run one, in any environment.**
> Do **not** run `npm run db:fresh`, `npm run db:reset`, `npm run db:reset:confirm`,
> or `node scripts/reset-database.js` (with or without `--confirm`). Those commands
> drop tables and destroy all data. Schema changes go through **new append-only
> migrations** only.

### Safe database setup

```bash
# Apply pending migrations only (safe)
node scripts/run-migration.js

# Create an admin user with explicit credentials
DEFAULT_ADMIN_EMAIL=admin@yourdomain.com DEFAULT_ADMIN_PASSWORD='choose-a-strong-password' \
  npm run seed:admin

# Apply .env branding to DB content
node scripts/seed-branding.js
```

### Apply Migrations

```bash
# Apply all pending migrations
node scripts/run-migration.js

# Apply a specific migration file
node scripts/apply-single-migration.js migrations/001_initial_schema.sql
```

### Data Migration Scripts

```bash
# Migrate VPS provider data (add provider_id to existing instances)
node scripts/migrate-vps-provider-data.js

# Migrate backup pricing data (set default backup configuration)
node scripts/migrate-backup-pricing-data.js

# Migrate VPS plan type/class data
node scripts/migrate-vps-plan-type-class.js

# Apply StackScript migration
node scripts/apply-stackscript-migration.js
```

## Admin User Management

### Create Test Admin

```bash
node scripts/create-test-admin.js --email admin@example.com --password admin123
```

### Promote User to Admin

> **Takes no arguments.** The email is hardcoded at `scripts/promote-to-admin.js:13`
> (`john@example.com`) — edit the file before running, or prefer
> `npm run seed:admin` (`ensure-admin-user.js`), which requires both
> `DEFAULT_ADMIN_EMAIL` and `DEFAULT_ADMIN_PASSWORD`.

```bash
node scripts/promote-to-admin.js
```

### Update Admin Password

> **Takes no arguments.** Requires explicit `DEFAULT_ADMIN_EMAIL` and
> `DEFAULT_ADMIN_PASSWORD`; it has no fallback credentials.

```bash
DEFAULT_ADMIN_EMAIL=admin@example.com DEFAULT_ADMIN_PASSWORD=newpassword123 \
  node scripts/update-admin-password.js
```

### Check Admin Users

```bash
node scripts/check-admin-users.js
```

### Seed Default Branding

After setting up environment variables, run this to update database content (docs, FAQ, contact info, rDNS) with your brand name:

```bash
node scripts/seed-branding.js
```

### Generate Encryption Keys

```bash
# Generate SSH_CRED_SECRET
node scripts/generate-ssh-secret.js

# Generate ENCRYPTION_KEY
node scripts/generate-encryption-key.js
```

## Common Development Workflows

### Diagnostic & Verification Scripts

```bash
# Verify environment configuration
node scripts/verify-env.js

# Check migration status
node scripts/check-migration.js

# Check admin user status
node scripts/check-admin-users.js

# Verify admin status
node scripts/verify-admin-status.js

# Check platform settings
node scripts/check-platform-settings.js

# Verify active org column migration
node scripts/verify-active-org-column.js
```

### API Documentation Scripts

```bash
# Audit API documentation coverage
node scripts/audit-api-docs.mjs
```

### Utility Scripts

```bash
# Re-seed FAQ data
node scripts/reseed-faq.js

# Fix provider encryption (re-encrypt tokens)
node scripts/fix-provider-encryption.js

# Clean migration state
node scripts/clean-migration.js

# Ensure admin user exists (requires explicit credentials)
DEFAULT_ADMIN_EMAIL=admin@yourdomain.com DEFAULT_ADMIN_PASSWORD='choose-a-strong-password' \
  node scripts/ensure-admin-user.js

# Patch a stored public changelog summary (write-once AI summary fix)
node scripts/patch-changelog-summary.js --sha 0c00d285 --summary "Corrected prose..."
node scripts/patch-changelog-summary.js --apply-known   # apply built-in known fixes
```

### Integration Tests (sandbox only)

The PayPal sandbox refund E2E script (`scripts/test-paypal-refund-sandbox.mjs`)
was removed with the PayPal rail. Crypto top-ups are tested via the vitest
PayRam suites (`tests/unit/payramWebhook.test.ts`,
`tests/unit/payramIntent.test.ts`).

### Fresh local setup

When setting up a new empty database (create the empty DB first, never wipe an existing one):

```bash
# 1. Apply pending migrations only
node scripts/run-migration.js

# 2. Create your admin user (if not using default)
node scripts/create-test-admin.js --email your@email.com --password yourpassword

# Note: avoid special characters in the initial password; reset it via the dashboard afterwards.

# 3. Seed branding content
node scripts/seed-branding.js

# 4. Start development servers
npm run dev
```

### Fixing Encryption Key Issues

If you see decryption errors for provider API tokens:

```bash
# 1. Make sure SSH_CRED_SECRET / ENCRYPTION_KEY match the values used when
#    the tokens were encrypted. Changing keys does NOT require a DB wipe.
# 2. Re-enter provider tokens in the admin panel at /admin#providers so they
#    are re-encrypted under the current key.
# Never run db:fresh / db:reset to "clear" encrypted data — that destroys everything.
```

### Testing Migration Changes

When developing new migrations:

```bash
# 1. Apply pending migrations (including your new one)
node scripts/run-migration.js

# 2. Verify the migration applied
node scripts/check-migration.js
```

## API Documentation Generation

`gen-openapi.mjs` regenerates `docs/openapi.json` and `docs/openapi.yaml` from the
route tree. It runs automatically as a `predev` / `prebuild` hook, so the spec
should never be edited by hand.

```bash
npm run gen:openapi          # regenerate both files
npm run gen:openapi:check    # exit 1 if the spec is out of date (read-only)
```

`audit-api-docs.mjs` cross-checks route coverage and writes the manifest under `data/`:

```bash
npm run docs:api:sync        # manifest only
npm run docs:api:audit       # full audit (part of verify:prod)
```

> The generated spec covers the **full** route surface including `/api/admin/*`
> (`x-admin`, `x-dashboard-only`, `x-client`). Customer docs (`/api-docs`) keep
> only `client` routes — see `scripts/lib/api-docs-surface.mjs`.

## Environment Variables

All scripts use environment variables from `.env`:

- `DATABASE_URL` - PostgreSQL connection string (required)
- `SSH_CRED_SECRET` - Encryption key for API tokens (32+ characters recommended)
- `JWT_SECRET` - JWT signing secret
- `DEFAULT_ADMIN_EMAIL` / `DEFAULT_ADMIN_PASSWORD` - required by operational admin scripts; test-only defaults remain in `create-test-admin.js`
- `SUPPORT_EMAIL`, `COMPANY_NAME`, `COMPANY_BRAND_NAME`, `RDNS_BASE_DOMAIN`, `CONTACT_FORM_RECIPIENT` - read by `seed-branding.js`

## Safety Features

- **Append-only migrations**: never edit applied migrations; SHA256 checksums are validated
- **No reset workflow**: `db:fresh` / `db:reset` are forbidden; use `run-migration.js` only
- **Detailed logging**: All operations are logged with clear status indicators

## Troubleshooting

### "Cannot find module" errors

Make sure you're running scripts from the project root:

```bash
cd /path/to/skypanelv2
node scripts/run-migration.js
```

### Database connection errors

1. Check `DATABASE_URL` in `.env`
2. Verify PostgreSQL is running

### Permission errors

Ensure your database user has sufficient privileges:

```sql
GRANT ALL PRIVILEGES ON DATABASE skypanelv2 TO your_user;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO your_user;
```
